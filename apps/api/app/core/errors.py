from __future__ import annotations

from typing import ClassVar


class DomainError(Exception):
    """Base class for all domain-level errors with an HTTP status code."""

    status_code: ClassVar[int]

    def __init__(
        self,
        message: str,
        *,
        headers: dict[str, str] | None = None,
        extra: dict[str, object] | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.headers = headers
        self.extra = extra


class BadRequestError(DomainError):
    status_code = 400


class UnauthorizedError(DomainError):
    status_code = 401


class NotFoundError(DomainError):
    status_code = 404


class ConflictError(DomainError):
    status_code = 409


class TooManyRequestsError(DomainError):
    status_code = 429

    def __init__(self, message: str, retry_after_seconds: int) -> None:
        extra: dict[str, object] = {"retryAfterSeconds": retry_after_seconds}
        headers: dict[str, str] = {"Retry-After": str(retry_after_seconds)}
        super().__init__(message, extra=extra, headers=headers)


class ServiceUnavailableError(DomainError):
    status_code = 503
