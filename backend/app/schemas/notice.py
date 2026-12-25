from pydantic import BaseModel

from app.schemas.types import UtcDateTime


class NoticeOut(BaseModel):
    # The build's id or the approval request's, by `kind`.
    id: str
    kind: str  # "build" | "approval"
    # How the build ended (`BuildStatus`), or how the request was decided (`ApprovalStatus`).
    status: str
    project_id: str
    project_name: str
    at: UtcDateTime
    unread: bool


class NoticeListOut(BaseModel):
    items: list[NoticeOut]
    # Every unread notice, not only the listed ones.
    unread: int
