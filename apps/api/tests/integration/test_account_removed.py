"""Tests that the account API routes have been taken offline.

Requirement: 博客后端不提供账号接口 (spec: account/spec.md)
"""

from __future__ import annotations

from httpx import AsyncClient

_REMOVED_ENDPOINTS: list[tuple[str, str]] = [
    ("POST", "/api/v1/auth/email/send-code"),
    ("POST", "/api/v1/auth/register"),
    ("POST", "/api/v1/auth/login"),
    ("POST", "/api/v1/auth/refresh"),
    ("POST", "/api/v1/auth/logout"),
    ("GET", "/api/v1/users/me"),
    ("GET", "/api/v1/legal/terms"),
    ("GET", "/api/v1/legal/privacy"),
    ("GET", "/api/v1/legal/version"),
    ("POST", "/api/v1/legal/agree"),
]


async def test_博客后端不提供账号接口__已删除的账号接口都返回404(client: AsyncClient) -> None:
    for method, path in _REMOVED_ENDPOINTS:
        if method == "GET":
            r = await client.get(path)
        else:
            r = await client.post(path)
        assert r.status_code == 404, f"{method} {path} returned {r.status_code}, expected 404"
        assert r.headers.get("content-type", "").startswith("application/problem+json"), (
            f"{method} {path} content-type is {r.headers.get('content-type')!r}, "
            "expected application/problem+json"
        )
