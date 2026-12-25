/**
 * The way a request goes, from its words to a running service, and where one project stands on it.
 *
 * The stage names are the ones the screens already use. An id is also the name of the stage's icon.
 */
import { approvalStatusLabel, riskTierLabel } from "./approvalDisplay";
import { asPreviewStartFailure } from "./previewStartFailure";
import { statusLabel } from "./StatusBadge";
import type { TimelineEntry } from "../types/api";

export const PIPELINE_STAGES = [
  { id: "request", label: "요청", does: "필요한 서비스를 평소 말로 적습니다." },
  { id: "build", label: "빌드", does: "AI 에이전트가 격리된 샌드박스에서 코드를 만듭니다." },
  { id: "preview", label: "프리뷰", does: "만들어진 서비스를 만료되는 링크로 먼저 열어 봅니다." },
  { id: "policy", label: "정책 검사", does: "비밀 정보, 취약점, 외부 통신 등 6가지를 검사해 위험도를 매깁니다." },
  { id: "approval", label: "승인", does: "위험도가 낮으면 자동으로 승인되고, 나머지는 승인자가 확인합니다." },
  { id: "deployment", label: "배포", does: "소유자가 확정하면, 헬스 체크를 통과한 뒤에 트래픽이 전환됩니다." },
] as const;

export type StageState = "done" | "live" | "waiting" | "failed" | "idle";

export interface StageProgress {
  id: (typeof PIPELINE_STAGES)[number]["id"];
  label: string;
  state: StageState;
  /** What the record says, in words. */
  text: string;
  /** When the record was made; null when the stage has none, or its record carries no time. */
  at: string | null;
}

type StageRecord = Pick<StageProgress, "state" | "text" | "at">;

const BUILD_STATES: Record<string, StageState> = {
  QUEUED: "waiting",
  RUNNING: "live",
  SUCCEEDED: "done",
  FAILED: "failed",
};

const APPROVAL_STATES: Record<string, StageState> = {
  PENDING: "waiting",
  AUTO_APPROVED: "done",
  APPROVED: "done",
  REJECTED: "failed",
};

// A replaced or stopped deployment did go through every stage; its word says what became of it.
const DEPLOYMENT_STATES: Record<string, StageState> = {
  DEPLOYING: "live",
  ACTIVE: "done",
  SUPERSEDED: "done",
  STOPPED: "done",
  FAILED: "failed",
};

function recordOf(
  entry: TimelineEntry | undefined,
  states: Record<string, StageState>,
  label: (status: string) => string,
): StageRecord | null {
  if (entry === undefined) return null;
  const status = String(entry.data.status);
  return { state: states[status] ?? "idle", text: label(status), at: entry.ts };
}

function previewRecord(build: TimelineEntry, wentOn: boolean): StageRecord | null {
  if (asPreviewStartFailure(build.data.preview_start_failure) !== null) {
    return { state: "failed", text: "시작 실패", at: null };
  }
  if (build.data.preview_url) return { state: "done", text: "링크 발급됨", at: null };
  // The platform forgets a link once it takes it back: it expired, or the build was deployed or replaced.
  return wentOn ? { state: "done", text: "열린 링크 없음", at: null } : null;
}

/**
 * Where the project's newest build stands, or null when it has none. Every stage is read from that
 * build's own records on the timeline (which arrives oldest first); nothing is inferred from the
 * project's status. A stage without a record says so: one the build went past has "기록 없음", one it has
 * yet to reach "아직", and one it will not reach, because an earlier stage failed, "진행 안 됨".
 */
export function newestBuildProgress(entries: ReadonlyArray<TimelineEntry>): StageProgress[] | null {
  const newestFirst = [...entries].reverse();
  const build = newestFirst.find((e) => e.kind === "build");
  if (build === undefined) return null;
  const ofBuild = (kind: TimelineEntry["kind"]) =>
    newestFirst.find((e) => e.kind === kind && e.data.build_id === build.data.id);

  const request = ofBuild("change_request");
  const verdict = ofBuild("policy_verdict");
  const approval = recordOf(ofBuild("approval_request"), APPROVAL_STATES, approvalStatusLabel);
  const deployment = recordOf(ofBuild("deployment"), DEPLOYMENT_STATES, statusLabel);
  const records: (StageRecord | null)[] = [
    request ? { state: "done", text: "접수됨", at: request.ts } : null,
    recordOf(build, BUILD_STATES, statusLabel),
    previewRecord(build, Boolean(verdict ?? approval ?? deployment)),
    verdict ? { state: "done", text: `위험도 ${riskTierLabel(String(verdict.data.risk_tier))}`, at: verdict.ts } : null,
    approval,
    deployment ?? (build.data.deploy_eligible === true ? { state: "waiting", text: "확정 대기", at: null } : null),
  ];

  const reached = records.reduce((last, record, index) => (record ? index : last), 0);
  const stopped = records[reached]?.state === "failed";
  return PIPELINE_STAGES.map(({ id, label }, index) => ({
    id,
    label,
    ...(records[index] ?? {
      state: "idle",
      text: index < reached ? "기록 없음" : stopped ? "진행 안 됨" : "아직",
      at: null,
    }),
  }));
}
