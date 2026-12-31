"""What the running service logs, access lines and unhandled errors included."""

from __future__ import annotations

import asyncio
import json
import logging
import socket
import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from urllib.parse import quote

import httpx
import uvicorn
from fastapi import FastAPI

# the test's own client logs the addresses it asks for, which the service does not
_CLIENT_LOGGERS = [logging.getLogger(name) for name in ("httpx", "httpcore")]


@asynccontextmanager
async def served(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """The app behind a real uvicorn on a free local port: the access log is uvicorn's."""
    levels = [logger.level for logger in _CLIENT_LOGGERS]
    for logger in _CLIENT_LOGGERS:
        logger.setLevel(logging.WARNING)
    server = uvicorn.Server(uvicorn.Config(app, log_config=None))
    # listening already, so a request sent before the server is up waits instead of failing
    with socket.create_server(("127.0.0.1", 0)) as listener:
        address = f"http://127.0.0.1:{listener.getsockname()[1]}"
        running = asyncio.create_task(server.serve(sockets=[listener]))
        try:
            # a new connection each time: uvicorn closes one after an unhandled error, and the next
            # request could still be sent on it
            no_reuse = httpx.Limits(max_keepalive_connections=0)
            async with httpx.AsyncClient(
                base_url=address, trust_env=False, limits=no_reuse
            ) as client:
                yield client
        finally:
            server.should_exit = True
            await running
            for logger, level in zip(_CLIENT_LOGGERS, levels, strict=True):
                logger.setLevel(level)


async def leave_once(client: httpx.AsyncClient, path: str, started: threading.Event) -> None:
    """A reader who asks for `path` and goes away as soon as `started` is set."""
    request = asyncio.create_task(client.get(path, timeout=None))
    has_started = await asyncio.to_thread(started.wait, 10)
    request.cancel()
    await asyncio.wait([request])
    assert has_started
    assert request.cancelled()


def traces_of(word: str, logged: str) -> list[str]:
    """The spellings of `word` found in a log: as typed, in an address, and escaped."""
    spellings = [
        word,
        quote(word),
        # the JSON formatter writes non-ASCII text as \uXXXX, a repr of bytes as \xXX
        json.dumps(word)[1:-1],
        repr(word.encode())[2:-1],
    ]
    return [spelling for spelling in spellings if spelling.lower() in logged.lower()]
