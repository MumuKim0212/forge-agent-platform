"""What became of the work a person asked for: their builds that ended, and their approval requests
that a person decided. (An operator's alerts over a webhook and email are `services/notifications.py`.)

A notice is read from the row that already records the event, so it can never disagree with the project
it is about, and nothing has to be delivered. Only how far the person has read is stored
(`User.notices_seen_at`)."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import Subquery, func, literal, select, union_all, update
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models.approval import ApprovalDecision, ApprovalRequest, ApprovalStatus
from app.models.build import Build
from app.models.change_request import ChangeRequest
from app.models.project import Project
from app.models.user import User
from app.schemas.notice import NoticeListOut, NoticeOut
from app.services.status import ProjectKind

router = APIRouter(prefix="/notices", tags=["notices"])

NOTICES_LISTED = 20


def _notices_for(user: User) -> Subquery:
    # shortcut: reads all of this user's requests every time; index both `requester_id` columns when
    # there are tens of thousands of requests.
    ended_builds = (
        select(
            literal("build").label("kind"),
            Build.id.label("id"),
            Build.status.label("status"),
            Build.project_id.label("project_id"),
            Build.ended_at.label("at"),
        )
        .join(ChangeRequest, ChangeRequest.build_id == Build.id)
        .where(ChangeRequest.requester_id == user.id, Build.ended_at.is_not(None))
    )
    # Not AUTO_APPROVED: that happens with the build's end, which has its own notice.
    decided_requests = (
        select(
            literal("approval"),
            ApprovalRequest.id,
            ApprovalRequest.status,
            ApprovalRequest.project_id,
            func.max(ApprovalDecision.created_at),  # the last decision is the one that settled it
        )
        .join(ApprovalDecision, ApprovalDecision.approval_request_id == ApprovalRequest.id)
        .where(
            ApprovalRequest.requester_id == user.id,
            ApprovalRequest.status.in_((ApprovalStatus.APPROVED, ApprovalStatus.REJECTED)),
        )
        .group_by(ApprovalRequest.id)
    )
    events = union_all(ended_builds, decided_requests).subquery()
    return (
        select(events, Project.name.label("project_name"))
        .join(Project, Project.id == events.c.project_id)
        .where(Project.kind == ProjectKind.NORMAL)
        .subquery()
    )


@router.get("", response_model=NoticeListOut)
def list_notices(db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> NoticeListOut:
    """The newest notices, and how many are unread in all."""
    notices = _notices_for(user)
    unread = notices.c.at > user.notices_seen_at
    rows = db.execute(
        select(notices, unread.label("unread")).order_by(notices.c.at.desc(), notices.c.id).limit(NOTICES_LISTED)
    )
    return NoticeListOut(
        items=[NoticeOut(**row) for row in rows.mappings()],
        unread=db.scalar(select(func.count()).select_from(notices).where(unread)),
    )


@router.post("/{notice_id}/seen", status_code=204)
def mark_notices_seen(
    notice_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> None:
    """This notice and every older one count as read. The caller names the newest one it showed, so one
    that arrived meanwhile stays unread; a second tab with an older list moves nothing back."""
    notices = _notices_for(user)
    at = db.scalar(select(notices.c.at).where(notices.c.id == notice_id))
    if at is None:
        raise HTTPException(status_code=404, detail="Notice not found")
    db.execute(
        update(User)
        .where(User.id == user.id, User.notices_seen_at < at)
        .values(notices_seen_at=at)
        .execution_options(synchronize_session=False)
    )
    db.commit()
