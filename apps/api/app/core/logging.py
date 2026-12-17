from __future__ import annotations

import logging
import sys

from pythonjsonlogger.json import JsonFormatter

from app.core.config import Settings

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

    # use standard logging attribute names in fmt; rename_fields translates them
    # in the JSON output to the field names required by the spec
    formatter = JsonFormatter(
        fmt="%(asctime)s %(levelname)s %(name)s %(message)s",
        rename_fields={
            "asctime": "timestamp",
            "levelname": "level",
            "name": "logger",
        },
        timestamp=True,
    )
    # sys.stdout is evaluated here; in tests capsys has already replaced it
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(formatter)
    setattr(handler, _HANDLER_MARKER, True)

    root.addHandler(handler)
    root.setLevel(getattr(logging, settings.log_level))

    # merge uvicorn loggers into the root handler; clear their own handlers
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        uvicorn_logger = logging.getLogger(name)
        uvicorn_logger.handlers.clear()
        uvicorn_logger.propagate = True
