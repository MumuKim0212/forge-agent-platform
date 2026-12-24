"""While an agent runs, the build holds no write transaction.

A build's session commits once, when the build is over (`worker.run_one_build`). Whatever it writes
before that opens a transaction that stays open until then: on SQLite it locks the whole database, on
Postgres the build's row. The smoke check's result used to be written after every attempt, so a repair
attempt -- minutes of agent time -- ran with the database locked: the API's writes failed with
"database is locked", and the worker could not renew its own lease and lost it.

The other repair tests share one in-memory connection, where nothing can wait for anything. Here the
database is a file in WAL mode, as in development (`app/db.py`), and a second connection stands for the
API and for the lease's heartbeat.
"""

from __future__ import annotations

import sqlite3

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app.models.base import Base
from app.seed import seed
from tests.test_sandbox_build_executor_repair import A0, A1, A2, BROKEN, FIXED, RepairHarness, Run


@pytest.fixture()
def db_file(tmp_path):
    return tmp_path / "forge.db"


@pytest.fixture()
def db_session(db_file):
    """Takes the place of conftest's: `make_build_with_request` and `seeded_ids` build on it."""
    engine = create_engine(f"sqlite:///{db_file.as_posix()}", connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _pragmas(connection, _record):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA journal_mode=WAL")

    Base.metadata.create_all(engine)
    session = sessionmaker(autoflush=False, bind=engine)()
    seed(session)
    session.commit()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


@pytest.fixture()
def someone_else_writes(db_file):
    """A write from outside the build. Records what came of it, and waits a moment only: the lock it
    must not meet lasts as long as the agent does."""
    outcomes: list[str] = []

    def write() -> None:
        connection = sqlite3.connect(db_file, timeout=0.2)
        try:
            with connection:
                connection.execute("UPDATE users SET name = name")
            outcomes.append("written")
        except sqlite3.OperationalError as exc:
            outcomes.append(str(exc))
        finally:
            connection.close()

    write.outcomes = outcomes
    return write


def test_the_database_can_be_written_while_every_attempt_runs(
    monkeypatch, db_session, make_build_with_request, someone_else_writes
):
    h = RepairHarness(
        monkeypatch,
        [Run(files=files, during=someone_else_writes) for files in (dict(A0), dict(A1), dict(A2))],
        smoke=[BROKEN, BROKEN, FIXED],
        repairs=2,
    )
    build = make_build_with_request()
    db_session.commit()

    result = h.run(build)

    assert result.ok is True, result.summary
    assert build.repair_attempts == 2
    assert someone_else_writes.outcomes == ["written", "written", "written"]


def test_a_discarded_attempt_leaves_the_database_free_for_the_next_one(
    monkeypatch, db_session, make_build_with_request, someone_else_writes
):
    """The way back to the previous attempt starts its preview again and restores its facts; none of
    that may write either."""
    h = RepairHarness(
        monkeypatch,
        [
            Run(files=dict(A0), during=someone_else_writes),
            Run(ok=False, no_output=True, during=someone_else_writes),
            Run(files=dict(A2), during=someone_else_writes),
        ],
        smoke=[BROKEN, FIXED],
        repairs=2,
    )
    build = make_build_with_request()
    db_session.commit()

    result = h.run(build)

    assert result.ok is True, result.summary
    assert someone_else_writes.outcomes == ["written", "written", "written"]


def test_what_the_run_measured_is_stored_when_the_build_is_committed(
    monkeypatch, db_session, db_file, make_build_with_request
):
    """Written late, not lost: a reader outside the build sees the shipped attempt's facts."""
    h = RepairHarness(
        monkeypatch, [Run(files=dict(A0)), Run(files=dict(A1))], smoke=[BROKEN, FIXED], repairs=1
    )
    build = make_build_with_request()
    db_session.commit()
    assert h.run(build).ok is True
    db_session.commit()

    connection = sqlite3.connect(db_file)
    try:
        smoke, attempts, image = connection.execute(
            "SELECT smoke_checks, repair_attempts, image_ref FROM builds WHERE id = ?", (build.id,)
        ).fetchone()
    finally:
        connection.close()
    assert '"/boom"' in smoke and "server_error" not in smoke
    assert attempts == 1 and image == h.tag(build, "-r1")
