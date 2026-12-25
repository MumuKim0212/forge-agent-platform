import { describe, expect, it } from "vitest";

import { newestBuildProgress } from "./pipelineStages";
import type { TimelineEntry } from "../types/api";

let minute = 0;
/** Entries in the order the API sends them: oldest first. */
function entry(kind: TimelineEntry["kind"], data: Record<string, unknown>): TimelineEntry {
  minute += 1;
  return { kind, ts: new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString(), data };
}

const request = (build_id: string) => entry("change_request", { build_id });
const build = (id: string, status: string, more: Record<string, unknown> = {}) =>
  entry("build", { id, status, ...more });
const verdict = (build_id: string, risk_tier: string) => entry("policy_verdict", { build_id, risk_tier });
const approval = (build_id: string, status: string) => entry("approval_request", { build_id, status });
const deployment = (build_id: string, status: string) => entry("deployment", { build_id, status });

/** `빌드:done:성공`, one per stage. */
function read(entries: TimelineEntry[]): string[] | null {
  return newestBuildProgress(entries)?.map((s) => `${s.label}:${s.state}:${s.text}`) ?? null;
}

describe("newestBuildProgress", () => {
  it("is null for a project without a build", () => {
    expect(read([])).toBeNull();
    expect(read([request("b1")])).toBeNull();
  });

  it("reads each stage from the newest build's own records, not an older build's", () => {
    const progress = read([
      request("old"),
      build("old", "SUCCEEDED", { preview_url: "/p/old", deploy_eligible: true }),
      verdict("old", "low"),
      approval("old", "AUTO_APPROVED"),
      deployment("old", "ACTIVE"),
      request("new"),
      build("new", "SUCCEEDED", { preview_url: "/p/new", deploy_eligible: false }),
      verdict("new", "high"),
      approval("new", "PENDING"),
    ]);

    expect(progress).toEqual([
      "요청:done:접수됨",
      "빌드:done:성공",
      "프리뷰:done:링크 발급됨",
      "정책 검사:done:위험도 높음",
      "승인:waiting:승인 대기",
      "배포:idle:아직",
    ]);
  });

  it("waits on the owner once the build is approved, then follows the newest deployment", () => {
    const approved = [
      request("b"),
      build("b", "SUCCEEDED", { deploy_eligible: true }),
      verdict("b", "low"),
      approval("b", "AUTO_APPROVED"),
    ];
    expect(read(approved)?.[5]).toBe("배포:waiting:확정 대기");

    const failed = [...approved, deployment("b", "FAILED")];
    expect(read(failed)?.[5]).toBe("배포:failed:실패");
    expect(read([...failed, deployment("b", "DEPLOYING")])?.[5]).toBe("배포:live:배포중");
  });

  it("says a stage it went past without a record has none, instead of calling it done", () => {
    expect(read([build("b", "SUCCEEDED"), deployment("b", "ACTIVE")])).toEqual([
      "요청:idle:기록 없음",
      "빌드:done:성공",
      "프리뷰:done:열린 링크 없음",
      "정책 검사:idle:기록 없음",
      "승인:idle:기록 없음",
      "배포:done:운영중",
    ]);
  });

  it("does not promise the stages after a failure", () => {
    expect(read([request("b"), build("b", "FAILED")])?.slice(1)).toEqual([
      "빌드:failed:실패",
      "프리뷰:idle:진행 안 됨",
      "정책 검사:idle:진행 안 됨",
      "승인:idle:진행 안 됨",
      "배포:idle:진행 안 됨",
    ]);
    const rejected = [request("b"), build("b", "SUCCEEDED"), verdict("b", "high"), approval("b", "REJECTED")];
    expect(read(rejected)?.[5]).toBe("배포:idle:진행 안 됨");
  });

  it("does not call a preview missing once its link was taken back", () => {
    const built = [request("b"), build("b", "SUCCEEDED", { preview_url: null, preview_start_failure: null })];
    expect(read(built)?.[2]).toBe("프리뷰:idle:아직");
    expect(read([...built, verdict("b", "low")])?.[2]).toBe("프리뷰:done:열린 링크 없음");
  });

  it("marks a build that waits, one that runs and a preview that did not start", () => {
    expect(read([request("b"), build("b", "QUEUED")])?.[1]).toBe("빌드:waiting:대기열");
    expect(read([request("b"), build("b", "RUNNING")])?.[1]).toBe("빌드:live:실행중");
    expect(read([build("b", "SUCCEEDED", { preview_start_failure: "NO_IMAGE" })])?.[2]).toBe(
      "프리뷰:failed:시작 실패",
    );
  });

  it("carries the time of the record it read", () => {
    const entries = [request("b"), build("b", "RUNNING")];
    expect(newestBuildProgress(entries)?.map((s) => s.at)).toEqual([
      entries[0].ts,
      entries[1].ts,
      null,
      null,
      null,
      null,
    ]);
  });
});
