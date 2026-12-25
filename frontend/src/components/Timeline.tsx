import { useState } from "react";

import { isApprovalPending } from "../auth/approvalGate";
import { keep, readKept } from "../browserStorage";
import { approvalStatusLabel, approvalStatusTone, riskTierLabel, riskTierTone } from "./approvalDisplay";
import { auditActionLabel } from "./auditDisplay";
import { Badge, cx, EmptyState, Icon, linkClassName, Select, type IconName } from "./ui";
import { buildFailureLines } from "./buildFailure";
import { queueWaitLine } from "./buildQueue";
import { buildTypeLabel, isBuildNotImplemented } from "./buildStatus";
import { BuildTraceEntry } from "./BuildTracePanel";
import { deploymentFailureLine, deploymentFailureNextStepLine } from "./deploymentFailure";
import { buildEngineLine } from "./engineDisplay";
import { formatDate, formatDateTime, formatTime } from "./formatTime";
import { AgentSummary, DriftLine, PreviewStartFailureNote, RepairAttemptsNote } from "./MeasuredFacts";
import { asPreviewStartFailure } from "./previewStartFailure";
import { asChangedCounts, asStringList, changedCountsLine, requestTextLine } from "./measuredFactsLines";
import { policyCheckLabels } from "./policyCheckDisplay";
import { StatusBadge } from "./StatusBadge";
import { timelineRows, type TimelineOrder, type TimelineShow } from "./timelineView";
import type { TimelineEntry } from "../types/api";

const KIND_ICONS: Record<Exclude<TimelineEntry["kind"], "audit_log">, IconName> = {
  change_request: "request",
  build: "build",
  policy_verdict: "policy",
  approval_request: "approval",
  deployment: "deployment",
};

const TITLE = "font-medium text-slate-900 dark:text-slate-100";
const FACT = "mt-1 text-slate-600 dark:text-slate-300";
const MUTED = "text-[13px] text-slate-500 dark:text-slate-400";
// Past records, however long ago, not a fresh result of the viewer's own action: plain text, no `Alert`
// box and no live region.
const FAILURE = "mt-1 text-danger-strong dark:text-rose-300";

function renderEntry(entry: TimelineEntry, canReadTrace: boolean) {
  switch (entry.kind) {
    case "change_request":
      return (
        <>
          <strong className={TITLE}>변경 요청</strong>
          <p className={cx(FACT, "break-words")}>{requestTextLine(entry.data.nl_request)}</p>
        </>
      );
    case "build": {
      const diffRef = entry.data.diff_ref ? String(entry.data.diff_ref) : null;
      const failure = entry.data.failure_reason
        ? buildFailureLines(
            String(entry.data.failure_reason),
            typeof entry.data.failure_detail === "string" ? entry.data.failure_detail : null,
          )
        : null;
      // what the platform measured. Nothing for a build that was not measured.
      const engineLine = buildEngineLine(
        typeof entry.data.engine === "string" ? entry.data.engine : null,
        typeof entry.data.model === "string" ? entry.data.model : null,
      );
      // why a QUEUED build is still waiting; null for every other status.
      const waitLine = queueWaitLine(entry.data.queue);
      const countsLine = changedCountsLine(asChangedCounts(entry.data.changed_counts));
      const drift = asStringList(entry.data.protected_path_drift);
      const startFailure = asPreviewStartFailure(entry.data.preview_start_failure);
      const previewUrl = entry.data.preview_url ? String(entry.data.preview_url) : null;
      const previewExpiresAt = entry.data.preview_expires_at
        ? String(entry.data.preview_expires_at)
        : null;
      return (
        <>
          <strong className={TITLE}>빌드</strong>{" "}
          <span className="mr-2 text-slate-500 dark:text-slate-400">{buildTypeLabel(String(entry.data.type))}</span>
          <StatusBadge status={String(entry.data.status)} />
          {isBuildNotImplemented(entry.data.status) && (
            <span className="ml-2 text-slate-500 dark:text-slate-400">
              에이전트 빌드 단계는 아직 구현되지 않았습니다.
            </span>
          )}
          {waitLine && <div className={FACT}>{waitLine}</div>}
          {/* the engine and the configured model are recorded by the platform at claim. */}
          {(diffRef || engineLine || countsLine) && (
            <div className={cx(MUTED, "mt-1 flex flex-wrap gap-x-4 gap-y-0.5")}>
              {diffRef && <span className="break-all">PR {diffRef}</span>}
              {engineLine && <span>{engineLine}</span>}
              {countsLine && <span>{countsLine}</span>}
            </div>
          )}
          <DriftLine drift={drift} />
          <PreviewStartFailureNote code={startFailure} compact />
          {/* shown only when a repair ran; `data` is untyped, the note reads it safely. */}
          <RepairAttemptsNote attempts={entry.data.repair_attempts} compact />
          {previewUrl && (
            <div className="mt-1">
              <a
                href={previewUrl}
                target="_blank"
                rel="noreferrer"
                className={linkClassName()}
              >
                프리뷰 열기
              </a>
              {previewExpiresAt && (
                <span className={cx(MUTED, "ml-2")}>만료 {formatDateTime(previewExpiresAt)}</span>
              )}
            </div>
          )}
          {failure && (
            <>
              <p className={FAILURE}>{failure.primary}</p>
              {failure.secondary && (
                // the platform's own sentence, as plain text (React
                // escapes it) and visibly secondary to the Korean label.
                <p className={cx(MUTED, "mt-0.5 break-words")}>{failure.secondary}</p>
              )}
              {/* what the requester can do next, from the platform's own wording. */}
              <p className={cx(MUTED, "mt-0.5")}>{failure.nextStep}</p>
            </>
          )}
          {/* the agent's own words come last, after every measured fact, collapsed. */}
          <AgentSummary
            text={typeof entry.data.agent_summary === "string" ? entry.data.agent_summary : null}
            className="mt-1"
          />
          {/* the trace opens on demand from here; owner or approver+ only (the
              backend enforces it, `canReadTrace` only decides whether to offer it). */}
          <BuildTraceEntry
            buildId={String(entry.data.id)}
            hasTrace={entry.data.has_trace}
            canRead={canReadTrace}
            status={entry.data.status}
          />
        </>
      );
    }
    case "audit_log":
      return auditActionLabel(String(entry.data.action));
    case "policy_verdict": {
      // 정책 게이트 판정(위험도 + 지적된 검사).
      const tier = String(entry.data.risk_tier);
      const checks = Array.isArray(entry.data.checks)
        ? (entry.data.checks as { check_name: string; result: string; summary: string }[])
        : [];
      const flagged = checks.filter((c) => c.result === "flag");
      return (
        <>
          <strong className={cx(TITLE, "mr-2")}>정책 검사</strong>
          <Badge tone={riskTierTone(tier)}>위험도 {riskTierLabel(tier)}</Badge>
          {flagged.length > 0 && (
            <p className={FACT}>지적된 검사: {policyCheckLabels(flagged.map((c) => c.check_name))}</p>
          )}
        </>
      );
    }
    case "approval_request": {
      // 승인 요청 상태 — 요청자가 프로젝트 타임라인에서 본인 요청의
      // 진행 상태를 확인하는 자리.
      const status = String(entry.data.status);
      return (
        <>
          <strong className={cx(TITLE, "mr-2")}>승인 요청</strong>
          <Badge tone={approvalStatusTone(status)}>{approvalStatusLabel(status)}</Badge>
          {isApprovalPending(status) && (
            <span className={cx(MUTED, "ml-2")}>
              {Number(entry.data.required_approvals ?? 1)}명 중 {Number(entry.data.approvals_so_far ?? 0)}명 승인
            </span>
          )}
        </>
      );
    }
    case "deployment": {
      // 배포 이력 항목 — 상태 배지 + 실패 사유 + 롤백 표시
      // (a project's deployment history is inspectable).
      const failureReason = entry.data.failure_reason ? String(entry.data.failure_reason) : null;
      return (
        <>
          <strong className={cx(TITLE, "mr-2")}>{entry.data.rollback_of != null ? "롤백 배포" : "배포"}</strong>
          <StatusBadge status={String(entry.data.status)} />
          {failureReason && (
            <>
              <p className={FAILURE}>{deploymentFailureLine(failureReason)}</p>
              <p className={cx(MUTED, "mt-0.5")}>{deploymentFailureNextStepLine(failureReason)}</p>
            </>
          )}
        </>
      );
    }
    default:
      return null;
  }
}

/** The entries in the order given, cut where the day changes. */
function byDay(entries: TimelineEntry[]): { day: string; entries: TimelineEntry[] }[] {
  const days: { day: string; entries: TimelineEntry[] }[] = [];
  for (const entry of entries) {
    const day = formatDate(entry.ts);
    const last = days[days.length - 1];
    if (last?.day === day) last.entries.push(entry);
    else days.push({ day, entries: [entry] });
  }
  return days;
}

/** What the platform did in between reads as a quiet line: a dot instead of an icon, muted text. */
function TimelineRow({ entry, canReadTrace }: { entry: TimelineEntry; canReadTrace: boolean }) {
  return (
    <li className={cx("group relative flex gap-3 text-sm", entry.kind === "audit_log" ? "pb-3" : "pb-5", "last:pb-0")}>
      <span
        aria-hidden="true"
        className="absolute top-5 bottom-0 left-[0.5625rem] w-px bg-slate-200 group-last:hidden dark:bg-slate-800"
      />
      <span className="flex h-5 w-[1.1875rem] shrink-0 items-center justify-center">
        {entry.kind === "audit_log" ? (
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-slate-300 dark:bg-slate-600" />
        ) : (
          <Icon name={KIND_ICONS[entry.kind]} className="h-[1.125rem] w-[1.125rem] text-slate-500 dark:text-slate-400" />
        )}
      </span>
      <div className={cx("min-w-0 flex-1", entry.kind === "audit_log" && MUTED)}>{renderEntry(entry, canReadTrace)}</div>
      <time dateTime={entry.ts} className="shrink-0 text-[13px] tabular-nums text-slate-500 dark:text-slate-400">
        {formatTime(entry.ts)}
      </time>
    </li>
  );
}

/** The order a reader chose holds for every project they open next; what they filtered out does not. */
const ORDER_KEY = "forge.timelineOrder";

/**
 * `canReadTrace` is the caller's answer from the named predicate `canReadBuildTrace`
 * (owner or approver+). It defaults to false: a caller that does not say gets no
 * trace entry point.
 */
export function Timeline({ entries, canReadTrace = false }: { entries: TimelineEntry[]; canReadTrace?: boolean }) {
  const [show, setShow] = useState<TimelineShow>("all");
  const [order, setOrder] = useState<TimelineOrder>(() => (readKept(ORDER_KEY) === "newest" ? "newest" : "oldest"));

  if (entries.length === 0) {
    return <EmptyState tone="neutral" title="아직 활동이 없습니다" />;
  }

  const rows = timelineRows(entries, show, order);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-slate-700 dark:text-slate-300">
        <label className="flex items-center gap-2">
          <span className="whitespace-nowrap">순서</span>
          <Select
            fit
            value={order}
            onChange={(e) => {
              const chosen = e.target.value as TimelineOrder;
              setOrder(chosen);
              keep(ORDER_KEY, chosen);
            }}
          >
            <option value="oldest">오래된 순</option>
            <option value="newest">최신순</option>
          </Select>
        </label>
        <label className="flex items-center gap-2">
          <span className="whitespace-nowrap">보기</span>
          <Select fit value={show} onChange={(e) => setShow(e.target.value as TimelineShow)}>
            <option value="all">전체</option>
            <option value="steps">감사 기록 제외</option>
            <option value="audit">감사 기록만</option>
          </Select>
        </label>
      </div>
      {rows.length === 0 && <EmptyState tone="neutral" title="조건에 맞는 활동이 없습니다" />}
      {byDay(rows).map(({ day, entries: ofDay }) => (
        <section key={day}>
          <h3 className="mb-3 text-[13px] font-medium text-slate-500 dark:text-slate-400">{day}</h3>
          <ul>
            {ofDay.map((entry, idx) => (
              // What is open inside a row moves with it. An audit record has no id, and nothing to open.
              <TimelineRow key={String(entry.data.id ?? idx)} entry={entry} canReadTrace={canReadTrace} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
