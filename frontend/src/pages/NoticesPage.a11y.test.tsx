// @vitest-environment jsdom
/**
 * ADR 0021 §Amendment 2026-08-30 (names and live regions only): a requester learns that something
 * arrived wherever they are in the shell, and what was shown to them stops being announced as new.
 */
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { noticesApi } from "../api/notices";
import { Layout } from "../components/Layout";
import type { Notice, NoticeList } from "../types/api";
import { NoticesPage } from "./NoticesPage";

vi.mock("../api/notices", () => ({ noticesApi: { list: vi.fn(), markSeen: vi.fn() } }));
vi.mock("../context/IdentityContext", () => ({
  useIdentity: () => ({
    currentUser: { id: "u1", name: "김민지", role: "requester" },
    mode: "oidc",
    logout: async () => undefined,
  }),
}));

function notice(id: string, more: Partial<Notice> = {}): Notice {
  return {
    id,
    kind: "build",
    status: "SUCCEEDED",
    project_id: `p-${id}`,
    project_name: `도구 ${id}`,
    at: "2026-12-01T00:00:00Z",
    unread: true,
    ...more,
  };
}

/** What the backend holds, newest first. */
let held: Notice[] = [];

async function answer(): Promise<NoticeList> {
  return { items: held, unread: held.filter((n) => n.unread).length };
}

beforeEach(() => {
  held = [
    notice("3", { kind: "approval", status: "REJECTED" }),
    notice("2"),
    notice("1", { unread: false }),
  ];
  vi.mocked(noticesApi.list).mockReset().mockImplementation(answer);
  vi.mocked(noticesApi.markSeen)
    .mockReset()
    .mockImplementation(async (id) => {
      const from = held.findIndex((n) => n.id === id);
      held = held.map((n, i) => (i >= from ? { ...n, unread: false } : n));
    });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function open(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/projects" element={<p>목록 화면</p>} />
          <Route path="/notices" element={<NoticesPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const menuEntry = () => within(screen.getByRole("navigation")).getByRole("link", { name: /^알림/ });
const row = (project: string) => screen.getByRole("link", { name: project }).closest("li")!;

describe("the shell, on any page", () => {
  it("says how many are unread: in the menu, in the tab's title and to a screen reader", async () => {
    open("/projects");

    await waitFor(() => expect(menuEntry()).toHaveAccessibleName("알림 읽지 않음 2개"));
    expect(screen.getByRole("status")).toHaveTextContent("읽지 않은 알림 2개");
    expect(document.title).toBe("(2) 프로젝트 · Forge");
    expect(noticesApi.markSeen).not.toHaveBeenCalled();
  });

  it("hears of one that arrives later, without a word when nothing did", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    held = [];
    open("/projects");
    await waitFor(() => expect(noticesApi.list).toHaveBeenCalledTimes(1));
    expect(menuEntry()).toHaveAccessibleName("알림");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    held = [notice("4")];
    await act(() => vi.advanceTimersByTimeAsync(30_000));

    expect(screen.getByRole("status")).toHaveTextContent("읽지 않은 알림 1개");
    expect(vi.mocked(noticesApi.list).mock.calls[1][0]).toMatchObject({ background: true });
  });
});

describe("the notices page", () => {
  it("says what happened to which project, and clears the count of what it showed", async () => {
    open("/notices");

    await waitFor(() => expect(noticesApi.markSeen).toHaveBeenCalled());
    await waitFor(() => expect(menuEntry()).toHaveAccessibleName("알림"));
    expect(noticesApi.markSeen).toHaveBeenCalledExactlyOnceWith("3");
    expect(row("도구 3")).toHaveTextContent("요청이 반려됐습니다");
    expect(row("도구 2")).toHaveTextContent("빌드에 성공했습니다");
    expect(screen.getByRole("link", { name: "도구 3" })).toHaveAttribute("href", "/projects/p-3");
    // Still told apart from the older ones, after the count is gone.
    expect(["도구 3", "도구 2", "도구 1"].map((name) => row(name).textContent!.includes("새 알림"))).toEqual([true, true, false]);
  });

  it("keeps them unread in a tab nobody is looking at, until someone does", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    open("/notices");
    await waitFor(() => expect(menuEntry()).toHaveAccessibleName("알림 읽지 않음 2개"));
    expect(noticesApi.markSeen).not.toHaveBeenCalled();

    visibility.mockReturnValue("visible");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));

    await waitFor(() => expect(menuEntry()).toHaveAccessibleName("알림"));
  });

  it("announces a first read that failed, and reads again on request", async () => {
    vi.mocked(noticesApi.list).mockRejectedValueOnce(new Error("down"));
    open("/notices");

    expect(await screen.findByRole("alert")).toHaveTextContent("알림을 불러오지 못했습니다.");
    await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));

    expect(await screen.findByRole("link", { name: "도구 3" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
