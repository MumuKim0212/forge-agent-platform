/**
 * The project page's change-request form, as named decisions (ADR 0021).
 *
 * The backend refuses a change request for two reasons, and creates nothing either way:
 *
 * - WHO sent it: only the project's owner or an admin may (ADR 0009 §Amendment 2026-12-25), the
 *   people who may also deploy it. Anyone else gets a `403`.
 * - WHEN: a change request is a MODIFY request, and a modify build starts from the project's
 *   confirmed ref. Until a first deployment is confirmed there is none, so the answer is a `409`
 *   whose `detail` starts `NO_CONFIRMED_REF: `.
 *
 * The page does not offer a path the backend refuses: the form is disabled with the reason below,
 * and a refusal that gets through anyway (a stale page) is worded as that same reason.
 *
 * Whether a deployment was ever confirmed is the project read's own `confirmed_ref` (null until the
 * first confirm merges a build). Presentation only: the backend is the enforcement point.
 */
import { ApiError } from "../api/client";
import { refusalCode } from "../api/refusal";
import { canOperateDeployment } from "../auth/roles";
import type { User } from "../types/api";

/**
 * The backend's `NO_CONFIRMED_REF_CODE` (`routers/projects.py`): the prefix of the refusal's
 * `detail`. A contract string crossing a boundary, so a literal here, pinned as a literal in the
 * test: a one-sided rename is invisible to `tsc` and would degrade to the generic failure text.
 */
export const NO_CONFIRMED_REF_CODE = "NO_CONFIRMED_REF";

/** One line, shown beside the disabled form and as the answer to the refusal. */
export const NO_CONFIRMED_REF_MESSAGE =
  "첫 배포를 확정한 뒤에 변경 요청을 보낼 수 있습니다. 배포 전 서비스는 새 요청으로 다시 만들어 주세요.";

/** One line for a reader who is neither the owner nor an admin, and the answer to the `403`. */
export const NOT_ALLOWED_MESSAGE =
  "변경 요청은 프로젝트 소유자 또는 admin 역할만 보낼 수 있습니다. 필요한 변경은 소유자에게 부탁하세요.";

/** Whether a deployment was ever confirmed for this project: `confirmed_ref` is a non-empty string.
 * Fails closed on a missing project or a response without the field. */
export function hasConfirmedDeployment(project: { confirmed_ref?: string | null } | null): boolean {
  const ref = project?.confirmed_ref;
  return typeof ref === "string" && ref !== "";
}

type ChangeRequestProject = { owner_id: string; confirmed_ref?: string | null };

/**
 * Why the form is disabled, or `null` when it is offered. WHO is the existing owner-or-admin helper
 * (`canOperateDeployment`), composed rather than restated, and it is asked first, as the backend
 * does: "confirm a first deployment" is no advice for someone who may not confirm one. Fails closed
 * on a missing user or project.
 */
export function changeRequestBlockedMessage(user: User | null, project: ChangeRequestProject | null): string | null {
  if (!canOperateDeployment(user, project)) return NOT_ALLOWED_MESSAGE;
  return hasConfirmedDeployment(project) ? null : NO_CONFIRMED_REF_MESSAGE;
}

/** Whether the page offers the change-request form to this reader. */
export function canSubmitChangeRequest(user: User | null, project: ChangeRequestProject | null): boolean {
  return changeRequestBlockedMessage(user, project) === null;
}

/** The backend refused a change request because the project has no confirmed ref: a `409` carrying
 * the code. Any other 409, or the code under another status, is not this refusal. */
export function isNoConfirmedRefRefusal(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && refusalCode(err) === NO_CONFIRMED_REF_CODE;
}

/** The Korean reason for that refusal, or `null` for any other failure. */
export function noConfirmedRefMessage(err: unknown): string | null {
  return isNoConfirmedRefRefusal(err) ? NO_CONFIRMED_REF_MESSAGE : null;
}

/** The Korean reason for a change request refused with a `403` (the reader's role changed since the
 * page loaded), or `null` for any other failure. For the answer to a submit only: a `403` on
 * another call is about something else. */
export function notAllowedMessage(err: unknown): string | null {
  return err instanceof ApiError && err.kind === "http" && err.status === 403 ? NOT_ALLOWED_MESSAGE : null;
}
