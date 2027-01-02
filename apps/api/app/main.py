from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any

import httpx
from fastapi import FastAPI

from app import probes
from app.content.author_data.downloads import ExportCounts
from app.content.author_data.service import account_cleanup, run_sweep
from app.content.inbox.processor import run_inbox
from app.content.inbox.service import DraftStore
from app.content.interactions.cleanup import erase_deleted_account, run_cleanup
from app.content.interactions.views_service import ViewDedupe, run_expiry
from app.content.media.changes import settle
from app.content.media.thumbnails import Thumbnails
from app.content.search.index import SearchIndex
from app.core.account_events import AccountCleanup
from app.core.admin import install_private_middleware
from app.core.auth import TokenVerifier
from app.core.config import Settings, get_settings
from app.core.db.session import (
    create_inbox_session_factory,
    create_session_factory,
    dispose_session_factory,
)
from app.core.logging import setup_logging
from app.core.openapi import install_custom_openapi, operation_id
from app.core.problem import install_error_handlers
from app.core.quota import (
    ByteBudget,
    DailyByteCounter,
    KeyedWindowCounter,
    WindowCounter,
    run_counter_expiry,
)
from app.core.quota.limits import DAILY_PROFILE_CHANGES, DAILY_STARTS, DAILY_SUBMITS
from app.core.quota.slots import Places, Slots, Turns
from app.core.storage import StorageUnavailable, storage_from_settings
from app.router import api_v1

logger = logging.getLogger(__name__)

# what readers may be sent of images in a day (design D12)
_DAILY_IMAGE_TRAFFIC_BYTES = 3 * 1024**3
# image bytes held until they are sent, and how long a read waits for room among them (design D38);
# the site's proxy gives up after 30 idle seconds with a plain 500: the wait alone is below that,
# but the wait followed by a slow bucket read (up to about 26 s with its retry) can exceed it
_IMAGE_MEMORY_BYTES = 64 * 1024**2
_IMAGE_MEMORY_WAIT_SECONDS = 10
# the same for exports, which hold an image for as long as their receiver takes: their own, so that
# slow downloads leave readers their images (fix-export-repeat-download design D18)
_EXPORT_MEMORY_BYTES = 48 * 1024**2
# export requests under way for each account, and how long one more waits for one of them to end;
# below the proxy's 30 idle seconds (same)
_EXPORTS_PER_ACCOUNT = 8
_EXPORT_WAIT_SECONDS = 15
# uploads under way of everyone but the site owner, one for each account; and how many of them,
# and of deletes and restores of images, are processed at a time, each holding a database connection
# (update-guest-limits design D3, D6)
_GUEST_UPLOADS = 6
_GUEST_IMAGE_WORK = 2
# writes under way of everyone but the site owner, for each account and together, each holding a
# database connection, and how long one waits for a place; sized so that the site owner and readers
# keep at least 5 of the pool's connections (update-guest-limits design D16)
_WRITES_PER_ACCOUNT = 3
_WRITES_TOGETHER = 4
_WRITE_WAIT_SECONDS = 5
# bodies of those writes being received, for each account and together, each up to 1 MB in memory;
# who finds all taken waits as long as for a place, unread (update-guest-limits design D18)
_BODIES_PER_ACCOUNT = 3
_BODIES_TOGETHER = 16


def create_app(settings: Settings | None = None) -> FastAPI:
    if settings is None:
        settings = get_settings()

    setup_logging(settings)

    # Capture settings in a closure so the lifespan has access without module-level state.
    _settings = settings

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        factory = create_session_factory(_settings)
        app.state.session_factory = factory
        inbox: asyncio.Task[None] | None = None
        expiry: asyncio.Task[None] | None = None
        sweep: asyncio.Task[None] | None = None
        # whatever is switched on: not every counter of an account belongs to a switch (D49)
        counter_expiry = asyncio.create_task(
            run_counter_expiry(lambda: app.state.clock(), app.state.account_counters)
        )
        cleanup = asyncio.create_task(run_cleanup(factory, lambda: app.state.clock()))
        try:
            if _settings.view_count_enabled:
                expiry = asyncio.create_task(
                    run_expiry(
                        lambda: app.state.clock(),
                        app.state.view_dedupe,
                        app.state.view_address_rate,
                    )
                )
            # a local stand-in starts empty; production's bucket comes from CloudFormation
            if not _settings.is_production and _settings.s3_endpoint_url:
                try:
                    await app.state.storage.ensure_bucket()
                except StorageUnavailable:
                    logger.warning("the local image bucket could not be created")
            async with httpx.AsyncClient() as http:
                app.state.token_verifier = TokenVerifier(_settings.auth_service_url, http)
                if app.state.storage.configured:
                    # its own sessions: their waits on the database are bounded, a request's are not
                    sessions = create_inbox_session_factory(factory)
                    store = DraftStore(
                        sessions,
                        app.state.storage,
                        app.state.clock,
                        app.state.reader_memory,
                        _settings.public_site_url,
                    )
                    inbox = asyncio.create_task(run_inbox(app.state.storage, sessions, store))
                    sweep = asyncio.create_task(
                        run_sweep(sessions, app.state.storage, lambda: app.state.clock())
                    )
                yield
        finally:
            for task in (inbox, expiry, counter_expiry, cleanup, sweep):
                if task is not None:
                    task.cancel()
                    # not `await task`: that would raise the cancellation just asked for
                    await asyncio.wait([task])
            await settle(app.state)
            await dispose_session_factory(factory)

    # A slash redirect is absolute and, behind the site's proxy, would name the address inside the
    # task (design D26): an address with a slash too many is simply not found.
    app = FastAPI(
        lifespan=lifespan, generate_unique_id_function=operation_id, redirect_slashes=False
    )
    app.state.settings = _settings
    app.state.storage = storage_from_settings(_settings)
    app.state.clock = lambda: datetime.now(UTC)
    app.state.reader_traffic = DailyByteCounter(_DAILY_IMAGE_TRAFFIC_BYTES)
    app.state.reader_memory = ByteBudget(
        _IMAGE_MEMORY_BYTES, wait_seconds=_IMAGE_MEMORY_WAIT_SECONDS
    )
    app.state.thumbnails = Thumbnails()
    app.state.export_memory = ByteBudget(
        _EXPORT_MEMORY_BYTES, wait_seconds=_IMAGE_MEMORY_WAIT_SECONDS
    )
    app.state.export_places = Turns(_EXPORTS_PER_ACCOUNT, wait_seconds=_EXPORT_WAIT_SECONDS)
    app.state.upload_slots = Slots(_GUEST_UPLOADS)
    app.state.image_change_slots = Slots(None)  # one delete or restore for each account
    app.state.image_tasks = set[asyncio.Task[Any]]()  # those under way, and their cleaning up
    app.state.image_work = asyncio.Semaphore(_GUEST_IMAGE_WORK)
    app.state.write_places = Places(
        _WRITES_PER_ACCOUNT, _WRITES_TOGETHER, wait_seconds=_WRITE_WAIT_SECONDS
    )
    app.state.body_places = Places(
        _BODIES_PER_ACCOUNT, _BODIES_TOGETHER, wait_seconds=_WRITE_WAIT_SECONDS
    )
    app.state.leave_slots = Slots(None)  # one leaving for each account
    app.state.search_index = SearchIndex()
    app.state.search_rate = WindowCounter(60, 60)  # all readers together (design D10)
    # view counting (post-views design D8, D15): all in this process, which is the only task
    app.state.view_address_rate = KeyedWindowCounter(30, 60)
    app.state.view_site_rate = WindowCounter(600, 60)
    app.state.view_dedupe = ViewDedupe()
    # likes and favorites, for each account; what the minute refuses takes nothing from the day's
    app.state.reaction_minute_rate = KeyedWindowCounter(30, 60)
    app.state.reaction_daily_rate = KeyedWindowCounter(500, 86400)
    # follows and unfollows, counted apart from likes and favorites
    app.state.follow_minute_rate = KeyedWindowCounter(30, 60)
    app.state.follow_daily_rate = KeyedWindowCounter(200, 86400)
    app.state.export_rate = KeyedWindowCounter(5, 3600)  # a reader's own data, for each account
    app.state.submit_rate = KeyedWindowCounter(DAILY_SUBMITS, 86400)  # posts handed in for review
    app.state.start_rate = KeyedWindowCounter(DAILY_STARTS, 86400)  # times of starting to write
    app.state.profile_rate = KeyedWindowCounter(DAILY_PROFILE_CHANGES, 86400)  # by a writer
    # an author's downloads of their own content in 24 hours, keyed by account id (design D8);
    # not export_rate, which limits a reader's data. A restart counts from nothing
    app.state.export_counts = ExportCounts()
    # writes of everyone but the site owner, for each account (update-guest-limits design D5)
    app.state.write_rate = KeyedWindowCounter(120, 60)
    # every counter kept by account id, for the loop that clears them; later ones append here
    app.state.account_counters = [
        app.state.export_counts,
        app.state.reaction_minute_rate,
        app.state.reaction_daily_rate,
        app.state.follow_minute_rate,
        app.state.follow_daily_rate,
        app.state.export_rate,
        app.state.submit_rate,
        app.state.start_rate,
        app.state.write_rate,
        app.state.profile_rate,
    ]
    # what a deleted account's notice runs; a change that keeps data about readers appends here
    owner = _settings.author_account_id
    app.state.account_cleanups = list[AccountCleanup](
        [
            # the author first: the other way round, whom an account follows would be locked
            # before who follows it, and two notices could deadlock (add-author-follows D29)
            account_cleanup(None if owner is None else owner.get_secret_value()),
            erase_deleted_account,
        ]
    )
    app.state.feed_rate = WindowCounter(120, 60)  # both addresses, all readers (design D21)
    app.include_router(probes.router)
    app.include_router(api_v1)
    install_error_handlers(app)
    install_private_middleware(app)
    install_custom_openapi(app)

    return app
