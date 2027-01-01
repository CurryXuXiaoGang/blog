from __future__ import annotations

import asyncio
import logging
import uuid
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import Row
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import repositories, services
from app.content.schemas import Byline
from app.content.search.budget import CpuBudget, OverBudgetError
from app.content.search.plain import plain_text
from app.content.search.related import features
from app.core.writers import KEPT_OWNER

logger = logging.getLogger(__name__)

# for one post; ordinary ones take a few hundredths of a second (design D16)
_CPU_SECONDS = 2.0
# for the queries of one request, which every other one waits for (design D18)
_READ_SECONDS = 5.0


@dataclass(frozen=True)
class IndexedPost:
    """A published post as readers see it now."""

    id: uuid.UUID
    slug: str
    published_at: datetime
    title: str
    summary: str
    body: str  # plain text, no Markdown
    features: Counter[str]
    tags: frozenset[str] = frozenset()
    language: str = "zh"
    author: Byline | None = None


@dataclass(frozen=True)
class _Text:
    title: str
    summary: str
    body: str
    features: Counter[str]


class SearchIndex:
    """The text of every published post, held in the process (design D2).

    Which posts are published is asked of the database every time, so publishing, updating and
    unpublishing count from the next request on; only content that changed is read again.
    """

    def __init__(self) -> None:
        self._texts: dict[tuple[uuid.UUID, datetime], _Text] = {}
        self._lock = asyncio.Lock()

    async def snapshot(self, session: AsyncSession) -> list[IndexedPost]:
        """Every published post, newest first. Ends the transaction of `session`."""
        # taken before the first query, so that waiting requests hold no database connection
        async with self._lock:
            # a database that never answers must not keep the lock; building may take longer
            async with asyncio.timeout(_READ_SECONDS):
                versions = await repositories.list_published_versions(session)
                missing = {
                    post_id: updated_at
                    for post_id, updated_at, *_ in versions
                    if (post_id, updated_at) not in self._texts
                }
                rows = await repositories.list_contents(session, list(missing)) if missing else []
                # everything is read: the connection goes back before the work in threads, the
                # caller's matching and ranking included
                await session.rollback()
            if missing:
                built = await asyncio.to_thread(_texts, rows)
                known = self._texts | {(key, missing[key]): text for key, text in built.items()}
            else:
                known = self._texts
            # unpublished posts and older versions are let go
            current = ((post_id, updated_at) for post_id, updated_at, *_ in versions)
            self._texts = {key: known[key] for key in current if key in known}
            texts = self._texts

        posts: list[IndexedPost] = []
        for (
            post_id,
            updated_at,
            published_at,
            slug,
            tag_keys,
            language,
            user_id,
            name,
            handle,
        ) in versions:
            text = texts.get((post_id, updated_at))
            if text is None:
                continue  # unpublished between the two queries
            assert published_at  # the published_at_set constraint covers published posts
            if user_id == KEPT_OWNER:
                author = services.former_byline()
            # both columns are NOT NULL: they are missing together, with the profile
            elif name is None:
                author = None
            else:
                author = Byline(name=name, handle=handle, departed=False)
            posts.append(
                IndexedPost(
                    id=post_id,
                    slug=slug,
                    published_at=published_at,
                    title=text.title,
                    summary=text.summary,
                    body=text.body,
                    features=text.features,
                    tags=frozenset(tag_keys),
                    language=language,
                    author=author,
                )
            )
        return posts


def _texts(rows: Sequence[Row[uuid.UUID, str, str, str]]) -> dict[uuid.UUID, _Text]:
    texts: dict[uuid.UUID, _Text] = {}
    for post_id, title, summary, markdown in rows:
        budget = CpuBudget(_CPU_SECONDS)
        try:
            body = plain_text(markdown, budget)
            weighed = features(title, summary, body, budget)
        except Exception as error:
            # Kept like any other result: trying again would slow every search down, and one post
            # must not take the others with it. The message of the error may quote the post.
            if isinstance(error, OverBudgetError):
                reason = f"{budget.used():.1f} s of CPU time"
            else:
                reason = type(error).__name__
            logger.warning("post %s: body left out of search after %s", post_id, reason)
            body = ""
            weighed = features(title, summary, body)
        texts[post_id] = _Text(title, summary, body, weighed)
    return texts
