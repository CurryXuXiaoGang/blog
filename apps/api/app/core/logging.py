from __future__ import annotations

import logging
import sys

from pythonjsonlogger.json import JsonFormatter

from app.core.config import Settings
from app.core.log_redaction import install_log_redaction

# sentinel attribute to identify handlers we installed
_HANDLER_MARKER = "_curryxu_json_handler"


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
    root.setLevel(getattr(logging, settings.log_level))

    # merge uvicorn loggers into the root handler; clear their own handlers
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        uvicorn_logger = logging.getLogger(name)
        uvicorn_logger.handlers.clear()
        uvicorn_logger.propagate = True
