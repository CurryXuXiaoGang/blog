"""The sitemap and the Atom feed."""

from __future__ import annotations

import re
from datetime import UTC, datetime
from xml.etree import ElementTree

from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories, services
from app.content.authors.service import FEED_FORMER_AUTHOR, FEED_UNSIGNED
from app.core.writers import KEPT_OWNER

_SITEMAP = "http://www.sitemaps.org/schemas/sitemap/0.9"
_ATOM = "http://www.w3.org/2005/Atom"
_FEED_LENGTH = 20
_SUBTITLE = "curryxu 博客 · curryxu blog"
# the date of a feed that has no entry to take one from
_NEVER = datetime(1970, 1, 1, tzinfo=UTC)


# everything XML 1.0 cannot hold, which input validation lets through in part
_NOT_XML = re.compile(r"[^\t\n\r\x20-\ud7ff\ue000-\ufffd\U00010000-\U0010ffff]")


def clean_xml(text: str) -> str:
    return _NOT_XML.sub("", text)


def rfc3339(at: datetime) -> str:
    return at.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def language_tag(language: str | None) -> str:
    """The xml:lang of a post: anything but "en" is Chinese."""
    return "en" if language == "en" else "zh-CN"


def _serialize(root: ElementTree.Element) -> bytes:
    # typed as Any in the stubs: with an encoding it is bytes
    document: bytes = ElementTree.tostring(root, encoding="utf-8", xml_declaration=True)
    return document


def _add_url(urlset: ElementTree.Element, address: str, updated_at: datetime | None) -> None:
    url = ElementTree.SubElement(urlset, "url")
    ElementTree.SubElement(url, "loc").text = clean_xml(address)
    if updated_at:
        ElementTree.SubElement(url, "lastmod").text = rfc3339(updated_at)


async def sitemap_xml(session: AsyncSession, *, public_site_url: str, with_authors: bool) -> bytes:
    """The home page, every published post and, `with_authors`, their authors' pages."""
    rows = await repositories.list_published_addresses(session)
    urlset = ElementTree.Element("urlset", xmlns=_SITEMAP)
    newest = max((updated_at for _, updated_at, _ in rows), default=None)
    _add_url(urlset, f"{public_site_url}/", newest)
    pages: dict[str, datetime] = {}
    for slug, updated_at, handle in rows:
        _add_url(urlset, services.public_url(public_site_url, slug), updated_at)
        if with_authors and handle:
            pages[handle] = max(updated_at, pages.get(handle, updated_at))
    for handle, updated_at in pages.items():
        _add_url(urlset, f"{public_site_url}/authors/{handle}/", updated_at)
    return _serialize(urlset)


def author_of(user_id: str | None, name: str | None, *, with_authors: bool) -> str:
    """Who wrote a post, as the feed names them: the one place that says so."""
    # before the switch is looked at, or the post would pass for the site owner's
    if user_id == KEPT_OWNER:
        return FEED_FORMER_AUTHOR
    # a name can be nothing but characters XML cannot hold
    pen_name = clean_xml(name or "") if with_authors else ""
    # only a post with no account is the site owner's
    if user_id is None:
        return (pen_name or "curryxu") if with_authors else "curry"
    return pen_name or FEED_UNSIGNED


def _add_text(parent: ElementTree.Element, name: str, text: str) -> ElementTree.Element:
    element = ElementTree.SubElement(parent, name)
    element.text = clean_xml(text)
    return element


def _add_link(parent: ElementTree.Element, rel: str, address: str) -> None:
    ElementTree.SubElement(parent, "link", rel=rel, href=clean_xml(address))


async def feed_xml(session: AsyncSession, *, public_site_url: str, with_authors: bool) -> bytes:
    """The newest published posts by their summaries, the same for every reader."""
    rows = await repositories.list_feed_entries(session, limit=_FEED_LENGTH)
    home = f"{public_site_url}/"
    feed = ElementTree.Element("feed", {"xmlns": _ATOM, "xml:lang": language_tag("zh")})
    _add_text(feed, "title", "curryxu")
    _add_text(feed, "subtitle", _SUBTITLE)
    _add_text(feed, "id", home)
    _add_text(feed, "updated", rfc3339(max((row.updated_at for row in rows), default=_NEVER)))
    _add_link(feed, "alternate", home)
    _add_link(feed, "self", f"{public_site_url}/feed.xml")
    for post_id, slug, title, summary, language, published_at, updated_at, user_id, name in rows:
        assert published_at  # the published_at_set constraint covers published posts
        entry = ElementTree.SubElement(feed, "entry", {"xml:lang": language_tag(language)})
        _add_text(entry, "id", f"urn:uuid:{post_id}")
        _add_text(entry, "title", title)
        _add_link(entry, "alternate", services.public_url(public_site_url, slug))
        _add_text(entry, "published", rfc3339(published_at))
        _add_text(entry, "updated", rfc3339(updated_at))
        _add_text(entry, "summary", summary).set("type", "text")
        author = author_of(user_id, name, with_authors=with_authors)
        _add_text(ElementTree.SubElement(entry, "author"), "name", author)
    return _serialize(feed)
