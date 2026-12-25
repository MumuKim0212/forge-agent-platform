"""One wall-clock for the whole build (ADR 0047 Amendment 2026-12-24), and an end to waiting for an
engine that has gone quiet.

The timeout sweep cannot stop a build: it is a step of the loop that is busy running it. So the limit
is what each agent run is handed, and it used to be handed the full one every time.
"""

from __future__ import annotations

import socket
import threading

import docker
import pytest

from app.config import settings
from app.services import image_assembly
from app.services.status import BuildFailureReason
from tests.test_sandbox_build_executor_repair import (  # noqa: F401  (`build` is a fixture, used by name)
    A0,
    A1,
    BROKEN,
    FIXED,
    RepairHarness,
    Run,
    build,
)

MINUTE = 60


@pytest.fixture(autouse=True)
def twenty_minutes(monkeypatch):
    monkeypatch.setattr(settings, "build_max_duration_minutes", 20)


def _limits(h: RepairHarness) -> list[int | None]:
    return [run["timeout_seconds"] for run in h.inputs]


def test_a_repair_gets_what_the_earlier_attempts_left_and_not_the_full_limit_again(monkeypatch, build):  # noqa: F811
    h = RepairHarness(
        monkeypatch,
        [Run(A0, seconds=5 * MINUTE), Run(A0, seconds=7 * MINUTE), Run(A1)],
        smoke=[BROKEN, BROKEN, FIXED],
        repairs=2,
    )

    assert h.run(build).ok is True

    assert _limits(h) == [20 * MINUTE, 15 * MINUTE, 8 * MINUTE]


@pytest.mark.parametrize("repairs", [0, 1], ids=["loop off", "loop on"])
def test_time_spent_before_the_agent_starts_counts_too(monkeypatch, build, repairs):  # noqa: F811
    """Cloning a big repository, waiting for the proxy to come up."""
    h = RepairHarness(monkeypatch, [Run(A1)], repairs=repairs)
    build.started_at = h.clock.now
    h.clock.advance(3 * MINUTE)

    assert h.executor.execute(build).ok is True

    assert _limits(h) == [17 * MINUTE]


def test_a_run_that_starts_after_the_limit_gets_a_second_not_the_default(monkeypatch, build):  # noqa: F811
    """0 means "not given" to the sandbox runner, and what is not given is the full limit."""
    h = RepairHarness(monkeypatch, [Run(None, ok=False)])
    build.started_at = h.clock.now
    h.clock.advance(21 * MINUTE)

    result = h.executor.execute(build)

    assert (result.ok, result.reason) == (False, BuildFailureReason.TIMEOUT)
    assert _limits(h) == [1]


def test_a_run_with_no_start_time_keeps_the_default(monkeypatch, build):  # noqa: F811
    h = RepairHarness(monkeypatch, [Run(A1)])

    assert h.executor.execute(build).ok is True

    assert _limits(h) == [None]


# -- the image build ---------------------------------------------------------


@pytest.fixture()
def quiet_engine():
    """An engine that takes the request, sends what it is given (nothing, or the start of an answer)
    and then says no more. It hangs up after five seconds, so that code that would wait for ever
    fails its test instead of hanging it."""
    server = socket.create_server(("127.0.0.1", 0))
    done = threading.Event()
    box = {"answer": b""}

    def serve():
        try:
            connection, _ = server.accept()
        except OSError:
            return
        with connection, connection.makefile("rb") as request:
            connection.settimeout(5)
            length = 0
            while (line := request.readline()).strip():
                name, _, value = line.partition(b":")
                if name.lower() == b"content-length":
                    length = int(value)
            request.read(length)  # all of the build context, however the network cut it up
            connection.sendall(box["answer"])
            done.wait(5)

    thread = threading.Thread(target=serve, daemon=True)
    thread.start()
    box["client"] = docker.DockerClient(
        base_url=f"tcp://127.0.0.1:{server.getsockname()[1]}", version="1.44"
    )
    yield box
    done.set()
    thread.join(6)
    box["client"].close()
    server.close()


_FIRST_STEP = b'{"stream":"Step 1/9 : FROM python:3.11-slim"}\r\n'


@pytest.mark.parametrize(
    ("answer", "cause"),
    [
        (b"", "ReadTimeout"),
        (
            b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n"
            + f"{len(_FIRST_STEP):x}\r\n".encode() + _FIRST_STEP + b"\r\n",
            "ReadTimeoutError",
        ),
    ],
    ids=["nothing at all", "stuck in a step"],
)
def test_an_engine_that_goes_quiet_during_an_image_build_fails_it(
    tmp_path, monkeypatch, quiet_engine, answer, cause
):
    """Without a limit the only worker waits with it: no build, no deployment, and no word of it,
    because the lease is still being renewed."""
    monkeypatch.setattr(image_assembly, "BUILD_SILENCE_TIMEOUT_SECONDS", 0.5, raising=False)
    quiet_engine["answer"] = answer
    for name in ("skeleton", "workspace"):
        (tmp_path / name).mkdir()
    (tmp_path / "skeleton" / "Dockerfile").write_text("FROM python:3.11-slim\n")

    with pytest.raises(Exception) as raised:
        image_assembly.assemble_image(
            workspace_dir=str(tmp_path / "workspace"),
            template_skeleton_dir=str(tmp_path / "skeleton"),
            tag="t",
            labels={},
            docker_client=quiet_engine["client"],
        )

    assert raised.type is image_assembly.ImageAssemblyError  # what the executor turns into a failed build
    assert type(raised.value.__cause__).__name__ == cause
