/**
 * The registry's search parameters, by the names `routers/projects.search_projects` reads. A renamed one is
 * invisible to `tsc` and fails quietly: the backend answers with the whole, unfiltered list.
 */
import { describe, expect, it } from "vitest";

import { projectSearchQuery } from "./projects";

describe("projectSearchQuery", () => {
  it("sends the four parameters by the backend's names", () => {
    expect(projectSearchQuery({ q: "a", status: "ACTIVE", limit: 20, offset: 40 })).toBe(
      "?limit=20&offset=40&q=a&status=ACTIVE",
    );
  });

  it("leaves out the filters that are not set", () => {
    expect(projectSearchQuery({ q: "", status: "", limit: 20, offset: 0 })).toBe("?limit=20&offset=0");
  });

  it("encodes what was typed", () => {
    expect(projectSearchQuery({ q: "50% & 휴가", status: "", limit: 1, offset: 0 })).toBe(
      "?limit=1&offset=0&q=50%25%20%26%20%ED%9C%B4%EA%B0%80",
    );
  });
});
