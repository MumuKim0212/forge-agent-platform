import { describe, expect, it, vi } from "vitest";

import { projectsApi, type ProjectSearch } from "../api/projects";
import {
  isFiltered,
  lastPageOf,
  loadProjects,
  projectCountLine,
  projectQueryFrom,
  projectQueryParams,
  projectSearchFor,
} from "./projectQuery";

const PLAIN = { q: "", status: "", page: 1 };
const read = (address: string) => projectQueryFrom(new URLSearchParams(address));

describe("the registry's query in the address", () => {
  it("reads back what it wrote", () => {
    for (const query of [PLAIN, { q: "휴가 & 50%", status: "ACTIVE", page: 3 }, { q: "", status: "ARCHIVED", page: 1 }]) {
      expect(projectQueryFrom(new URLSearchParams(projectQueryParams(query)))).toEqual(query);
    }
  });

  it("writes nothing for the plain list, so its address is /projects", () => {
    expect(projectQueryParams(PLAIN)).toEqual({});
  });

  it("takes a value the page cannot produce as not given", () => {
    expect(read("status=DRAFT&page=0")).toEqual(PLAIN);
    expect(read("status=active&page=-1")).toEqual(PLAIN);
    for (const page of ["", "x", "1.5", "1e9", "Infinity"]) expect(read(`page=${page}`).page).toBe(1);
  });

  it("trims the text and keeps it within what the backend takes", () => {
    expect(read("q=%20%20a%20").q).toBe("a");
    expect(read(`q=${"a".repeat(300)}`).q).toHaveLength(100);
  });
});

describe("pages", () => {
  it("asks for the rows of the page", () => {
    expect(projectSearchFor({ q: "a", status: "ACTIVE", page: 1 })).toEqual({ q: "a", status: "ACTIVE", limit: 20, offset: 0 });
    expect(projectSearchFor({ ...PLAIN, page: 3 }).offset).toBe(40);
  });

  it("knows the last page, and that an empty list has one", () => {
    expect([0, 1, 20, 21, 40, 41].map(lastPageOf)).toEqual([1, 1, 1, 2, 2, 3]);
  });

  it("answers a page past the last with the last one there is, not with an empty list", async () => {
    const search = vi
      .spyOn(projectsApi, "search")
      .mockImplementation(async (_search: ProjectSearch) => ({ items: [], total: 45 }));

    expect((await loadProjects({ ...PLAIN, page: 9 })).query.page).toBe(3);
    expect(search.mock.calls.map(([asked]) => asked.offset)).toEqual([160, 40]);

    search.mockClear().mockResolvedValue({ items: [], total: 0 });
    expect((await loadProjects({ ...PLAIN, page: 2 })).query.page).toBe(1);
    expect(search).toHaveBeenCalledTimes(2);
  });
});

describe("the line above the list", () => {
  it("gives the count alone while everything is on one page", () => {
    expect(projectCountLine(7, PLAIN)).toBe("프로젝트 7개");
    expect(projectCountLine(20, PLAIN)).toBe("프로젝트 20개");
  });

  it("says which are shown when there are more pages, up to the last row", () => {
    expect(projectCountLine(45, PLAIN)).toBe("프로젝트 45개 중 1–20번째");
    expect(projectCountLine(45, { ...PLAIN, page: 3 })).toBe("프로젝트 45개 중 41–45번째");
  });

  it("says that a filter is on", () => {
    expect(isFiltered({ ...PLAIN, status: "ACTIVE" })).toBe(true);
    expect(projectCountLine(2, { ...PLAIN, q: "휴가" })).toBe("조건에 맞는 프로젝트 2개");
  });
});
