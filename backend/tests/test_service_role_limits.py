"""ADR 0023 §Amendment 14: one service or preview can hold a bounded number of connections to the
shared Postgres, so it cannot take the server away from the others.

The first half needs nothing: it records the SQL that is sent. The second half runs it against a real
Postgres (`real_service_postgres_admin_dsn`, conftest.py) and skips without Docker.
"""

from __future__ import annotations

import logging
import re
import uuid
from contextlib import contextmanager

import pytest
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import worker
from app.config import settings
from app.models.base import Base
from app.models.project import Project
from app.services import preview_data, service_data
from tests.fake_admin_dsn import FAKE_ADMIN_DSN
from tests.instance_scope import TEST_INSTANCE_ID

LIMIT = re.compile(r"CONNECTION LIMIT (-?\d+)")


# -- the statements that are sent -------------------------------------------


class _Result:
    def __init__(self, row):
        self._row = row

    def first(self):
        return self._row


class _RecordingPostgres:
    """Stands in for `create_engine`: records every statement, and answers the two existence checks
    from `databases` and `roles`."""

    def __init__(self, *, databases=(), roles=()):
        self.databases, self.roles = set(databases), set(roles)
        self.sent: list[str] = []

    def __call__(self, url, **_kwargs):
        return self

    def execution_options(self, **_kwargs):
        return self

    @contextmanager
    def connect(self):
        yield self

    def dispose(self):
        pass

    def execute(self, statement, params=None):
        sql = str(statement)
        self.sent.append(sql)
        names = self.databases if "pg_database" in sql else self.roles
        return _Result((1,) if params and params.get("name") in names else None)

    def role_statement(self) -> str:
        [statement] = [sql for sql in self.sent if re.match(r"(CREATE|ALTER) ROLE", sql)]
        return statement


@pytest.fixture()
def recorded(monkeypatch):
    def install(**state) -> _RecordingPostgres:
        postgres = _RecordingPostgres(**state)
        monkeypatch.setattr(service_data, "create_engine", postgres)
        monkeypatch.setattr(preview_data, "create_engine", postgres)
        monkeypatch.setattr(settings, "service_postgres_admin_dsn", FAKE_ADMIN_DSN)
        return postgres

    return install


def _limit_in(statement: str) -> int:
    match = LIMIT.search(statement)
    assert match, f"no connection limit in {re.sub(r'PASSWORD .[^ ]+', 'PASSWORD ***', statement)}"
    return int(match.group(1))


def test_a_new_service_role_is_created_with_the_limit(recorded):
    postgres = recorded()
    service_data.provision_project_postgres("p1")
    assert postgres.role_statement().startswith("CREATE ROLE")
    assert _limit_in(postgres.role_statement()) == settings.service_data_connection_limit == 40


def test_a_service_role_left_by_a_failed_attempt_gets_the_limit_too(recorded):
    postgres = recorded(roles={"svc_p1"})
    service_data.provision_project_postgres("p1")
    assert postgres.role_statement().startswith("ALTER ROLE")
    assert _limit_in(postgres.role_statement()) == 40


def test_a_second_credential_gets_the_limit(recorded):
    postgres = recorded(databases={"svc_p1"})
    service_data.issue_role("p1", role_name="svc_p1_next")
    assert _limit_in(postgres.role_statement()) == 40


def test_a_preview_role_gets_the_limit(recorded):
    postgres = recorded()
    preview_data._provision_preview_postgres("b1")
    assert _limit_in(postgres.role_statement()) == 40


def test_zero_means_no_limit_and_never_no_connections(recorded, monkeypatch):
    """Postgres reads `CONNECTION LIMIT 0` as "may not connect at all"."""
    monkeypatch.setattr(settings, "service_data_connection_limit", 0)
    postgres = recorded()
    service_data.provision_project_postgres("p1")
    assert _limit_in(postgres.role_statement()) == -1


def test_the_default_leaves_room_for_a_deployment_of_the_template():
    """During a deployment the old and the new container use one role: two engines at the size
    SQLAlchemy gives the template's (`create_engine(DATABASE_URL, pool_pre_ping=True)`), and the
    migration that runs before the new one starts."""
    engine = create_engine("postgresql+psycopg://u:p@localhost/d", pool_pre_ping=True)
    per_process = engine.pool.size() + engine.pool._max_overflow
    assert per_process == 15
    assert settings.service_data_connection_limit > 2 * per_process + 1


# -- the worker's start ------------------------------------------------------


@pytest.fixture()
def platform_db(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    monkeypatch.setattr(worker, "SessionLocal", factory)
    with factory() as db:
        db.add_all(
            Project(id=pid, name=pid, owner_id="u", team_id="t", template_id="x") for pid in ("p1", "p2")
        )
        db.commit()
    yield factory
    engine.dispose()


def test_the_worker_asks_for_the_roles_of_its_own_projects(platform_db, monkeypatch, caplog):
    monkeypatch.setattr(settings, "service_postgres_admin_dsn", FAKE_ADMIN_DSN)
    asked = []
    monkeypatch.setattr(
        service_data, "apply_connection_limits", lambda ids: asked.append(sorted(ids)) or ["svc_p2"]
    )
    with caplog.at_level(logging.INFO, logger="app.worker"):
        worker._apply_connection_limits_at_start()
    assert asked == [["p1", "p2"]]
    assert "1 service role(s) now hold at most 40 connections: svc_p2" in caplog.text


def test_an_unreachable_postgres_does_not_stop_the_worker(platform_db, monkeypatch, caplog):
    monkeypatch.setattr(settings, "service_postgres_admin_dsn", FAKE_ADMIN_DSN)

    def _unreachable(ids):
        raise OperationalError("connect", {}, Exception("connection refused"))

    monkeypatch.setattr(service_data, "apply_connection_limits", _unreachable)
    worker._apply_connection_limits_at_start()
    assert "could not apply SERVICE_DATA_CONNECTION_LIMIT" in caplog.text


def test_without_a_service_postgres_the_worker_asks_nothing(platform_db, monkeypatch):
    monkeypatch.setattr(settings, "service_postgres_admin_dsn", None)
    monkeypatch.setattr(
        service_data, "apply_connection_limits", lambda ids: pytest.fail("nothing to ask")
    )
    worker._apply_connection_limits_at_start()


# -- a real Postgres ---------------------------------------------------------


def _reachable(database_url: str) -> str:
    """The issued URL names the instance's container; from this host it answers on the admin DSN's
    loopback port."""
    admin = make_url(settings.service_postgres_admin_dsn)
    issued = make_url(database_url).set(drivername="postgresql", host=admin.host, port=admin.port)
    return issued.render_as_string(hide_password=False)


def _admin():
    import psycopg

    return psycopg.connect(settings.service_postgres_admin_dsn, autocommit=True)


@contextmanager
def _holding(database_url: str, count: int):
    import psycopg

    held = []
    try:
        for _ in range(count):
            held.append(psycopg.connect(_reachable(database_url)))
        yield held
    finally:
        for conn in held:
            conn.close()


@pytest.mark.integration
@pytest.mark.parametrize("provision", ["service", "second credential", "preview"])
def test_one_role_cannot_take_the_server_from_the_others(
    real_service_postgres_admin_dsn, monkeypatch, provision
):
    import psycopg

    monkeypatch.setattr(settings, "service_data_connection_limit", 3)
    greedy, neighbour = str(uuid.uuid4()), str(uuid.uuid4())
    if provision == "preview":
        monkeypatch.setattr(preview_data, "instance_id", lambda: TEST_INSTANCE_ID)
        greedy_url = preview_data._provision_preview_postgres(greedy)
    else:
        greedy_url = service_data.provision_project_postgres(greedy)
        if provision == "second credential":
            greedy_url = service_data.issue_role(greedy, role_name=f"svc_second_{greedy[:8]}")
    neighbour_url = service_data.provision_project_postgres(neighbour)

    with _holding(greedy_url, 3):
        with pytest.raises(psycopg.OperationalError, match="too many connections for role"):
            psycopg.connect(_reachable(greedy_url))
        psycopg.connect(_reachable(neighbour_url)).close()
        _admin().close()


@pytest.mark.integration
def test_a_role_cannot_lift_its_own_limit(real_service_postgres_admin_dsn, monkeypatch):
    import psycopg

    monkeypatch.setattr(settings, "service_data_connection_limit", 3)
    url = service_data.provision_project_postgres(str(uuid.uuid4()))
    with psycopg.connect(_reachable(url), autocommit=True) as conn:
        role = conn.execute("SELECT current_user").fetchone()[0]
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(f'ALTER ROLE "{role}" CONNECTION LIMIT 1000')
        # Why the limit is not on the database: its owner may change that one.
        conn.execute(f'ALTER DATABASE "{role}" CONNECTION LIMIT 1000')
        assert conn.execute(
            "SELECT rolconnlimit FROM pg_roles WHERE rolname = current_user"
        ).fetchone() == (3,)


@pytest.mark.integration
def test_existing_roles_get_the_limit_and_nothing_else_changes(
    real_service_postgres_admin_dsn, monkeypatch, caplog
):
    """A role from before the limit, one that already has it, a project with no role at all, and a
    role of the same shape that no project of this installation owns."""
    import psycopg

    monkeypatch.setattr(settings, "service_data_connection_limit", 0)
    old, stranger = str(uuid.uuid4()), str(uuid.uuid4())
    old_url = service_data.provision_project_postgres(old)
    service_data.provision_project_postgres(stranger)
    monkeypatch.setattr(settings, "service_data_connection_limit", 3)
    current, unprovisioned = str(uuid.uuid4()), str(uuid.uuid4())
    service_data.provision_project_postgres(current)

    role = service_data._project_identifier
    assert service_data.apply_connection_limits([old, current, unprovisioned]) == [role(old)]
    assert service_data.apply_connection_limits([old, current, unprovisioned]) == []

    with _admin() as admin:
        limits = dict(
            admin.execute(
                "SELECT rolname, rolconnlimit FROM pg_roles WHERE rolname = ANY(%s)",
                ([role(p) for p in (old, stranger, current, unprovisioned)],),
            ).fetchall()
        )
    assert limits == {role(old): 3, role(stranger): -1, role(current): 3}
    # the password is the one that was issued: the running service still gets in
    psycopg.connect(_reachable(old_url)).close()


@pytest.mark.integration
def test_a_role_the_admin_may_not_change_does_not_hold_up_the_rest(
    real_service_postgres_admin_dsn, monkeypatch, caplog
):
    monkeypatch.setattr(settings, "service_data_connection_limit", 0)
    import docker

    first, second = sorted((str(uuid.uuid4()), str(uuid.uuid4())))
    role = service_data._project_identifier
    service_data.provision_project_postgres(second)
    # as the image's own superuser, so that the platform's admin has no say over it
    container = docker.from_env().containers.get(settings.service_postgres_container_name)
    created = container.exec_run(["psql", "-U", "postgres", "-c", f'CREATE ROLE "{role(first)}" LOGIN'])
    assert created.exit_code == 0, created.output
    monkeypatch.setattr(settings, "service_data_connection_limit", 3)
    assert service_data.apply_connection_limits([first, second]) == [role(second)]
    assert f"role {role(first)} keeps its connection limit" in caplog.text
