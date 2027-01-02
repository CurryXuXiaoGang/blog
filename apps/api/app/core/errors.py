from __future__ import annotations

from typing import ClassVar


class DomainError(Exception):
    """Base class for all domain-level errors with an HTTP status code."""

    status_code: ClassVar[int]  # subclasses must set this

    def __init_subclass__(cls, **kw: object) -> None:
        super().__init_subclass__(**kw)
        if not hasattr(cls, "status_code"):
            raise TypeError(f"{cls.__name__} must define status_code")

    def __init__(
        self,
        message: str,
        *,
        headers: dict[str, str] | None = None,
        extra: dict[str, object] | None = None,
    ) -> None:
        if not hasattr(type(self), "status_code"):
            raise TypeError(
                f"Cannot instantiate {type(self).__name__}: status_code is not defined. "
                "Raise a concrete subclass instead."
            )
        super().__init__(message)
        self.message = message
        self.headers = headers
        self.extra = extra


class BadRequestError(DomainError):
    status_code = 400


class ValidationFailed(BadRequestError):
    """Fields the service refuses; `errors` names each one, never quoting it."""

    def __init__(self, errors: list[dict[str, str]], *, code: str = "validation_failed") -> None:
        extra: dict[str, object] = {"code": code, "errors": errors}
        super().__init__("提交的内容不符合要求", extra=extra)
        self.errors = errors


class UnauthorizedError(DomainError):
    status_code = 401


class ForbiddenError(DomainError):
    status_code = 403


class NotFoundError(DomainError):
    status_code = 404


class RequestTimeoutError(DomainError):
    status_code = 408


class ConflictError(DomainError):
    status_code = 409


class GoneError(DomainError):
    status_code = 410


class PayloadTooLargeError(DomainError):
    status_code = 413

    def __init__(self) -> None:
        super().__init__("提交的内容过大")


class TooManyRequestsError(DomainError):
    status_code = 429

    def __init__(
        self,
        message: str,
        retry_after_seconds: int,
        *,
        headers: dict[str, str] | None = None,
        extra: dict[str, object] | None = None,
    ) -> None:
        extra = {**(extra or {}), "retryAfterSeconds": retry_after_seconds}
        headers = {**(headers or {}), "Retry-After": str(retry_after_seconds)}
        super().__init__(message, extra=extra, headers=headers)


class ServiceUnavailableError(DomainError):
    status_code = 503
