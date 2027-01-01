from __future__ import annotations

from datetime import date, datetime
from enum import IntEnum
from typing import Annotated

from pydantic import Field, StringConstraints

from app.core.schemas import CamelModel

# an account id as the console sends it; PostgreSQL rejects NUL in a query parameter
AccountId = Annotated[str, StringConstraints(min_length=1, max_length=128, pattern=r"^[^\x00]*$")]


class Days(IntEnum):
    """An enum and not a Literal, which would refuse the text of a query string."""

    WEEK = 7
    MONTH = 30
    QUARTER = 90


class DayViews(CamelModel):
    date: date
    views: int


class TopPost(CamelModel):
    title: str
    views: int


class Overview(CamelModel):
    daily: list[DayViews]
    since: date | None
    views: int
    top_posts: list[TopPost]


class AccountsQuery(CamelModel):
    ids: list[AccountId] = Field(min_length=1, max_length=50)


class AccountQuery(CamelModel):
    id: AccountId


class AccountNumbers(CamelModel):
    published_posts: int
    likes_and_favorites: int


class Accounts(CamelModel):
    users: dict[str, AccountNumbers]


class Moment(CamelModel):
    at: datetime


class AccountDetail(AccountNumbers):
    pen_name: str | None
    published: list[Moment]
    pending: list[Moment]
