// @vitest-environment jsdom
/**
 * ADR 0021 §Amendment 2026-08-30: the help with writing a request, mounted for real. An example puts the
 * reader in the field that it filled, and what was being written is there on the next visit. What is kept
 * and what an example replaces is decided in `requestDraft.ts` and tested there.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { projectsApi } from "../api/projects";
import { teamsApi, templatesApi } from "../api/templates";
import type { ProjectDetail, Team, Template } from "../types/api";
import { REQUEST_EXAMPLES } from "./requestDraft";
import { RequestIntakePage } from "./RequestIntakePage";

vi.mock("../api/templates", () => ({ templatesApi: { list: vi.fn() }, teamsApi: { list: vi.fn() } }));
vi.mock("../api/projects", () => ({ projectsApi: { create: vi.fn() } }));
const identity = vi.hoisted(() => ({ currentUser: { id: "u1", name: "요청자", role: "requester" } }));
vi.mock("../context/IdentityContext", () => ({ useIdentity: () => identity }));

const [leave, equipment] = REQUEST_EXAMPLES;

beforeEach(() => {
  identity.currentUser.id = "u1";
  vi.mocked(templatesApi.list).mockReset().mockResolvedValue([{ id: "tpl1", name: "웹 앱" }] as Template[]);
  vi.mocked(teamsApi.list)
    .mockReset()
    .mockResolvedValue([
      { id: "t1", name: "플랫폼팀" },
      { id: "t2", name: "총무팀" },
    ] as Team[]);
  vi.mocked(projectsApi.create).mockReset();
});

/** The page as a new visit finds it; returns how to leave it. */
async function visit() {
  const { unmount } = render(
    <MemoryRouter initialEntries={["/projects/new"]}>
      <Routes>
        <Route path="/projects/new" element={<RequestIntakePage />} />
        <Route path="/projects/:id" element={<p>프로젝트 화면</p>} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole("textbox", { name: /요청 내용/ });
  return unmount;
}

const request = () => screen.getByRole("textbox", { name: /요청 내용/ });
const projectName = () => screen.getByRole("textbox", { name: /프로젝트 이름/ });
const example = (task: string) => screen.getByRole("button", { name: task });

describe("starting from an example", () => {
  it("fills in the form and puts the reader in the request", async () => {
    await visit();

    await userEvent.click(example(leave.task));

    expect(request()).toHaveValue(leave.request);
    expect(request()).toHaveFocus();
    expect(projectName()).toHaveValue(leave.projectName);
  });

  it("asks before it replaces the person's own words, and a no changes nothing", async () => {
    const confirm = vi.fn().mockReturnValue(false);
    vi.stubGlobal("confirm", confirm);
    await visit();

    await userEvent.click(example(leave.task));
    await userEvent.click(example(equipment.task));
    expect(confirm).not.toHaveBeenCalled();

    await userEvent.type(request(), "!");
    await userEvent.click(example(leave.task));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(request()).toHaveValue(`${equipment.request}!`);

    confirm.mockReturnValue(true);
    await userEvent.click(example(leave.task));
    expect(request()).toHaveValue(leave.request);
  });
});

describe("what was being written", () => {
  it("is there on the next visit, choices included, and only for the person who wrote it", async () => {
    const leaveThePage = await visit();
    await userEvent.type(request(), "쓰던 글");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /팀/ }), "총무팀");
    leaveThePage();

    identity.currentUser.id = "u2";
    const leaveAgain = await visit();
    expect(request()).toHaveValue("");
    expect(screen.queryByText(/지난번에 쓰던 내용/)).toBeNull();
    leaveAgain();

    identity.currentUser.id = "u1";
    await visit();
    expect(request()).toHaveValue("쓰던 글");
    expect(screen.getByRole("combobox", { name: /팀/ })).toHaveDisplayValue("총무팀");
    expect(screen.getByText(/지난번에 쓰던 내용/)).toBeInTheDocument();
  });

  it("is gone once it is started over", async () => {
    vi.stubGlobal("confirm", () => true);
    const leaveThePage = await visit();
    await userEvent.type(request(), "쓰던 글");
    leaveThePage();
    const leaveAgain = await visit();

    await userEvent.click(screen.getByRole("button", { name: "새로 쓰기" }));
    expect(request()).toHaveValue("");
    expect(request()).toHaveFocus();
    expect(screen.queryByText(/지난번에 쓰던 내용/)).toBeNull();
    leaveAgain();

    await visit();
    expect(request()).toHaveValue("");
  });

  it("outlives a submit that failed, and not one that worked", async () => {
    const leaveThePage = await visit();
    await userEvent.type(request(), "쓰던 글");
    await userEvent.type(projectName(), "도구");
    vi.mocked(projectsApi.create).mockRejectedValueOnce(new Error("down"));
    await userEvent.click(screen.getByRole("button", { name: "요청 제출" }));
    await screen.findByRole("alert");
    leaveThePage();

    const leaveAgain = await visit();
    expect(request()).toHaveValue("쓰던 글");
    vi.mocked(projectsApi.create).mockResolvedValueOnce({ id: "p1" } as ProjectDetail);
    await userEvent.click(screen.getByRole("button", { name: "요청 제출" }));
    await screen.findByText("프로젝트 화면");
    leaveAgain();

    await visit();
    expect(request()).toHaveValue("");
  });

  it("does not submit a team that is no longer offered", async () => {
    const leaveThePage = await visit();
    await userEvent.type(request(), "쓰던 글");
    await userEvent.type(projectName(), "도구");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /팀/ }), "총무팀");
    leaveThePage();

    vi.mocked(teamsApi.list).mockResolvedValue([{ id: "t1", name: "플랫폼팀" }] as Team[]);
    vi.mocked(projectsApi.create).mockResolvedValueOnce({ id: "p1" } as ProjectDetail);
    await visit();
    await userEvent.click(screen.getByRole("button", { name: "요청 제출" }));

    expect(projectsApi.create).toHaveBeenCalledWith(expect.objectContaining({ team_id: "t1" }));
  });
});
