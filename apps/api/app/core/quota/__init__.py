"""Usage limits (design D12)."""

from app.core.quota.repositories import lock_quota

__all__ = ["lock_quota"]
