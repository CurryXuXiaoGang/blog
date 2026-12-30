from __future__ import annotations

import logging
import re
import sys

from pythonjsonlogger.json import JsonFormatter

from app.core.config import Settings
from app.core.log_redaction import install_log_redaction

# sentinel attribute to identify handlers we installed
_HANDLER_MARKER = "_curryxu_json_handler"


_SEARCH = "/api/v1/search"
# an escaped ASCII character, its percent sign escaped any number of times (%2F, %252F)
_ESCAPED = re.compile("%(?:25)*([0-7][0-9a-f])", re.IGNORECASE)


def _loggable(target: str) -> str:
    """The path alone, and of one below the search address only that address.

    What someone typed there by hand may be the words they were looking for. The site has the
    same rule in apps/web/src/lib/logging/strip-query.ts.
    """
    path = target.partition("?")[0]
    plain = _ESCAPED.sub(lambda code: chr(int(code[1], 16)), path)
    above: list[str] = []
    for part in re.split(r"[/\\?#]+", plain):
        # uvicorn takes the "api" of //api/v1/... for a host and leaves it out
        if part and above in (["api", "v1", "search"], ["v1", "search"]):
            return _SEARCH
        if part == "..":
            del above[-1:]
        elif part not in ("", "."):
            above.append(part.lower())
    return path


class _DropQueryString(logging.Filter):
    """Keep only the path in the lines uvicorn writes about a request: a query can carry anything.

    One is the access line; the other is about a WebSocket handshake and comes from uvicorn.error.
    """

    def filter(self, record: logging.LogRecord) -> bool:  # noqa: A003
        if not isinstance(record.args, tuple):
            return True
        # (client, method, path with query, HTTP version, status)
        if record.name == "uvicorn.access" and len(record.args) == 5:
            client, method, target, version, status = record.args
            record.args = (client, method, _loggable(str(target)), version, status)
        # (client, path with query), and a status unless the text already says how it ended
        elif str(record.msg).startswith('%s - "WebSocket %s"'):
            client, target, *rest = record.args
            record.args = (client, _loggable(str(target)), *rest)
        return True


def setup_logging(settings: Settings) -> None:
    """Install exactly one JSON stdout handler on the root logger.

    Repeated calls replace any previously installed handler so there is never
    more than one — handlers do not accumulate.
    """
    root = logging.getLogger()

    # remove previously installed handler (if any) so we can replace it;
    # this keeps the invariant: at most one of our handlers on the root logger
    root.handlers = [h for h in root.handlers if not getattr(h, _HANDLER_MARKER, False)]

    # timestamp=True adds a timezone-aware ISO-8601 "timestamp" key; the other
    # fields are translated from their logging attribute names via rename_fields.
    # %(asctime)s is intentionally absent from fmt: timestamp=True is the sole
    # mechanism for the timestamp field, avoiding a silent overwrite.
    formatter = JsonFormatter(
        fmt="%(levelname)s %(name)s %(message)s",
        rename_fields={
            "levelname": "level",
            "name": "logger",
        },
        timestamp=True,
    )
    # sys.stdout is evaluated here; in tests capsys has already replaced it
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(formatter)
    setattr(handler, _HANDLER_MARKER, True)
    install_log_redaction([handler])

    root.addHandler(handler)
    level = getattr(logging, settings.log_level)
    root.setLevel(level)
    # at DEBUG the WebSocket library writes every request line and header it receives here
    logging.getLogger("uvicorn.error").setLevel(max(level, logging.INFO))

    # merge uvicorn loggers into the root handler; clear their own handlers
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        uvicorn_logger = logging.getLogger(name)
        uvicorn_logger.handlers.clear()
        uvicorn_logger.propagate = True

    # on the loggers, so it runs before the handler's redaction formats the message
    for name in ("uvicorn.error", "uvicorn.access"):
        writer = logging.getLogger(name)
        writer.filters = [f for f in writer.filters if not isinstance(f, _DropQueryString)]
        writer.addFilter(_DropQueryString())
