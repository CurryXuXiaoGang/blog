"""The sitemap and the Atom feed. Both are still empty root elements."""

from __future__ import annotations

from xml.etree import ElementTree

from sqlalchemy.ext.asyncio import AsyncSession

_SITEMAP = "http://www.sitemaps.org/schemas/sitemap/0.9"
_ATOM = "http://www.w3.org/2005/Atom"


def _document(namespace: str, root: str) -> bytes:
    element = ElementTree.Element(root, xmlns=namespace)
    # typed as Any in the stubs: with an encoding it is bytes
    document: bytes = ElementTree.tostring(element, encoding="utf-8", xml_declaration=True)
    return document


async def sitemap_xml(session: AsyncSession, *, public_site_url: str) -> bytes:
    return _document(_SITEMAP, "urlset")


async def feed_xml(session: AsyncSession, *, public_site_url: str) -> bytes:
    return _document(_ATOM, "feed")
