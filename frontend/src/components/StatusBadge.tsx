import { cx } from "./ui/cx";

/** What a status asks of the reader. `live` is the ember tone: the step the platform or the owner is on. */
type StatusTone = "neutral" | "success" | "danger" | "warning" | "live";

const STATUS_LABELS: Record<string, string> = {
  SUBMITTED: "제출됨",
  DRAFT: "초안",
  BUILD_PENDING: "빌드 대기",
  PREVIEW_READY: "프리뷰 준비됨",
  AWAITING_APPROVAL: "승인 대기",
  ACTIVE: "운영중",
  ARCHIVED: "보관됨",
  NOT_IMPLEMENTED: "빌드 미구현",
  QUEUED: "대기열",
  RUNNING: "실행중",
  FAILED: "실패",
  SUCCEEDED: "성공",
  DEPLOYING: "배포중",
  SUPERSEDED: "이전 버전",
  STOPPED: "중지됨",
};

/** A status in the words the screens use. A value this build does not know is shown as it came. */
export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

/**
 * Which tone each status reads as. Kept in this file beside the labels (c4 — the primitives carry no
 * status knowledge), so both facts about a status are in one place.
 */
const STATUS_TONES: Record<string, StatusTone> = {
  SUBMITTED: "neutral",
  DRAFT: "neutral",
  BUILD_PENDING: "neutral",
  PREVIEW_READY: "live",
  AWAITING_APPROVAL: "warning",
  ACTIVE: "success",
  ARCHIVED: "neutral",
  NOT_IMPLEMENTED: "warning",
  QUEUED: "neutral",
  RUNNING: "live",
  FAILED: "danger",
  SUCCEEDED: "success",
  DEPLOYING: "live",
  SUPERSEDED: "neutral",
  STOPPED: "neutral",
};

const DOT_CLASSES: Record<StatusTone, string> = {
  neutral: "bg-slate-400",
  success: "bg-success",
  danger: "bg-danger",
  warning: "bg-caution",
  live: "bg-ember",
};

/** The statuses under which work is running this minute; their dot pulses. */
const RUNNING_STATUSES = new Set(["RUNNING", "DEPLOYING"]);

/** A status as a dot and its word. The word carries the meaning; the dot is there to be found by eye. */
export function StatusBadge({ status }: { status: string }) {
  const tone = STATUS_TONES[status] ?? "neutral";
  return (
    <span className="-my-px inline-flex items-center gap-1.5 align-top whitespace-nowrap rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
      <span
        aria-hidden="true"
        className={cx("h-1.5 w-1.5 rounded-full", DOT_CLASSES[tone], RUNNING_STATUSES.has(status) && "animate-pulse")}
      />
      {statusLabel(status)}
    </span>
  );
}
