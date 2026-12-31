from __future__ import annotations

import time


class OverBudgetError(Exception):
    """The work was given up: it used more processor time than it was allowed."""


class CpuBudget:
    """Processor time this thread may use from now on (design D16).

    Not time on the clock: on a small machine that also passes while others have their turn.
    Python cannot stop a thread, so the work itself asks `check` every so often.
    """

    def __init__(self, seconds: float) -> None:
        self._seconds = seconds
        self._start = time.thread_time()

    def used(self) -> float:
        return time.thread_time() - self._start

    def check(self) -> None:
        if self.used() > self._seconds:
            raise OverBudgetError
