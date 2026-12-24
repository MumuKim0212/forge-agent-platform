/**
 * A change request is sent by the project's owner or an admin, and needs a confirmed ref; the page
 * disables the change-request form until both hold, and words the backend's `403` and its
 * `409 NO_CONFIRMED_REF` as the same two reasons.
 */
import { describe, expect, it } from "vitest";

import { ApiError } from "../api/client";
import type { User } from "../types/api";
import {
  NOT_ALLOWED_MESSAGE,
  NO_CONFIRMED_REF_CODE,
  NO_CONFIRMED_REF_MESSAGE,
  canSubmitChangeRequest,
  changeRequestBlockedMessage,
  hasConfirmedDeployment,
  isNoConfirmedRefRefusal,
  noConfirmedRefMessage,
  notAllowedMessage,
} from "./changeRequest";
import { projectDetailFailureMessage } from "./ProjectDetailPage";

const REFUSED_DETAIL =
  "NO_CONFIRMED_REF: project p1 has no confirmed deployment yet, so there is nothing to modify; " +
  "confirm a first deployment (or submit a new create request) before sending a change request";

const READY = { owner_id: "u-owner", confirmed_ref: "9fceb02" };

function viewer(role: string, id = "u-other"): User {
  return { id, name: "테스터", email: "tester@example.com", role, team_id: null, created_at: "2026-12-25T00:00:00Z" };
}

const OWNER = viewer("requester", "u-owner");

describe("the contract strings (pinned as literals)", () => {
  it("the refusal code is the backend's NO_CONFIRMED_REF_CODE", () => {
    expect(NO_CONFIRMED_REF_CODE).toBe("NO_CONFIRMED_REF");
  });

  it("the reason is one Korean line that names the next step", () => {
    expect(NO_CONFIRMED_REF_MESSAGE).toBe(
      "첫 배포를 확정한 뒤에 변경 요청을 보낼 수 있습니다. 배포 전 서비스는 새 요청으로 다시 만들어 주세요.",
    );
    expect(NO_CONFIRMED_REF_MESSAGE).not.toContain("\n");
  });

  it("the other reason says who may send one and what everyone else can do", () => {
    expect(NOT_ALLOWED_MESSAGE).toBe(
      "변경 요청은 프로젝트 소유자 또는 admin 역할만 보낼 수 있습니다. 필요한 변경은 소유자에게 부탁하세요.",
    );
  });
});

describe("hasConfirmedDeployment / canSubmitChangeRequest -- offered only with a confirmed ref", () => {
  it("is offered when the project has a confirmed ref", () => {
    expect(hasConfirmedDeployment(READY)).toBe(true);
    expect(canSubmitChangeRequest(OWNER, READY)).toBe(true);
    expect(changeRequestBlockedMessage(OWNER, READY)).toBeNull();
  });

  it("is not offered when it has none: null, empty, or absent", () => {
    for (const ref of [{ confirmed_ref: null }, { confirmed_ref: "" }, {}]) {
      const project = { owner_id: "u-owner", ...ref };
      expect(hasConfirmedDeployment(project)).toBe(false);
      expect(canSubmitChangeRequest(OWNER, project)).toBe(false);
      expect(changeRequestBlockedMessage(OWNER, project)).toBe(NO_CONFIRMED_REF_MESSAGE);
    }
  });

  it("fails closed with no project or no user", () => {
    expect(canSubmitChangeRequest(OWNER, null)).toBe(false);
    expect(canSubmitChangeRequest(null, READY)).toBe(false);
  });
});

describe("only the owner or an admin is offered the form", () => {
  it.each<[string, User, string | null]>([
    ["the owner", OWNER, null],
    ["an admin who does not own it", viewer("admin"), null],
    ["an approver who does not own it", viewer("approver"), NOT_ALLOWED_MESSAGE],
    ["another requester", viewer("requester"), NOT_ALLOWED_MESSAGE],
    ["a role this build has never heard of", viewer("wizard"), NOT_ALLOWED_MESSAGE],
  ])("%s", (_who, user, blocked) => {
    expect(changeRequestBlockedMessage(user, READY)).toBe(blocked);
    expect(canSubmitChangeRequest(user, READY)).toBe(blocked === null);
  });

  it("before a first deployment, the advice to confirm one goes only to people who can", () => {
    const neverDeployed = { owner_id: "u-owner", confirmed_ref: null };

    expect(changeRequestBlockedMessage(viewer("approver"), neverDeployed)).toBe(NOT_ALLOWED_MESSAGE);
    expect(changeRequestBlockedMessage(viewer("admin"), neverDeployed)).toBe(NO_CONFIRMED_REF_MESSAGE);
  });

  it("a 403 is worded as the same reason, and nothing else is", () => {
    const detail = "Project owner or admin role required";

    expect(notAllowedMessage(new ApiError(403, detail, detail))).toBe(NOT_ALLOWED_MESSAGE);
    expect(notAllowedMessage(new ApiError(401, detail, detail))).toBeNull();
    expect(notAllowedMessage(new ApiError(409, REFUSED_DETAIL, REFUSED_DETAIL))).toBeNull();
    expect(notAllowedMessage(new ApiError(0, "network", undefined, "network"))).toBeNull();
    expect(notAllowedMessage(new Error(detail))).toBeNull();
  });
});

describe("the 409 refusal is the same reason, and only that refusal", () => {
  it("a 409 whose detail starts with the code is worded as the reason", () => {
    const err = new ApiError(409, REFUSED_DETAIL, REFUSED_DETAIL);

    expect(isNoConfirmedRefRefusal(err)).toBe(true);
    expect(noConfirmedRefMessage(err)).toBe(NO_CONFIRMED_REF_MESSAGE);
    expect(projectDetailFailureMessage(err, "변경 요청 제출에 실패했습니다.")).toBe(NO_CONFIRMED_REF_MESSAGE);
  });

  it("the English detail never reaches the screen", () => {
    const err = new ApiError(409, REFUSED_DETAIL, REFUSED_DETAIL);

    expect(projectDetailFailureMessage(err, "변경 요청 제출에 실패했습니다.")).not.toContain("nothing to modify");
  });

  it("another 409 keeps the caller's fallback", () => {
    const err = new ApiError(409, "another deployment is in flight", "another deployment is in flight");

    expect(isNoConfirmedRefRefusal(err)).toBe(false);
    expect(noConfirmedRefMessage(err)).toBeNull();
    expect(projectDetailFailureMessage(err, "변경 요청 제출에 실패했습니다.")).toBe("변경 요청 제출에 실패했습니다.");
  });

  it("the code under another status, a transport failure, or a plain Error is not this refusal", () => {
    expect(isNoConfirmedRefRefusal(new ApiError(400, REFUSED_DETAIL, REFUSED_DETAIL))).toBe(false);
    expect(isNoConfirmedRefRefusal(new ApiError(0, "network", undefined, "network"))).toBe(false);
    expect(isNoConfirmedRefRefusal(new Error(REFUSED_DETAIL))).toBe(false);
    expect(noConfirmedRefMessage("NO_CONFIRMED_REF: x")).toBeNull();
  });
});
