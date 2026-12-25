import { describe, expect, it } from "vitest";

import type { TimelineEntry } from "../types/api";
import { timelineRows } from "./timelineView";

const entry = (kind: TimelineEntry["kind"], minute: number): TimelineEntry => ({
  kind,
  ts: `2026-09-01T00:0${minute}:00Z`,
  data: {},
});
const [asked, noted, built, stored] = [
  entry("change_request", 0),
  entry("audit_log", 1),
  entry("build", 2),
  entry("audit_log", 3),
];
const sent = [asked, noted, built, stored];

describe("timelineRows", () => {
  it("is what the API sent until the reader chooses", () => {
    expect(timelineRows(sent, "all", "oldest")).toEqual(sent);
  });

  it("shows the audit records alone, or everything but them", () => {
    expect(timelineRows(sent, "audit", "oldest")).toEqual([noted, stored]);
    expect(timelineRows(sent, "steps", "oldest")).toEqual([asked, built]);
  });

  it("turns the order round without touching what the page holds", () => {
    expect(timelineRows(sent, "all", "newest")).toEqual([stored, built, noted, asked]);
    expect(timelineRows(sent, "steps", "newest")).toEqual([built, asked]);
    expect(sent).toEqual([asked, noted, built, stored]);
  });
});
