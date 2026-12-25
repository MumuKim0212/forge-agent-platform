import { describe, expect, it } from "vitest";

import { formatDate, formatDateTime, formatTime } from "./formatTime";

// Written without an offset, so it is local time and the test does not depend on the machine's zone.
const AFTERNOON = "2026-12-22T14:43:55";
const MIDNIGHT = "2026-01-05T00:07:00";

describe("times on screen", () => {
  it("go to the minute on a 24-hour clock", () => {
    expect(formatDateTime(AFTERNOON)).toBe("2026. 12. 22. 14:43");
    expect(formatDateTime(MIDNIGHT)).toBe("2026. 1. 5. 00:07");
    expect(formatDate(AFTERNOON)).toBe("2026. 12. 22.");
    expect(formatTime(MIDNIGHT)).toBe("00:07");
  });

  it("show a value that is not a time as it came, instead of throwing", () => {
    for (const format of [formatDateTime, formatDate, formatTime]) {
      expect(format("")).toBe("");
      expect(format("not a time")).toBe("not a time");
    }
  });
});
