/** What a notice says happened, and how it went. Pure, no React (ADR 0021). */
import type { IconName } from "../components/ui/Icon";
import type { Notice } from "../types/api";

export interface NoticeDisplay {
  text: string;
  icon: Extract<IconName, "success" | "error" | "info">;
}

/** Keyed by the wire values `kind` and `status`: `BuildStatus` for a build, `ApprovalStatus` for an approval. */
const NOTICES: Record<string, NoticeDisplay> = {
  "build SUCCEEDED": { text: "빌드에 성공했습니다", icon: "success" },
  "build FAILED": { text: "빌드에 실패했습니다", icon: "error" },
  "approval APPROVED": { text: "요청이 승인됐습니다", icon: "success" },
  "approval REJECTED": { text: "요청이 반려됐습니다", icon: "error" },
};

/** A pair this build does not know is shown as it came. */
export function noticeDisplay({ kind, status }: Pick<Notice, "kind" | "status">): NoticeDisplay {
  const event = `${kind} ${status}`;
  return NOTICES[event] ?? { text: event, icon: "info" };
}
