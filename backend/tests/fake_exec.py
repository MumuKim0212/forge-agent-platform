"""A container double for code that runs scripts through `services/container_exec.py`."""

from __future__ import annotations

from types import SimpleNamespace


class ExecDouble:
    """Mixin: the double defines `exec_run(argv) -> (exit code, output)`, and this answers the three
    low-level calls docker-py's own `exec_run` is made of with it."""

    id = "container-double"

    @property
    def client(self):
        return SimpleNamespace(api=_ExecApi(self.exec_run))


class _ExecApi:
    def __init__(self, answer) -> None:
        self._answer = answer
        self._argv: list[str] = []
        self._exit_code: int | None = None

    def exec_create(self, container_id, argv):
        self._argv = argv
        return {"Id": "exec-double"}

    def exec_start(self, exec_id, *, stream):
        assert stream  # read as it arrives: a bound on the output is worth nothing otherwise
        self._exit_code, output = self._answer(self._argv)
        yield output

    def exec_inspect(self, exec_id):
        return {"ExitCode": self._exit_code}
