import { describe, expect, it } from "vitest";

import { auditActionLabel } from "./auditDisplay";

describe("auditActionLabel", () => {
  it("says a known action in words", () => {
    expect(auditActionLabel("deployment.confirmed")).toBe("배포 확정");
  });

  it("shows an action it does not know as it came", () => {
    expect(auditActionLabel("deployment.teleported")).toBe("deployment.teleported");
    expect(auditActionLabel("constructor")).toBe("constructor");
  });
});
