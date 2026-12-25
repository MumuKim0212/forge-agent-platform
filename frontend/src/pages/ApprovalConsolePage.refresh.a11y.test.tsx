// @vitest-environment jsdom
/**
 * ADR 0021 §Amendment 2026-08-30 (names and live regions only): the console inside the shell, while
 * the requests it lists change under it.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { approvalsApi } from "../api/approvals";
import { Layout } from "../components/Layout";
import type { ApprovalRequest, ApprovalRequestSummary } from "../types/api";
import { ApprovalConsolePage } from "./ApprovalConsolePage";

vi.mock("../api/notices", () => ({ noticesApi: { list: () => new Promise(() => undefined) } }));
vi.mock("../api/approvals", () => ({
  approvalsApi: { list: vi.fn(), pendingCount: vi.fn(), get: vi.fn(), approve: vi.fn(), reject: vi.fn() },
}));
vi.mock("../context/IdentityContext", () => ({
  useIdentity: () => ({
    currentUser: { id: "u-approver", name: "이도현", role: "approver" },
    mode: "oidc",
    logout: async () => undefined,
  }),
}));

function summary(id: string, projectName: string): ApprovalRequestSummary {
  return {
    id,
    build_id: `b-${id}`,
    project_id: `p-${id}`,
    project_name: projectName,
    requester_id: "u-req",
    requester_name: "최수아",
    risk_tier: "medium",
    status: "PENDING",
    required_approvals: 1,
    approvals_so_far: 0,
    flagged_checks: [],
    diff_ref: null,
    preview_url: null,
    changed_counts: null,
    created_at: "2026-10-01T00:00:00Z",
  };
}

function detail(row: ApprovalRequestSummary): ApprovalRequest {
  return {
    ...row,
    project_owner_id: "u-owner",
    policy_verdict_id: null,
    superseded_by_build_id: null,
    superseded_at: null,
    decisions: [],
    policy_verdict: null,
    request_text: "휴가 신청 화면을 만들어 주세요",
    changed_files: null,
    protected_path_drift: [],
    smoke_checks: null,
    agent_summary: null,
  };
}

/** What the backend holds. */
let held: ApprovalRequestSummary[] = [];

function decide(id: string, status: string): ApprovalRequest {
  held = held.map((row) => (row.id === id ? { ...row, status } : row));
  return detail(held.find((row) => row.id === id)!);
}

beforeEach(() => {
  held = [summary("a1", "휴가 도구"), summary("a2", "재고 도구")];
  vi.mocked(approvalsApi.list).mockReset().mockImplementation(async () => held);
  vi.mocked(approvalsApi.pendingCount).mockReset().mockResolvedValue({ pending: 2 });
  vi.mocked(approvalsApi.get)
    .mockReset()
    .mockImplementation(async (id) => detail(held.find((row) => row.id === id)!));
  vi.mocked(approvalsApi.approve).mockReset().mockImplementation(async (id) => decide(id, "APPROVED"));
});

function open() {
  render(
    <MemoryRouter initialEntries={["/approvals"]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/approvals" element={<ApprovalConsolePage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const row = (project: string) => screen.findByRole("listitem", { name: `${project} 요청 상세 보기` });

describe("the menu's count", () => {
  it("drops with a decision made here, without waiting for the shell's next read", async () => {
    open();
    expect(await screen.findByRole("link", { name: "승인 콘솔 대기 2건" })).toBeInTheDocument();

    await userEvent.click(await row("휴가 도구"));
    await userEvent.click(await screen.findByRole("button", { name: "승인" }));

    expect(await screen.findByRole("link", { name: "승인 콘솔 대기 1건" })).toBeInTheDocument();
    expect(approvalsApi.pendingCount).toHaveBeenCalledTimes(1);
  });
});
