"""Deletes and restores of everyone but the site owner (update-guest-limits design D6, D11, D12).

Each takes one of the turns that uploads share, and is given up when it takes too long. A call to
storage runs in a thread and cannot be called off, so the work has a task of its own: whoever
asked may be answered or gone, but the turn, the database connection and the lock on the image stay
taken until storage has really returned, and nothing is committed after that.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable, Coroutine
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession
from starlette.datastructures import State

from app.content.media.schemas import AdminMedia
from app.content.media.service import MediaService
from app.core.errors import (
    DomainError,
    GoneError,
    NotFoundError,
    ServiceUnavailableError,
    TooManyRequestsError,
)

# how long a change may wait for its turn; and how long after its request arrived it may still be
# committed
QUEUE_SECONDS = 5
COMMIT_SECONDS = 10
# how long a stopping process lets what is under way go on: the container is killed 30 s after it
# is told to stop
_SETTLE_SECONDS = 20
_BUSY_RETRY_SECONDS = 5
_TIMEOUT_CODE = "image_change_timeout"
_NOT_DELETED = "没删成，请稍后再试"
_NOT_RESTORED = "没恢复成，请稍后再试"

logger = logging.getLogger(__name__)


async def delete_in_turn(
    state: State, account: str, media_id: uuid.UUID, *, arrived: float
) -> None:
    """`clean_up` is the caller's to run once this has returned and the answer is sent."""
    await _in_turn(
        state,
        account,
        lambda service, before_commit: service.hide(media_id, before_commit),
        arrived=arrived,
        sentence=_NOT_DELETED,
        tidy=lambda: _clean_up(state, account, media_id, if_deleted=True),
    )


async def restore_in_turn(
    state: State, account: str, media_id: uuid.UUID, *, arrived: float
) -> AdminMedia:
    """As `delete_in_turn`. One that fails removes the original it may have copied back."""
    return await _in_turn(
        state,
        account,
        lambda service, before_commit: service.bring_back(media_id, before_commit),
        arrived=arrived,
        sentence=_NOT_RESTORED,
        tidy=lambda: _clean_up(state, account, media_id, if_deleted=False),
        undo=lambda: _clean_up(state, account, media_id, if_deleted=True),
    )


async def clean_up(state: State, account: str, media_id: uuid.UUID, *, if_deleted: bool) -> None:
    """Remove the copy that a committed change left behind, in a turn of its own."""
    # waited for, not awaited: a cancelled request leaves the image locked until storage returns
    await asyncio.wait({_keep(state, _clean_up(state, account, media_id, if_deleted=if_deleted))})


async def settle(state: State) -> None:
    """Let what is under way end, before the database goes away."""
    try:
        async with asyncio.timeout(_SETTLE_SECONDS):
            await _until_none(state)
    except TimeoutError:
        for task in list(state.image_tasks):
            task.cancel()
        await _until_none(state)


async def _until_none(state: State) -> None:
    # again and again, because one that ends may leave its cleaning up to another
    while state.image_tasks:
        await asyncio.wait(state.image_tasks)


class _Limit:
    """Whether a change may still take effect."""

    def __init__(self, deadline: float, failure: Callable[[], DomainError]) -> None:
        self.deadline = deadline
        self.failure = failure
        self.given_up = False
        self.committing = False

    def before_commit(self) -> None:
        if self.given_up or asyncio.get_running_loop().time() > self.deadline:
            raise self.failure()
        self.committing = True


async def _in_turn[T](
    state: State,
    account: str,
    change: Callable[[MediaService, Callable[[], None]], Awaitable[T]],
    *,
    arrived: float,
    sentence: str,
    tidy: Callable[[], Coroutine[Any, Any, None]],
    undo: Callable[[], Coroutine[Any, Any, None]] | None = None,
) -> T:
    """`tidy` is run here only if the request goes away while the change is being committed;
    `undo` after a failure."""

    def failure() -> DomainError:
        return ServiceUnavailableError(sentence, extra={"code": _TIMEOUT_CODE})

    slots, work = state.image_change_slots, state.image_work
    limit = _Limit(arrived + COMMIT_SECONDS, failure)
    loop = asyncio.get_running_loop()
    if loop.time() > limit.deadline:
        raise failure()
    if not slots.enter(account):
        raise TooManyRequestsError(sentence, _BUSY_RETRY_SECONDS, extra={"code": "image_busy"})
    try:
        async with asyncio.timeout_at(min(loop.time() + QUEUE_SECONDS, limit.deadline)):
            await work.acquire()
    except BaseException as error:
        slots.leave(account)
        if isinstance(error, TimeoutError):
            # a limit that was set, not a fault: a 503 would count towards the server-error alarm
            raise TooManyRequestsError(
                sentence, _BUSY_RETRY_SECONDS, extra={"code": _TIMEOUT_CODE}
            ) from None
        raise

    async def run() -> T:
        # the first use of the database, and closed before the turn is given up
        async with state.session_factory() as session:
            return await change(_service(state, session, account), limit.before_commit)

    def ended(task: asyncio.Task[T]) -> None:
        work.release()
        slots.leave(account)
        if task.cancelled():
            return
        error = task.exception()
        if error is None:
            # the request that would have cleaned up after its answer is gone
            if limit.given_up:
                _keep(state, tidy())
            return
        # nobody is left to be told
        if limit.given_up and not isinstance(error, DomainError):
            logger.error("image change failed: %s", type(error).__name__)
        # here and not in a background task of the request, which an exception drops
        if undo is not None and not isinstance(error, (NotFoundError, GoneError)):
            _keep(state, undo())

    task = _keep(state, run())
    # a callback, because a task cancelled before its first step runs nothing of its own
    task.add_done_callback(ended)
    try:
        await asyncio.wait({task}, timeout=limit.deadline - loop.time())
        # past this point only the database knows how it ends
        if limit.committing:
            await asyncio.wait({task})
    finally:
        limit.given_up = True
    if not task.done():
        raise failure()
    return task.result()


async def _clean_up(state: State, account: str, media_id: uuid.UUID, *, if_deleted: bool) -> None:
    try:
        async with state.image_work, state.session_factory() as session:
            await _service(state, session, account).remove_leftover(media_id, if_deleted=if_deleted)
    except Exception as error:
        logger.error("image cleanup failed: %s", type(error).__name__)


def _service(state: State, session: AsyncSession, account: str) -> MediaService:
    return MediaService(session, state.storage, state.clock, state.reader_memory, owner_id=account)


def _keep[T](state: State, work: Coroutine[Any, Any, T]) -> asyncio.Task[T]:
    """Started, and referred to until it ends: the event loop itself does not."""
    task = asyncio.create_task(work)
    state.image_tasks.add(task)
    task.add_done_callback(state.image_tasks.discard)
    return task
