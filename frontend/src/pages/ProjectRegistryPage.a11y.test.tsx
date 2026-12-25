// @vitest-environment jsdom
/**
 * ADR 0021 §Amendment 2026-08-30 (focus, names and live regions only): narrowing and turning the
 * registry's list without losing one's place in it. Which rows a query asks for is `projectQuery.test.ts`'s.
 */
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { projectsApi, type ProjectSearch } from "../api/projects";
import { LIST_POLL_INTERVAL_MS } from "../loading/useLoader";
import type { ProjectPage } from "../types/api";
import { ProjectRegistryPage } from "./ProjectRegistryPage";

vi.mock("../api/projects", () => ({ projectsApi: { search: vi.fn() } }));

const NAMES = Array.from({ length: 45 }, (_, n) => `도구 ${n + 1}`);
let held = NAMES;

/** The backend's answer: the names that hold the text, a page of them. */
async function answer({ q, limit, offset }: ProjectSearch): Promise<ProjectPage> {
  const found = held.filter((name) => name.includes(q));
  return {
    items: found.slice(offset, offset + limit).map((name) => ({
      id: name,
      name,
      owner_id: "u1",
      owner_name: "김민지",
      team_id: "t1",
      template_id: "tpl1",
      intent_spec: null,
      status: "ACTIVE",
      repo_url: null,
      container_id: null,
      confirmed_ref: null,
      kind: "normal",
      created_at: "2026-10-01T00:00:00Z",
      last_active_at: "2026-10-01T00:00:00Z",
    })),
    total: found.length,
  };
}

beforeEach(() => {
  held = NAMES;
  vi.stubGlobal("scrollTo", vi.fn());
  vi.mocked(projectsApi.search).mockReset().mockImplementation(answer);
});

afterEach(() => {
  vi.useRealTimers();
});

async function open(address = "/projects") {
  render(
    <MemoryRouter initialEntries={[address]}>
      <ProjectRegistryPage />
    </MemoryRouter>,
  );
  await screen.findByRole("table");
}

const searchBox = () => within(screen.getByRole("search")).getByRole("searchbox", { name: "검색" });
const countLine = () => within(screen.getByRole("region", { name: "프로젝트 목록" })).getByRole("status").textContent;

describe("searching", () => {
  it("asks once typing pauses, keeps the focus and the rows meanwhile, and says how many were found", async () => {
    await open();
    expect(countLine()).toBe("프로젝트 45개 중 1–20번째");

    await userEvent.type(searchBox(), "도구 45");
    expect(screen.getByRole("link", { name: "도구 1" })).toBeInTheDocument();
    await waitFor(() => expect(countLine()).toBe("조건에 맞는 프로젝트 1개"));

    expect(vi.mocked(projectsApi.search).mock.calls.map(([asked]) => asked.q)).toEqual(["", "도구 45"]);
    expect(searchBox()).toHaveFocus();
  });

  it("puts what the address says in the box, and offers the whole list when nothing matches", async () => {
    render(
      <MemoryRouter initialEntries={["/projects?q=없는+이름"]}>
        <ProjectRegistryPage />
      </MemoryRouter>,
    );
    expect(searchBox()).toHaveValue("없는 이름");

    await userEvent.click(await screen.findByRole("link", { name: "전체 목록 보기" }));

    await screen.findByRole("table");
    expect(searchBox()).toHaveValue("");
  });

  it("announces a failed search in place of rows that answer an earlier one, and asks again", async () => {
    await open();
    vi.mocked(projectsApi.search).mockRejectedValueOnce(new Error("down"));

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "상태" }), "운영중");

    expect(await screen.findByRole("alert")).toHaveTextContent("프로젝트 목록을 불러오지 못했습니다.");
    expect(screen.queryByRole("table")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    await screen.findByRole("table");
    expect(vi.mocked(projectsApi.search).mock.lastCall?.[0].status).toBe("ACTIVE");
  });
});

describe("a list that reads itself again", () => {
  const nextRead = () => act(() => vi.advanceTimersByTimeAsync(LIST_POLL_INTERVAL_MS));

  it("shows a new project and leaves the reader where they were", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open();
    screen.getByRole("link", { name: "도구 2" }).focus();

    held = ["새 도구", ...NAMES];
    await nextRead();

    expect(screen.getByRole("link", { name: "새 도구" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "도구 2" })).toHaveFocus();
    expect(vi.mocked(projectsApi.search).mock.lastCall?.[1]).toMatchObject({ background: true });
  });

  it("keeps the rows when a read fails, and mentions it without interrupting", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open();

    vi.mocked(projectsApi.search).mockRejectedValueOnce(new Error("down"));
    await nextRead();

    expect(screen.getByText(/목록을 새로 고치지 못했습니다/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(countLine()).toBe("프로젝트 45개 중 1–20번째");

    await nextRead();
    expect(screen.queryByText(/목록을 새로 고치지 못했습니다/)).toBeNull();
  });

  it("does not repeat a failed search, whose rows on hand answer another one", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open();
    vi.mocked(projectsApi.search).mockRejectedValue(new Error("down"));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "상태" }), "운영중");
    await screen.findByRole("alert");
    const asked = vi.mocked(projectsApi.search).mock.calls.length;

    await nextRead();

    expect(projectsApi.search).toHaveBeenCalledTimes(asked);
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("turning pages", () => {
  it("moves the focus to the list, so that the last page's disabled button does not drop it", async () => {
    await open("/projects?page=2");
    const pages = screen.getByRole("navigation", { name: "페이지 이동" });

    await userEvent.click(within(pages).getByRole("button", { name: "다음" }));

    await waitFor(() => expect(countLine()).toBe("프로젝트 45개 중 41–45번째"));
    expect(screen.getByRole("region", { name: "프로젝트 목록" })).toHaveFocus();
    expect(within(pages).getByRole("button", { name: "다음" })).toBeDisabled();
  });
});
