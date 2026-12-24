"""A short `python` script run INSIDE a container that also runs generated code.

The platform talks to a preview or a deployed service through `docker exec` (the container has no
published port). The generated code must neither answer in the script's place nor hold the platform:

- **Isolated mode (`-I`).** `python -c` puts the working directory first on the import path, and that
  directory is the generated code: an `app/urllib/` ran instead of the standard library, with its own
  answer and without the script's time limit.
- **A time limit and an output limit on THIS side.** The generated code runs as the same user in the
  same process namespace, so it can freeze the script (`SIGSTOP`) or write to its stdout. The deadline
  and the read limit inside a script are the ones that normally act; these are the ones that hold.
"""

from __future__ import annotations

import threading

# The longest one forwarded HTTP request may take in all (each socket operation has its own timeout).
REQUEST_WALL_CLOCK_SECONDS = 30.0
# How much longer than the script's own deadline this side waits, so that the script ends itself.
HOST_GRACE_SECONDS = 5.0
# What a script prints besides the body it forwards: two header lines, or a traceback.
OUTPUT_OVERHEAD_BYTES = 64 * 1024


class ExecCutOff(RuntimeError):
    """A limit of this side was reached. Fixed text: what the container printed is not in it."""


def read_script(container, script: str, *, max_output_bytes: int) -> tuple[int | None, bytes]:
    """`python -I -c script` in `container`: its exit code, and stdout and stderr together (what
    `container.exec_run` returns). Raises `ExecCutOff` past `max_output_bytes`, holding no more
    than that. It has no time limit: for a caller that has its own; everyone else, `run_script`."""
    api = container.client.api
    exec_id = api.exec_create(container.id, ["python", "-I", "-c", script])["Id"]
    output = bytearray()
    stream = api.exec_start(exec_id, stream=True)
    for chunk in stream:
        if len(output) + len(chunk) > max_output_bytes:
            stream.close()
            raise ExecCutOff(f"the container printed more than {max_output_bytes} bytes")
        output += chunk
    return api.exec_inspect(exec_id)["ExitCode"], bytes(output)


def run_script(container, script: str, *, seconds: float, max_output_bytes: int) -> tuple[int | None, bytes]:
    """`read_script` within `seconds`; `ExecCutOff` past them. docker-py's streaming read cannot
    time out, so it runs in a daemon thread: one that is still blocked is left behind and ends when
    its container is removed."""
    box: dict = {}

    def _read() -> None:
        try:
            box["result"] = read_script(container, script, max_output_bytes=max_output_bytes)
        except BaseException as exc:  # noqa: BLE001 - raised in the caller's thread below
            box["error"] = exc

    thread = threading.Thread(target=_read, name="container-exec", daemon=True)
    thread.start()
    thread.join(seconds)
    if "error" in box:
        raise box["error"]
    if "result" not in box:
        raise ExecCutOff(f"no answer from the container within {seconds:g} seconds")
    return box["result"]
