"""One round of the inbox (design D8).

Each package is handled under the inbox lock from the check for its result to its deletion:
rounds running at once take turns, so no package is handled twice at once. `DraftStore` relies on
that when replacing. The packages of one listing are taken in the order they were sent, so a later
version does not overtake an earlier one among them. A listing holds at most 100, the first by
name: past that, one not listed may have been sent before one that is.

Unavailable storage or database keeps the package and ends the round, and so does a package that
takes too long. Anything else gives the
package a result, so that it cannot stop the ones behind it. Logs name the key, the status and
the type of an error, never its text or what the package holds.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re

from sqlalchemy.exc import DBAPIError, InterfaceError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.content.inbox.package import MAX_PACKAGE_BYTES, PackageRejected, read_package
from app.content.inbox.service import DraftStore, Outcome
from app.core.quota import lock_quota
from app.core.storage import (
    ObjectStorage,
    ObjectTooLarge,
    ObjectUnreadable,
    StorageUnavailable,
)

logger = logging.getLogger(__name__)

INBOX_PREFIX = "inbox/"
RESULT_PREFIX = "inbox-results/"
# the only names the sending command makes
_PACKAGE_KEY = re.compile(INBOX_PREFIX + r"([0-9a-f]{32})\.zip")
# more than a result comes to; one is only looked for, not used
_MAX_RESULT_BYTES = 64 * 1024
# for one package, for what the database's own time limits cannot end, such as connecting
PACKAGE_TIMEOUT_SECONDS: float = 900


async def process_inbox(
    storage: ObjectStorage, sessions: async_sessionmaker[AsyncSession], store: DraftStore
) -> None:
    """Returns when storage or the database is unavailable: the next round tries again.

    `sessions`, and those of `store`, are to come from `create_inbox_session_factory`, so that no
    wait on the database is without end.
    """
    key = INBOX_PREFIX  # what is being worked on, for the log
    try:
        for key in await storage.list_keys(INBOX_PREFIX):
            named = _PACKAGE_KEY.fullmatch(key)
            if named is None:
                await storage.delete(key)
                logger.warning("inbox: key=%r status=discarded", key)
                continue
            # the lock lasts as long as the session, which nothing else uses
            async with asyncio.timeout(PACKAGE_TIMEOUT_SECONDS), sessions() as session:
                await lock_quota(session, "agent-inbox")
                await _process(storage, store, key, f"{RESULT_PREFIX}{named[1]}.json")
    except Exception as error:
        if not _is_temporary(error):
            raise
        logger.warning("inbox: key=%r status=deferred error=%s", key, type(error).__name__)


async def run_inbox(
    storage: ObjectStorage,
    sessions: async_sessionmaker[AsyncSession],
    store: DraftStore,
    *,
    interval: float = 60,
) -> None:
    """A round every `interval` seconds, the first one `interval` after the start, until cancelled.

    No error of a round ends it.
    """
    while True:
        await asyncio.sleep(interval)
        try:
            await process_inbox(storage, sessions, store)
        except Exception as error:
            logger.error("inbox: status=round_failed error=%s", type(error).__name__)


async def _process(storage: ObjectStorage, store: DraftStore, key: str, result_key: str) -> None:
    if await _exists(storage, result_key):
        await storage.delete(key)
        return
    try:
        data = await storage.get_limited(key, MAX_PACKAGE_BYTES, warn_if_refused=True)
        if data is None:
            return
        outcome = await store.store(await asyncio.to_thread(read_package, data))
    except ObjectTooLarge:
        outcome = _rejected(
            [{"field": "package", "code": "too_large", "message": "投递包超过 20 MB"}]
        )
    except ObjectUnreadable:
        outcome = _rejected(
            [{"field": "package", "code": "unreadable", "message": "读不了这个投递包，请重新投递"}]
        )
    except PackageRejected as refused:
        outcome = _rejected(refused.errors)
    except Exception as error:
        if _is_temporary(error):
            raise
        logger.error("inbox: key=%s error=%s", key, type(error).__name__)
        outcome = Outcome("failed", "处理投递包时出错")
    # the result first: a package still there beside it is only deleted
    await storage.put(result_key, _result(outcome, store.public_site_url), "application/json")
    await storage.delete(key)
    logger.info("inbox: key=%s status=%s", key, outcome.status)


async def _exists(storage: ObjectStorage, key: str) -> bool:
    try:
        return await storage.get_limited(key, _MAX_RESULT_BYTES) is not None
    except ObjectTooLarge, ObjectUnreadable:
        return True


def _is_temporary(error: Exception) -> bool:
    """Storage or the database being away, which another round may find mended."""
    if isinstance(
        error, StorageUnavailable | OperationalError | InterfaceError | PoolTimeoutError | OSError
    ):
        return True
    return isinstance(error, DBAPIError) and error.connection_invalidated


def _rejected(errors: list[dict[str, str]]) -> Outcome:
    return Outcome("rejected", errors[0]["message"], errors=errors)


def _result(outcome: Outcome, public_site_url: str) -> bytes:
    result: dict[str, object] = {"status": outcome.status, "message": outcome.message}
    if outcome.post_id:
        result["editUrl"] = f"{public_site_url}/write/edit?id={outcome.post_id}"
    result["errors"] = outcome.errors
    return json.dumps(result).encode()
