from __future__ import annotations

import logging
import re
import sys
import traceback
from collections.abc import Iterable
from types import TracebackType

# Email addresses
_EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}")

# JWT-like tokens: three base64url segments, first starting with eyJ
_TOKEN_RE = re.compile(r"eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+")

# argon2 password hashes (any variant); fallback in case a hash reaches a log line
_ARGON2_HASH_RE = re.compile(r"\$argon2[a-z]*\$\S+")

# Sensitive key=value or key: value pairs (quoted keys/values as in JSON)
_SENSITIVE_KV_RE = re.compile(
    r'("?)'
    r"(password|passwd|code|token|accessToken|refreshToken|secret|authorization|cx_access)"
    r'("?)'
    r"(\s*[:=]\s*)"
    r'"?[^\s",}]+'
    r'"?',
    re.IGNORECASE,
)

# The DETAIL of a PostgreSQL error quotes the refused key or the whole row, account id included.
# The engines of the service strip it (core/db/session.py); this is for errors of any other
# connection. The quoted values can hold any text, a made-up end of the error too, so everything
# from DETAIL on goes. Relies on the server's messages being in English (lc_messages).
_DB_DETAIL_RE = re.compile(r"DETAIL:.*", re.DOTALL)

# Exact sensitive attribute key names (for LogRecord extra fields)
_SENSITIVE_KEYS_RE = re.compile(
    r"^(password|passwd|code|token|accessToken|refreshToken|secret|authorization|cx_access)$",
    re.IGNORECASE,
)


def redact(text: str) -> str:
    """Return *text* with emails, tokens, password hashes, sensitive key-value pairs, and the values
    a database error quotes masked."""
    text = _DB_DETAIL_RE.sub("DETAIL: [redacted]", text)
    text = _ARGON2_HASH_RE.sub("[hash]", text)
    text = _TOKEN_RE.sub("[token]", text)
    text = _EMAIL_RE.sub("[email]", text)
    text = _SENSITIVE_KV_RE.sub(r"\1\2\3\4[redacted]", text)
    return text


class RedactingFilter(logging.Filter):
    """Logging filter that redacts PII and credentials in-place on log records."""

    def filter(self, record: logging.LogRecord) -> bool:  # noqa: A003
        # Redact the formatted message and clear args to prevent double formatting.
        record.msg = redact(record.getMessage())
        record.args = ()

        # If there is exception info, format it, redact it, append to msg,
        # then clear exc_info so the formatter does not render it again.
        if record.exc_info:
            formatter = logging.Formatter()
            exc_text = formatter.formatException(record.exc_info)
            record.msg = f"{record.msg}\n{redact(exc_text)}"
            record.exc_info = None
            record.exc_text = None

        # Redact sensitive attributes added via extra=
        for key in list(vars(record).keys()):
            if _SENSITIVE_KEYS_RE.match(key):
                setattr(record, key, "[redacted]")

        return True


def install_log_redaction(handlers: Iterable[logging.Handler]) -> None:
    """Add a *RedactingFilter* to each handler that does not already have one."""
    for handler in handlers:
        if not any(isinstance(f, RedactingFilter) for f in handler.filters):
            handler.addFilter(RedactingFilter())


def redacted_excepthook(
    kind: type[BaseException], error: BaseException, trace: TracebackType | None
) -> None:
    """For sys.excepthook: the traceback of an uncaught error, redacted like a log line."""
    sys.stderr.write(redact("".join(traceback.format_exception(kind, error, trace))))
