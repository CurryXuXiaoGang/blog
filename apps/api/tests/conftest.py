"""Applies to every test, before anything imports boto3 (design D26).

The environment is overwritten, not defaulted: the developer's own AWS login, which may be an
administrator's, must not reach a test run.
"""

from __future__ import annotations

import faulthandler
import os
import threading
from collections.abc import Generator
from types import FunctionType

import pytest

for _name in (
    "AWS_PROFILE",
    "AWS_DEFAULT_PROFILE",
    "AWS_SESSION_TOKEN",
    "AWS_SECURITY_TOKEN",
    "AWS_ENDPOINT_URL",
    "AWS_IGNORE_CONFIGURED_ENDPOINT_URLS",  # would switch the endpoint below off
    "MEDIA_BUCKET",
    "S3_ENDPOINT_URL",
):
    os.environ.pop(_name, None)

os.environ.update(
    {
        "AWS_ACCESS_KEY_ID": "local",
        "AWS_SECRET_ACCESS_KEY": "local",
        "AWS_CONFIG_FILE": "/nonexistent/aws-config",
        "AWS_SHARED_CREDENTIALS_FILE": "/nonexistent/aws-credentials",
        "AWS_EC2_METADATA_DISABLED": "true",
        # a client built without an endpoint would otherwise go to real AWS
        "AWS_ENDPOINT_URL_S3": "http://s3.invalid",
        # nor may asking who the caller is; a test standing in for STS removes this inside mock_aws
        "AWS_ENDPOINT_URL_STS": "http://sts.invalid",
        # lets moto recognise the unresolvable test endpoint; read when moto is first imported
        "MOTO_S3_CUSTOM_ENDPOINTS": "http://s3.invalid",
    }
)


_STDERR = pytest.StashKey[int]()


def pytest_configure(config: pytest.Config) -> None:
    # taken now, while capture is suspended: the forced exit loses whatever was captured
    config.stash[_STDERR] = os.dup(2)


def pytest_unconfigure(config: pytest.Config) -> None:
    if _STDERR in config.stash:
        os.close(config.stash[_STDERR])
        del config.stash[_STDERR]


def _hold(
    entered: threading.Event,
    done: threading.Event,
    warn_after: float | None,
    fd: int,
    warning: bytes,
) -> None:
    entered.set()
    if not done.wait(warn_after):
        os.write(fd, warning)
        done.wait()


@pytest.hookimpl(trylast=True)
def pytest_exception_interact(node: pytest.Item | pytest.Collector) -> None:
    # pytest's own hook disarms the limit on any failure, on behalf of a debugger, which would
    # leave a failed test free to hang in its teardown for ever
    timeout = float(node.config.getini("faulthandler_timeout") or 0.0)
    if isinstance(node, pytest.Item) and timeout > 0 and not node.config.getoption("usepdb"):
        faulthandler.dump_traceback_later(
            timeout,
            file=node.config.stash[_STDERR],
            exit=bool(node.config.getini("faulthandler_exit_on_timeout")),
        )


@pytest.hookimpl(wrapper=True)
def pytest_runtest_protocol(item: pytest.Item) -> Generator[None, object, object]:
    """Keep the running test's name in the stack dump that precedes a forced exit."""
    timeout = float(item.config.getini("faulthandler_timeout") or 0.0)
    entered, done = threading.Event(), threading.Event()
    # The dump lists every thread by function name, and an async test hung on an await has no
    # frame of its own there. So a thread whose function is named after the test stays beside it.
    hold = FunctionType(_hold.__code__.replace(co_name=item.nodeid), globals())
    warning = f"\nstill running near the {timeout:g}s limit: {item.nodeid}\n"
    thread = threading.Thread(
        target=hold,
        args=(
            entered,
            done,
            timeout * 0.9 if timeout > 0 else None,
            item.config.stash[_STDERR],
            warning.encode(errors="backslashreplace"),
        ),
        daemon=True,
    )
    thread.start()
    # a hang that never releases the GIL would otherwise beat the thread to its own frame
    entered.wait()
    try:
        return (yield)
    finally:
        done.set()
        thread.join()
