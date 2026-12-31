"""The address a reader is counted by: rate limits and view de-duplication (post-views)."""

from __future__ import annotations

from ipaddress import IPv6Address, IPv6Network, ip_address

from fastapi import Request


def client_ip(request: Request) -> str:
    """The reader's IPv4 address, or the /64 of an IPv6 one: a reader has a whole /64 to use.

    Behind the load balancer and the site's proxy, uvicorn's proxy_headers (on by default,
    trusting 127.0.0.1) has already put the last X-Forwarded-For address in request.client.
    No header is read here: every entry before that one is whatever the sender wrote.
    """
    host = request.client.host if request.client else ""
    if not host:
        return "unknown"
    try:
        address = ip_address(host)
    except ValueError:
        return host
    if isinstance(address, IPv6Address):
        if address.ipv4_mapped:
            return str(address.ipv4_mapped)
        # from the number, not the text: that leaves a zone id behind
        return str(IPv6Network((int(address), 64), strict=False))
    return host
