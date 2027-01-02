from __future__ import annotations

from fastapi import APIRouter

from app.account_events import router as account_events_router
from app.content.admin_router import admin_router
from app.content.author_data.router import my_data_router
from app.content.authors.router import router as authors_router
from app.content.authors.start_router import open_writing_router, start_router
from app.content.feeds.router import feeds_router
from app.content.follows.router import follows_router
from app.content.interactions.data_router import data_router
from app.content.interactions.reactions_router import (
    public_reactions_router,
    reactions_router,
)
from app.content.interactions.views_router import router as views_router
from app.content.media.router import media_router, public_media_router
from app.content.owner_stats.router import router as owner_stats_router
from app.content.review.profiles_router import profile_reviews_router
from app.content.review.router import review_router
from app.content.routers import browse_router
from app.content.routers import router as posts_router
from app.content.search.router import router as search_router
from app.content.site_admin.router import site_admin_router

# downstream changes attach their routers here via include_router
api_v1 = APIRouter(prefix="/api/v1")
api_v1.include_router(posts_router)
api_v1.include_router(browse_router)
api_v1.include_router(admin_router)
api_v1.include_router(my_data_router)
api_v1.include_router(media_router)
api_v1.include_router(review_router)
api_v1.include_router(profile_reviews_router)
api_v1.include_router(site_admin_router)
api_v1.include_router(public_media_router)
api_v1.include_router(search_router)
api_v1.include_router(views_router)
api_v1.include_router(public_reactions_router)
api_v1.include_router(reactions_router)
api_v1.include_router(follows_router)
api_v1.include_router(data_router)
api_v1.include_router(account_events_router)
api_v1.include_router(owner_stats_router)
api_v1.include_router(feeds_router)
api_v1.include_router(authors_router)
api_v1.include_router(open_writing_router)
api_v1.include_router(start_router)
