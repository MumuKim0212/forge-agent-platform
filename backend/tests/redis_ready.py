"""shared helper for tests that drive `redis-cli` inside a freshly started
Redis container.

`container.status == "running"` only says the process was spawned, not that
`redis-server` has opened its socket yet. A first `redis-cli` exec right after
`start()` can therefore get `Connection refused` -- slow CI runners hit this
every time. Wait for the server to answer (with ANY reply, `NOAUTH` included:
the server is up, it just wants a password) before asserting on what it says.
"""

from __future__ import annotations

import time

_NOT_LISTENING = (b"Could not connect", b"Connection refused")


def wait_for_redis(container, *, timeout: float = 30.0, interval: float = 0.2) -> None:
    """Block until `redis-server` in `container` accepts a connection, or
    raise `AssertionError` after `timeout` seconds with the last output."""
    deadline = time.monotonic() + timeout
    out = b""
    while True:
        _code, out = container.exec_run(["redis-cli", "PING"])
        if not any(marker in out for marker in _NOT_LISTENING):
            return
        if time.monotonic() >= deadline:
            raise AssertionError(
                f"redis in {container.name} did not accept connections within {timeout}s: {out!r}"
            )
        time.sleep(interval)
