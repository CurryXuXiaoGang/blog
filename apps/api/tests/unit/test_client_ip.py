"""The address a reader is counted by (change add-post-views)."""

from __future__ import annotations

import pytest
from fastapi import FastAPI, Request
from httpx import ASGITransport, AsyncClient
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app.core.client_ip import client_ip


async def _seen(peer: str, forwarded: str | None) -> str:
    app = FastAPI()

    @app.get("/who")
    async def who(request: Request) -> str:
        return client_ip(request)

    # as uvicorn's command line wraps the app by default: only the task's own address is trusted
    wrapped = ProxyHeadersMiddleware(app, trusted_hosts="127.0.0.1")  # type: ignore[arg-type]
    headers = {} if forwarded is None else {"X-Forwarded-For": forwarded}
    transport = ASGITransport(app=wrapped, client=(peer, 50000))  # type: ignore[arg-type]
    async with AsyncClient(transport=transport, base_url="http://api") as http:
        answer: str = (await http.get("/who", headers=headers)).json()
    return answer


async def test_限制刷阅读量__转发头最右一项即读者() -> None:
    assert await _seen("127.0.0.1", "9.9.9.9, 203.0.113.7") == "203.0.113.7"
    # a peer that is not the site is taken at its own address, whatever it claims
    assert await _seen("198.51.100.4", "203.0.113.7") == "198.51.100.4"


async def test_限制刷阅读量__同一IPv6前缀算一个地址() -> None:
    first = await _seen("127.0.0.1", "2001:db8:1:2::1")
    second = await _seen("127.0.0.1", "2001:db8:1:2:ffff:ffff:ffff:ffff")

    assert first == second == "2001:db8:1:2::/64"
    assert await _seen("127.0.0.1", "2001:db8:1:3::1") == "2001:db8:1:3::/64"


async def test_限制刷阅读量__IPv4映射地址按IPv4算() -> None:
    # by /64 every mapped address would be the same reader
    assert await _seen("127.0.0.1", "::ffff:203.0.113.7") == "203.0.113.7"


@pytest.mark.parametrize("scope_client", [None, ("", 0)])
def test_限制刷阅读量__取不到地址时归为unknown(scope_client: tuple[str, int] | None) -> None:
    request = Request({"type": "http", "headers": [], "client": scope_client})

    assert client_ip(request) == "unknown"
