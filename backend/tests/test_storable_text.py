"""Text that a database cannot keep: a NUL character on Postgres, a lone surrogate anywhere (`app/text.py`).

What an agent wrote is cleaned and the build goes on; what a user sent is refused with a 422. Both
used to end in an error out of the database: a build that had succeeded stayed RUNNING, a trace was
lost with its diff, a request was answered 500.
"""

from __future__ import annotations

import importlib
import json
import pkgutil
import typing

import pytest
from fastapi.routing import APIRoute
from pydantic import BaseModel, ValidationError
from sqlalchemy import create_engine, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker

import app.routers as routers_package
from app import worker
from app.models.build import Build
from app.models.build_trace import BuildTrace
from app.models.project import Project
from app.models.template import Template
from app.models.user import User
from app.schemas.approval import ApprovalDecisionInput
from app.schemas.types import RequestModel
from app.seed import seed
from app.services import build_queue
from app.services.build_executor import ExecutionResult
from app.services.build_trace import DIFF_COMPUTED, bound_log, store_trace
from app.services.status import BuildFailureReason, BuildStatus
from app.text import storable
from tests.test_agent_adapter import _harvest_with, _run_on

NUL = "\x00"
LONE = "\ud800"
SAFE = "\ufffd"


def test_only_what_cannot_be_stored_is_replaced_and_the_length_stays():
    assert storable(f"a{NUL}b{LONE}c\udfffd") == f"a{SAFE}b{SAFE}c{SAFE}d"
    kept = "할 일 목록 ✅ 🧑‍💻 \t\r\n\x01\x7f"
    assert storable(kept) == kept


def test_the_agents_summary_is_clean_from_the_moment_it_is_read(tmp_path):
    """It goes to the build's row and to the git host, in the pull request's text."""
    harvested = _harvest_with(tmp_path, '{"ok": true, "summary": "done\\u0000 \\ud800"}')

    result = _run_on(tmp_path, harvested)

    assert (result.ok, result.summary) == (True, f"done{SAFE} {SAFE}")


def test_the_log_is_stored_clean():
    assert bound_log(f"line{NUL}{LONE}\n") == (f"line{SAFE}{SAFE}\n", False)


class _Finished:
    """An executor whose build succeeded with this summary, handed on as it is."""

    def __init__(self, summary: str) -> None:
        self.summary = summary

    def execute(self, build: Build) -> ExecutionResult:
        return ExecutionResult(ok=True, agent_summary=self.summary)


def _running_build(db) -> Build:
    owner = db.scalars(select(User).where(User.role == "requester")).first()
    project = Project(
        name="p", owner_id=owner.id, team_id=owner.team_id, template_id=db.scalars(select(Template)).first().id
    )
    db.add(project)
    db.flush()
    build = Build(project_id=project.id, type="create", status=BuildStatus.RUNNING)
    db.add(build)
    db.commit()
    return build


def test_a_result_the_database_refuses_fails_the_build_instead_of_leaving_it_running(
    db_session, monkeypatch, caplog
):
    """Whatever the reason, a connection that was lost during the build for one."""

    def refused(db, build):
        raise OperationalError("UPDATE builds", {}, Exception("server closed the connection"))

    build = _running_build(db_session)
    monkeypatch.setattr(build_queue, "_advance_on_preview", refused)  # only a success goes through it

    class _WithPreview(_Finished):
        def execute(self, build):
            build.preview_url = "/api/preview"
            return super().execute(build)

    result = worker.run_one_build(db_session, build, _WithPreview("done"))

    assert (result.status, result.failure_reason) == (BuildStatus.FAILED, BuildFailureReason.INFRA_ERROR)
    assert result.failure_detail == (
        "the build finished, but its result could not be saved (OperationalError); see the worker log"
    )
    assert result.preview_url is None  # nothing of the refused save stays on the row
    assert "could not be saved" in caplog.text


# -- what a user sends -------------------------------------------------------


def _request_bodies() -> dict[str, type[BaseModel]]:
    """Every model a route in `app/routers/` takes as its body, by name -- read from the routers
    themselves, so the ones only some modes register are in it."""
    found = {}
    for module_info in pkgutil.iter_modules(routers_package.__path__):
        router = getattr(importlib.import_module(f"app.routers.{module_info.name}"), "router", None)
        for route in getattr(router, "routes", ()):
            if isinstance(route, APIRoute):
                for param in route.dependant.body_params:
                    annotation = param.field_info.annotation
                    for candidate in (annotation, *typing.get_args(annotation)):
                        if isinstance(candidate, type) and issubclass(candidate, BaseModel):
                            found[candidate.__name__] = candidate
    return found


def test_every_request_body_checks_its_strings():
    bodies = _request_bodies()
    assert {"ProjectCreate", "ChangeRequestCreate", "SignupCreate", "ApprovalDecisionInput"} <= set(bodies)
    assert [name for name, model in sorted(bodies.items()) if not issubclass(model, RequestModel)] == []


@pytest.mark.parametrize("bad", ['"a\\u0000b"', '"a\\ud800b"'], ids=["nul", "half a pair"])
def test_a_string_that_cannot_be_stored_is_refused_by_the_model(bad):
    """`comment` has no rule of its own, so nothing but the base class looks at it."""
    with pytest.raises(ValidationError) as caught:
        ApprovalDecisionInput.model_validate(json.loads(f'{{"comment": {bad}}}'))
    [problem] = caught.value.errors()
    assert problem["loc"] == ("comment",)
    assert ApprovalDecisionInput(comment="좋습니다 \U0001f44d\n").comment == "좋습니다 \U0001f44d\n"


@pytest.mark.parametrize("field", ["name", "nl_request"])
def test_a_request_with_a_nul_character_is_answered_422_and_names_the_field(client, seeded_ids, field):
    body = {
        "name": "notes",
        "nl_request": "a list of notes",
        "team_id": seeded_ids["team_id"],
        "template_id": seeded_ids["template_id"],
    }

    answer = client.post(
        "/api/projects",
        json={**body, field: f"a{NUL}b"},
        headers={"X-Forge-User-Id": seeded_ids["user_id"]},
    )

    assert answer.status_code == 422, answer.text
    [problem] = answer.json()["detail"]
    assert problem["loc"] == ["body", field]
    assert "NUL" in problem["msg"]


# -- a real Postgres ---------------------------------------------------------


@pytest.mark.integration
def test_postgres_refuses_a_nul_and_no_build_is_left_running_for_it(scratch_postgres_url):
    """The database this is about, with the migrated schema and the worker's own functions: the trace
    is stored, and a result that still carries a NUL fails its build with a reason."""
    from alembic import command

    from tests import migration_parity_support as parity

    command.upgrade(parity.config(scratch_postgres_url), "head")
    engine = create_engine(scratch_postgres_url)
    try:
        with sessionmaker(bind=engine, autoflush=False)() as db:
            seed(db)
            build = _running_build(db)
            store_trace(
                db, build, calls=None, diff_state=DIFF_COMPUTED, diff={"files": []}, logs=f"out{NUL}{LONE}"
            )
            db.commit()
            worker.run_one_build(db, build, _Finished(f"done{NUL}"))
        with sessionmaker(bind=engine)() as db:
            stored = db.scalars(select(Build)).one()
            trace = db.scalars(select(BuildTrace)).one()
            assert (stored.status, stored.failure_reason) == (BuildStatus.FAILED, BuildFailureReason.INFRA_ERROR)
            assert "its result could not be saved (DataError)" in stored.failure_detail
            assert (trace.log_tail, trace.diff) == (f"out{SAFE}{SAFE}", {"files": []})
    finally:
        engine.dispose()
