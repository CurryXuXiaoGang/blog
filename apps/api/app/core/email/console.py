from __future__ import annotations

import sys
from typing import TextIO


class ConsoleEmailSender:
    """Development email sender that writes a formatted block to a stream.

    By default writes to ``sys.stderr`` so it does not pollute ``stdout``
    and does not interfere with structured JSON logging.  Does not use
    ``logging`` or ``print``.
    """

    def __init__(self, stream: TextIO | None = None) -> None:
        self._stream: TextIO = sys.stderr if stream is None else stream

    async def send(self, *, to: str, subject: str, body: str) -> None:
        """Write a ``[dev-mail] begin`` … ``[dev-mail] end`` block to the stream."""
        block = f"[dev-mail] begin\nTo: {to}\nSubject: {subject}\nBody:\n{body}\n[dev-mail] end\n"
        self._stream.write(block)
        self._stream.flush()
