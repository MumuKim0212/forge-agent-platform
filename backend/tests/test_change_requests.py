from datetime import datetime, timedelta, timezone

import pytest

from app.models.audit import AuditLog
from app.models.build import Build
from app.models.change_request import ChangeRequest
from app.models.project import Project
from app.models.user import User
from app.services.project_activity import _as_aware_utc
from app.services.roles import Role


def _create_project(client, seeded_ids):
    resp = client.post(
        "/api/projects",
        headers={"X-Forge-User-Id": seeded_ids["user_id"]},
        json={
            "name": "기존 프로젝트",
            "template_id": seeded_ids["template_id"],
            "team_id": seeded_ids["team_id"],
            "nl_request": "최초 요청",
        },
    )
    return resp.json()["id"]


def _mark_confirmed(db_session, project_id):
    """a modify request needs a confirmed ref; these tests are about what a modify request
    does, so the project has had a first deployment confirmed."""
    db_session.get(Project, project_id).confirmed_ref = "c0ffee0"
    db_session.commit()


def test_submit_change_request_adds_second_build_without_regressing_status(client, db_session, seeded_ids):
    project_id = _create_project(client, seeded_ids)
    _mark_confirmed(db_session, project_id)

    resp = client.post(
        f"/api/projects/{project_id}/change-requests",
        headers={"X-Forge-User-Id": seeded_ids["user_id"]},
        json={"nl_request": "목록에 검색창 추가해줘"},
    )
    assert resp.status_code == 201
    assert resp.json()["build_id"] is not None

    headers = {"X-Forge-User-Id": seeded_ids["user_id"]}
    change_requests = client.get(
        f"/api/projects/{project_id}/change-requests", headers=headers
    ).json()
    assert len(change_requests) == 2  # initial + follow-up

    project = client.get(f"/api/projects/{project_id}", headers=headers).json()
    # No executor is configured in this test, so neither build is QUEUED and the
    # status stays where creation put it (the forward transitions
    # themselves, and that a later build never regresses, are in test_project_status.py).
    assert project["status"] == "SUBMITTED"

    timeline = client.get(f"/api/projects/{project_id}/timeline", headers=headers).json()
    builds = [e for e in timeline if e["kind"] == "build"]
    assert len(builds) == 2
    assert all(b["data"]["status"] == "NOT_IMPLEMENTED" for b in builds)


def test_submit_change_request_updates_project_last_active_at(client, db_session, seeded_ids):
    """already counted before this task (the one pre-existing
    write site), but untested until now — it now goes through the shared
    `services.project_activity.touch_last_active` helper rather than its
    own inline `datetime.now(timezone.utc)` assignment."""
    project_id = _create_project(client, seeded_ids)
    _mark_confirmed(db_session, project_id)
    project = db_session.get(Project, project_id)
    stale = datetime.now(timezone.utc) - timedelta(days=90)
    project.last_active_at = stale
    db_session.commit()

    resp = client.post(
        f"/api/projects/{project_id}/change-requests",
        headers={"X-Forge-User-Id": seeded_ids["user_id"]},
        json={"nl_request": "설명 변경"},
    )
    assert resp.status_code == 201

    db_session.refresh(project)
    assert _as_aware_utc(project.last_active_at) > stale


def test_submit_change_request_on_missing_project_returns_404(client, seeded_ids):
    resp = client.post(
        "/api/projects/does-not-exist/change-requests",
        headers={"X-Forge-User-Id": seeded_ids["user_id"]},
        json={"nl_request": "x"},
    )
    assert resp.status_code == 404


def _row_counts(db_session):
    db_session.expire_all()
    return {
        "change_requests": db_session.query(ChangeRequest).count(),
        "builds": db_session.query(Build).count(),
        "audit": db_session.query(AuditLog).filter(AuditLog.action == "change_request.submitted").count(),
    }


@pytest.mark.parametrize(
    ("confirmed_ref", "expected_status", "new_rows"),
    [
        (None, 409, 0),
        ("", 409, 0),
        ("c0ffee0", 201, 1),
    ],
    ids=["never-confirmed", "empty-ref", "confirmed"],
)
def test_a_modify_request_needs_a_confirmed_ref(
    client, db_session, seeded_ids, confirmed_ref, expected_status, new_rows
):
    """refused with 409 and a coded detail BEFORE
    any change request or build exists; with a confirmed ref the same request still creates its
    modify build. Both directions are read off the row counts and the build's type, not only the
    status code."""
    project_id = _create_project(client, seeded_ids)
    project = db_session.get(Project, project_id)
    project.confirmed_ref = confirmed_ref
    db_session.commit()
    before = _row_counts(db_session)

    resp = client.post(
        f"/api/projects/{project_id}/change-requests",
        headers={"X-Forge-User-Id": seeded_ids["user_id"]},
        json={"nl_request": "목록에 검색창 추가해줘"},
    )

    assert resp.status_code == expected_status
    after = _row_counts(db_session)
    assert {k: after[k] - before[k] for k in before} == {
        "change_requests": new_rows,
        "builds": new_rows,
        "audit": new_rows,
    }
    if expected_status == 409:
        detail = resp.json()["detail"]
        assert detail.startswith("NO_CONFIRMED_REF: ")
        assert "confirm a first deployment" in detail and "create request" in detail
    else:
        modify_builds = db_session.query(Build).filter_by(project_id=project_id, type="modify").all()
        assert len(modify_builds) == 1
        assert resp.json()["build_id"] == modify_builds[0].id


@pytest.mark.parametrize(
    ("role", "is_owner", "allowed"),
    [
        (Role.REQUESTER, True, True),
        (Role.ADMIN, False, True),
        # Above `requester` on the ladder, but owning a project is not a rung of it.
        (Role.APPROVER, False, False),
        (Role.REQUESTER, False, False),
        # A role the ladder does not know grants nothing and takes nothing from the owner.
        ("wizard", True, True),
        ("wizard", False, False),
    ],
)
def test_only_the_owner_or_an_admin_may_send_a_change_request(
    client, db_session, seeded_ids, role, is_owner, allowed
):
    """ADR 0009 §Amendment 2026-12-25. Read off the rows as well as the status code: a refusal
    leaves no change request, no build and no audit entry, and an accepted one is recorded under
    the person who sent it (the self-approval ban and the cost per person both read that)."""
    sender = User(name="sender", email="sender@example.com", role=role)
    db_session.add(sender)
    db_session.flush()
    project = Project(
        name="running-service",
        owner_id=sender.id if is_owner else seeded_ids["user_id"],
        team_id=seeded_ids["team_id"],
        template_id=seeded_ids["template_id"],
        confirmed_ref="c0ffee0",
    )
    db_session.add(project)
    db_session.commit()
    url = f"/api/projects/{project.id}/change-requests"
    headers = {"X-Forge-User-Id": sender.id}
    before = _row_counts(db_session)

    resp = client.post(url, headers=headers, json={"nl_request": "목록에 검색창 추가해줘"})

    assert resp.status_code == (201 if allowed else 403)
    after = _row_counts(db_session)
    assert {k: after[k] - before[k] for k in before} == dict.fromkeys(before, 1 if allowed else 0)
    # Reading them stays open to every signed-in user.
    listed = client.get(url, headers=headers)
    assert listed.status_code == 200
    assert [entry["requester_id"] for entry in listed.json()] == ([sender.id] if allowed else [])


def test_someone_elses_request_is_refused_for_who_sent_it_not_for_the_projects_state(
    client, db_session, seeded_ids
):
    """No deployment was ever confirmed. The owner is told so; anyone else gets the 403, because
    "confirm a first deployment" is no advice for someone who may not confirm one."""
    project_id = _create_project(client, seeded_ids)
    approver = db_session.query(User).filter_by(role=Role.APPROVER).first()

    answers = {
        sender: client.post(
            f"/api/projects/{project_id}/change-requests",
            headers={"X-Forge-User-Id": sender},
            json={"nl_request": "x"},
        )
        for sender in (seeded_ids["user_id"], approver.id)
    }

    assert answers[seeded_ids["user_id"]].status_code == 409
    assert answers[approver.id].status_code == 403
    assert "NO_CONFIRMED_REF" not in answers[approver.id].json()["detail"]


def test_a_refused_modify_request_does_not_count_as_activity(client, db_session, seeded_ids):
    """The refusal changes nothing on the project (no activity touch, no status move)."""
    project_id = _create_project(client, seeded_ids)
    project = db_session.get(Project, project_id)
    stale = datetime.now(timezone.utc) - timedelta(days=90)
    project.last_active_at = stale
    db_session.commit()
    status_before = project.status

    resp = client.post(
        f"/api/projects/{project_id}/change-requests",
        headers={"X-Forge-User-Id": seeded_ids["user_id"]},
        json={"nl_request": "x"},
    )

    assert resp.status_code == 409
    db_session.refresh(project)
    assert _as_aware_utc(project.last_active_at) == stale
    assert project.status == status_before


def test_a_create_request_on_a_never_deployed_project_is_unaffected(client, db_session, seeded_ids):
    """The NO_CONFIRMED_REF refusal covers only the modify path: creating a project (a create-type build) with no
    confirmed ref anywhere still works."""
    resp = client.post(
        "/api/projects",
        headers={"X-Forge-User-Id": seeded_ids["user_id"]},
        json={
            "name": "새 프로젝트",
            "template_id": seeded_ids["template_id"],
            "team_id": seeded_ids["team_id"],
            "nl_request": "할 일 목록",
        },
    )

    assert resp.status_code == 201
    project_id = resp.json()["id"]
    assert resp.json()["confirmed_ref"] is None
    builds = db_session.query(Build).filter_by(project_id=project_id).all()
    assert [b.type for b in builds] == ["create"]
