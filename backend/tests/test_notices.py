"""A requester's notices: which events reach whom, and what counts as read."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from alembic import command
from sqlalchemy import create_engine, text

from app.models.approval import ApprovalDecision, ApprovalRequest, ApprovalStatus
from app.models.build import Build
from app.models.change_request import ChangeRequest
from app.models.project import Project
from app.models.user import User
from app.routers.notices import NOTICES_LISTED
from app.services.status import BuildStatus, ProjectKind
from tests import migration_parity_support as parity

START = datetime(2026, 3, 1, 9, 0, tzinfo=timezone.utc)


def _at(minute: int) -> datetime:
    return START + timedelta(minutes=minute)


class World:
    """One requester who has read nothing since `START`, and what happens to their requests."""

    def __init__(self, client, db, seeded_ids):
        self.client, self.db, self.seeded_ids = client, db, seeded_ids
        self.requester = self.user("requester")
        self.approver = self.user("approver")

    def user(self, name: str) -> User:
        user = User(name=name, email=f"{name}@example.test", notices_seen_at=START)
        self.db.add(user)
        self.db.commit()
        return user

    def build(self, name: str, *, ended: int | None, status=BuildStatus.SUCCEEDED, by=None, kind=ProjectKind.NORMAL) -> Build:
        project = Project(
            name=name,
            owner_id=self.approver.id,
            team_id=self.seeded_ids["team_id"],
            template_id=self.seeded_ids["template_id"],
            kind=kind,
        )
        self.db.add(project)
        self.db.flush()
        build = Build(project_id=project.id, type="create", status=status, ended_at=None if ended is None else _at(ended))
        self.db.add(build)
        self.db.flush()
        self.db.add(
            ChangeRequest(
                project_id=project.id, requester_id=(by or self.requester).id, nl_request="x", build_id=build.id
            )
        )
        self.db.commit()
        return build

    def approval(self, build: Build, status: str, *decided: int) -> ApprovalRequest:
        request = ApprovalRequest(
            build_id=build.id, project_id=build.project_id, requester_id=self.requester.id, status=status
        )
        self.db.add(request)
        self.db.flush()
        for minute in decided:
            who = self.user(f"approver-{build.id}-{minute}")
            decision = "reject" if status == ApprovalStatus.REJECTED else "approve"
            self.db.add(
                ApprovalDecision(approval_request_id=request.id, actor_id=who.id, decision=decision, created_at=_at(minute))
            )
        self.db.commit()
        return request

    def notices(self, user: User | None = None) -> dict:
        response = self.client.get("/api/notices", headers={"X-Forge-User-Id": (user or self.requester).id})
        assert response.status_code == 200, response.text
        return response.json()

    def seen(self, notice_id: str, user: User | None = None) -> int:
        headers = {"X-Forge-User-Id": (user or self.requester).id}
        return self.client.post(f"/api/notices/{notice_id}/seen", headers=headers).status_code


@pytest.fixture()
def world(client, db_session, seeded_ids) -> World:
    return World(client, db_session, seeded_ids)


def test_a_requester_is_told_how_their_builds_ended_and_what_a_person_decided(world):
    passed = world.build("passed", ended=1)
    failed = world.build("failed", ended=2, status=BuildStatus.FAILED)
    approved = world.approval(passed, ApprovalStatus.APPROVED, 5, 7)  # two approvals: the second settled it
    rejected = world.approval(failed, ApprovalStatus.REJECTED, 6)

    answer = world.notices()

    assert [(n["kind"], n["status"], n["project_name"], n["at"]) for n in answer["items"]] == [
        ("approval", "APPROVED", "passed", "2026-03-01T09:07:00Z"),
        ("approval", "REJECTED", "failed", "2026-03-01T09:06:00Z"),
        ("build", "FAILED", "failed", "2026-03-01T09:02:00Z"),
        ("build", "SUCCEEDED", "passed", "2026-03-01T09:01:00Z"),
    ]
    assert [n["id"] for n in answer["items"]] == [approved.id, rejected.id, failed.id, passed.id]
    assert answer["items"][0]["project_id"] == passed.project_id
    assert answer["unread"] == 4


def test_no_notice_for_what_has_not_happened_or_is_not_the_requesters(world):
    world.build("running", ended=None, status=BuildStatus.RUNNING)
    world.build("an eval case", ended=1, kind=ProjectKind.EVAL)
    theirs = world.build("someone else's", ended=1, by=world.approver)
    for status in (ApprovalStatus.PENDING, ApprovalStatus.AUTO_APPROVED, ApprovalStatus.SUPERSEDED):
        build = world.build(status, ended=None, status=BuildStatus.QUEUED)
        # A pending request may already hold one of the two approvals it needs.
        world.approval(build, status, 2)

    assert world.notices() == {"items": [], "unread": 0}
    # The project's owner who asked for the work is its requester; owning it alone is no notice.
    assert [n["id"] for n in world.notices(world.approver)["items"]] == [theirs.id]


def test_reading_marks_what_was_shown_and_nothing_that_came_later(world):
    first = world.build("first", ended=1)
    shown = world.build("shown", ended=2)
    later = world.build("later", ended=3)

    assert world.seen(shown.id) == 204
    after = world.notices()
    assert {n["id"]: n["unread"] for n in after["items"]} == {later.id: True, shown.id: False, first.id: False}
    assert after["unread"] == 1

    assert world.seen(later.id) == 204
    assert world.seen(first.id) == 204  # a second tab with an older list
    assert world.notices()["unread"] == 0


def test_a_notice_of_someone_else_marks_nothing(world):
    mine = world.build("mine", ended=1)
    theirs = world.build("theirs", ended=2, by=world.approver)

    assert world.seen(theirs.id) == 404
    assert world.seen("no-such-notice") == 404
    assert world.notices()["unread"] == 1
    assert world.client.post(f"/api/notices/{mine.id}/seen").status_code == 401


def test_the_list_is_bounded_and_the_count_is_not(world):
    for minute in range(1, NOTICES_LISTED + 4):
        world.build(f"p{minute}", ended=minute)

    answer = world.notices()

    assert len(answer["items"]) == NOTICES_LISTED
    assert answer["items"][0]["project_name"] == f"p{NOTICES_LISTED + 3}"
    assert answer["unread"] == NOTICES_LISTED + 3


def test_the_upgrade_leaves_nobody_with_their_whole_history_unread(tmp_path):
    url = parity.sqlite_url(tmp_path / "notices.db")
    cfg = parity.config(url)
    command.upgrade(cfg, "c5d2f7a90e36")
    engine = create_engine(url)
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO users (id, name, email, role, status, session_version, created_at) VALUES "
                    "('u-old', 'old', 'old@example.test', 'requester', 'ACTIVE', 0, '2025-01-01 00:00:00.000000')"
                )
            )
        before = datetime.now(timezone.utc)
        command.upgrade(cfg, "a6d1e8c3f724")
        with engine.connect() as conn:
            seen = conn.execute(text("SELECT notices_seen_at FROM users WHERE id = 'u-old'")).scalar_one()
        assert before <= datetime.fromisoformat(seen).replace(tzinfo=timezone.utc) <= datetime.now(timezone.utc)
    finally:
        engine.dispose()
