import { describe, expect, it } from "vitest";

import { noticeDisplay } from "./noticeDisplay";

describe("noticeDisplay", () => {
  // Literals on purpose: the pairs are the backend's wire values, the sentences are pinned copy.
  it.each([
    ["build", "SUCCEEDED", "빌드에 성공했습니다", "success"],
    ["build", "FAILED", "빌드에 실패했습니다", "error"],
    ["approval", "APPROVED", "요청이 승인됐습니다", "success"],
    ["approval", "REJECTED", "요청이 반려됐습니다", "error"],
  ])("%s %s reads %s", (kind, status, text, icon) => {
    expect(noticeDisplay({ kind, status })).toEqual({ text, icon });
  });

  it("shows a pair it does not know as it came, as neither good nor bad news", () => {
    expect(noticeDisplay({ kind: "build", status: "CANCELLED" })).toEqual({ text: "build CANCELLED", icon: "info" });
    expect(noticeDisplay({ kind: "approval", status: "SUCCEEDED" }).icon).toBe("info");
  });
});
