/**
 * Which of a project's records its timeline shows, and which way round (ADR 0021: decision logic, so a
 * `node` test reaches it). The API sends them all, oldest first.
 */
import type { TimelineEntry } from "../types/api";

export type TimelineOrder = "oldest" | "newest";

/** `audit` is what the platform wrote down by itself; `steps` is everything else. */
export type TimelineShow = "all" | "steps" | "audit";

export function timelineRows(entries: TimelineEntry[], show: TimelineShow, order: TimelineOrder): TimelineEntry[] {
  const rows = entries.filter((e) => show === "all" || (e.kind === "audit_log") === (show === "audit"));
  return order === "newest" ? rows.reverse() : rows;
}
