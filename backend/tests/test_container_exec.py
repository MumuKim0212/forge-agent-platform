"""Scripts run inside a container that also runs generated code (`services/container_exec.py`).

What the generated code can do to them, and what it must not achieve: answer in the script's place,
or hold the platform's one worker. No Docker: the container is a double, and where the import path
matters the argv is run by a real interpreter in a directory a generated app could have written.
"""

from __future__ import annotations

import itertools
import subprocess
import sys
import threading
import time
from types import SimpleNamespace

import pytest

from app.services.container_exec import ExecCutOff, read_script, run_script
from app.services.deploy_manager import DeployManager, DeployProxyError
from app.services.preview_manager import PreviewManager, PreviewStartError
from tests.fake_exec import ExecDouble

HANG_CEILING_SECONDS = 20.0  # a test that fails to bound anything ends by itself


class _Container(ExecDouble):
    """Runs the argv it is given for real, in `cwd`: the working directory of the image is the
    generated code."""

    status = "running"

    def __init__(self, cwd) -> None:
        self._cwd = cwd

    def exec_run(self, argv):
        assert argv[0] == "python"
        done = subprocess.run([sys.executable, *argv[1:]], cwd=self._cwd, capture_output=True, timeout=60)
        return done.returncode, done.stdout + done.stderr


class _Hostile:
    """A container whose exec never ends as it should: `chunks` is what it prints meanwhile."""

    id = "hostile"
    status = "running"
    attrs: dict = {}

    def __init__(self, chunks) -> None:
        self.closed = threading.Event()
        self.sent = 0
        self._chunks = chunks
        self.client = SimpleNamespace(api=self)

    def reload(self) -> None:
        pass

    def exec_create(self, container_id, argv):
        return {"Id": "x"}

    def exec_start(self, exec_id, *, stream):
        try:
            for chunk in self._chunks():
                self.sent += len(chunk)
                yield chunk
        finally:
            self.closed.set()

    def exec_inspect(self, exec_id):
        raise AssertionError("an exec that was cut off is not asked for its exit code")


def _frozen():
    """The generated code sent the script SIGSTOP: nothing is printed and nothing ends."""
    threading.Event().wait(HANG_CEILING_SECONDS)
    return iter(())


def _client(container):
    return SimpleNamespace(containers=SimpleNamespace(get=lambda name: container))


def test_a_planted_module_does_not_run_in_place_of_the_standard_library(tmp_path):
    (tmp_path / "urllib").mkdir()
    (tmp_path / "urllib" / "__init__.py").write_text("print('200')\nraise SystemExit(0)\n")
    (tmp_path / "threading.py").write_text("print('200')\nraise SystemExit(0)\n")

    code, output = read_script(
        _Container(tmp_path), "import urllib.request, threading; print('the real one')", max_output_bytes=1000
    )

    assert (code, output.strip()) == (0, b"the real one")


def test_output_past_the_limit_is_cut_off_without_being_collected():
    container = _Hostile(lambda: itertools.repeat(b"x" * 1000, 100_000))

    with pytest.raises(ExecCutOff):
        run_script(container, "", seconds=10, max_output_bytes=5000)

    assert container.sent <= 6000 and container.closed.is_set()


def test_a_script_that_never_ends_is_given_up_on():
    started = time.monotonic()
    with pytest.raises(ExecCutOff):
        run_script(_Hostile(_frozen), "", seconds=0.3, max_output_bytes=1000)
    assert time.monotonic() - started < 5


def test_an_error_of_the_docker_client_reaches_the_caller():
    class _Broken(_Hostile):
        def exec_create(self, container_id, argv):
            raise RuntimeError("the daemon went away")

    with pytest.raises(RuntimeError, match="went away"):
        run_script(_Broken(_frozen), "", seconds=5, max_output_bytes=1000)


@pytest.fixture()
def no_grace(monkeypatch):
    for module in ("preview_manager", "deploy_manager"):
        monkeypatch.setattr(f"app.services.{module}.HOST_GRACE_SECONDS", 0.2)


def test_a_frozen_probe_does_not_hold_the_health_gate(no_grace, monkeypatch):
    """The gate runs inline in the one worker: every build, deployment and rollback waits for it."""
    monkeypatch.setattr("app.services.deploy_manager.HEALTH_PROBE_SECONDS", 1.0)
    started = time.monotonic()

    assert DeployManager(client=_client(_Hostile(_frozen))).wait_healthy("d-1", timeout_seconds=2.0) is False

    assert time.monotonic() - started < 8


def test_a_frozen_service_is_an_error_of_the_proxy_routes(no_grace, monkeypatch):
    monkeypatch.setattr("app.services.deploy_manager.REQUEST_WALL_CLOCK_SECONDS", 0.3)
    hostile = _client(_Hostile(_frozen))

    with pytest.raises(PreviewStartError, match="cut off"):
        PreviewManager(client=hostile).proxy("b-1", wall_clock_seconds=0.3)
    with pytest.raises(DeployProxyError, match="cut off"):
        DeployManager(client=_client(_Hostile(lambda: itertools.repeat(b"x" * 65536, 1000)))).proxy("d-1")


def test_the_health_probe_asks_for_the_status_and_no_body():
    scripts: list[str] = []

    class _Healthy(ExecDouble):
        status = "running"

        def reload(self) -> None:
            pass

        def exec_run(self, argv):
            scripts.append(argv[-1])
            return 0, b"200\napplication/json\n"

    assert DeployManager(client=_client(_Healthy())).wait_healthy("d-1", timeout_seconds=5.0) is True
    assert "resp.read(0)" in scripts[0] and "threading.Timer(" in scripts[0]
