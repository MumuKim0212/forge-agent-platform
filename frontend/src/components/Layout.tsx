import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";

import { approvalsApi } from "../api/approvals";
import { noticesApi } from "../api/notices";
import { canOpenApprovalConsole, roleLabel } from "../auth/roles";
import { useIdentity } from "../context/IdentityContext";
import { useLoaderOnChange, usePolling, type LoaderHandle } from "../loading/useLoader";
import type { NoticeList } from "../types/api";
import { BrandMark } from "./BrandMark";
import { ErrorBoundary } from "./ErrorBoundary";
import { ThemeSelect } from "./ThemeSelect";
import { useDocumentTitle } from "./documentTitle";
import { PageTitleContext } from "./pageTitle";
import {
  currentNavTo,
  navGroupsFor,
  pageTitleFor,
  shellDocumentTitle,
  shellTitle,
  titleWithUnread,
  type NavItem,
} from "./shellNav";
import { Button } from "./ui/Button";
import { FOCUS_RING } from "./ui/focusRing";
import { Icon, type IconName } from "./ui/Icon";
import { TextLink } from "./ui/TextLink";

const NAV_ITEM_CLASSES =
  `flex items-center gap-2.5 whitespace-nowrap rounded-control px-2.5 py-2 text-sm font-medium transition-colors ${FOCUS_RING}`;
const NAV_ITEM_IDLE = "text-slate-400 hover:bg-white/5 hover:text-slate-100";
const NAV_ITEM_CURRENT = "bg-white/10 text-white";

const NAV_ICONS: Record<string, IconName> = {
  "/projects": "projects",
  "/projects/new": "request",
  "/notices": "notice",
  "/approvals": "approval",
  "/admin": "admin",
};

/** How often the shell reads what its menu counts. */
const COUNTS_INTERVAL_MS = 30_000;

/** What waits behind an entry. `words` is what a screen reader hears in place of the bare number. */
interface NavCount {
  value: number;
  words: string;
}

/** What the shell hands its pages (`useOutletContext`), so that a page and the menu's counts agree. */
export interface ShellContext {
  notices: ReturnType<typeof useLoaderOnChange<NoticeList>>;
  pendingApprovals: LoaderHandle<number>;
}

function NavItemLink({ item, isCurrent, count }: { item: NavItem; isCurrent: boolean; count?: NavCount }) {
  return (
    <Link
      to={item.to}
      aria-current={isCurrent ? "page" : undefined}
      className={`${NAV_ITEM_CLASSES} ${isCurrent ? NAV_ITEM_CURRENT : NAV_ITEM_IDLE}`}
    >
      <Icon name={NAV_ICONS[item.to]} className="hidden h-[1.125rem] w-[1.125rem] sm:block" />
      {item.label}
      {count !== undefined && count.value > 0 && (
        <>
          {" "}
          <span className="rounded-full bg-slate-100 px-1.5 text-xs leading-[1.125rem] font-semibold tabular-nums text-slate-900 md:ml-auto">
            <span aria-hidden="true">{count.value}</span>
            <span className="sr-only">{count.words}</span>
          </span>
        </>
      )}
    </Link>
  );
}

/**
 * the shared application shell. One dark rail holds the brand, the navigation and who is signed in; on a
 * narrow screen it is a bar above the content. Beside it, one content width with the page's title above it.
 * `/login` and `/signup` render outside it.
 */
export function Layout() {
  const { currentUser, mode, logout } = useIdentity();
  const [loggingOut, setLoggingOut] = useState(false);
  const { pathname } = useLocation();
  const groups = navGroupsFor(currentUser);
  const current = currentNavTo(pathname);
  // A page whose title is data (a project's name) supplies it (`usePageTitle`); the path decides otherwise.
  const [pageTitle, setPageTitle] = useState<string | null>(null);
  const title = shellTitle(pageTitleFor(pathname), pageTitle);
  // Read in a hidden tab too: its title is what tells the person who left it. A read that fails keeps
  // the last count; the page on screen reports its own failures.
  const notices = useLoaderOnChange<NoticeList>(
    (signal, background) => noticesApi.list({ signal, background }),
    [],
    () => "알림을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
  );
  const mayOpenConsole = canOpenApprovalConsole(currentUser);
  const pendingApprovals = useLoaderOnChange<number>(
    async (signal, background) =>
      mayOpenConsole ? (await approvalsApi.pendingCount({ signal, background })).pending : 0,
    [mayOpenConsole],
    () => "승인 대기 건수를 불러오지 못했습니다.",
  );
  usePolling(
    true,
    () => Promise.all([notices.reload({ background: true }), pendingApprovals.reload({ background: true })]),
    COUNTS_INTERVAL_MS,
  );
  const unread = notices.data?.unread ?? 0;
  const pending = pendingApprovals.data ?? 0;
  const counts: Record<string, NavCount> = {
    "/notices": { value: unread, words: `읽지 않음 ${unread}개` },
    "/approvals": { value: pending, words: `대기 ${pending}건` },
  };
  useDocumentTitle(titleWithUnread(shellDocumentTitle(pathname, pageTitle), unread));

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      // No navigation needed: `currentUser` is now null, so `RequireIdentity`
      // unmounts this whole subtree and redirects to /login. Nothing rendered
      // here survives, which is the point — a signed-out app must not keep the
      // previous session's data on screen.
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="min-h-dvh md:flex">
      <header
        data-theme="dark"
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-rail px-3 py-3 text-slate-100 md:sticky md:top-0 md:h-dvh md:w-56 md:shrink-0 md:flex-col md:flex-nowrap md:items-stretch md:justify-start md:gap-7 md:border-r md:border-white/10 md:py-5"
      >
        <div className="px-2.5">
          <BrandMark />
        </div>
        <nav aria-label="주 메뉴" className="order-last w-full md:order-none md:flex-1">
          <ul className="flex flex-wrap gap-1 md:flex-col">
            {groups.workspace.map((item) => (
              <li key={item.to}>
                <NavItemLink item={item} isCurrent={item.to === current} count={counts[item.to]} />
              </li>
            ))}
            {/* no console entry point for a non-admin
. `navGroupsFor` offers it only behind
                `canAdministerPlatform`, the **same** predicate that guards the route in
                `AdminConsolePage`, so a hidden link and an open page cannot disagree — and hiding it
                is presentation only: every endpoint the console calls requires `admin` on its own
                (rule 2). On a narrow screen it sits in the same row; the divider is wide-screen only. */}
            {groups.administration.map((item, index) => (
              <li key={item.to} className={index === 0 ? "md:mt-3 md:border-t md:border-white/10 md:pt-3" : undefined}>
                <NavItemLink item={item} isCurrent={item.to === current} />
              </li>
            ))}
          </ul>
        </nav>
        <p role="status" className="sr-only">
          {unread > 0 && `읽지 않은 알림 ${unread}개`}
        </p>
        <div className="ml-auto px-2.5 md:-mb-4 md:ml-0">
          <ThemeSelect />
        </div>
        <div className="flex items-center gap-x-3 px-2.5 text-sm md:flex-wrap md:justify-between md:gap-y-2 md:border-t md:border-white/10 md:pt-4">
          {currentUser ? (
            <>
              <span className="flex items-baseline gap-2 whitespace-nowrap md:w-full">
                <span className="font-medium text-white">{currentUser.name}</span>
                <span className="text-xs text-slate-400">{roleLabel(currentUser.role)}</span>
              </span>
              {/* 전환 is the dev switcher; in `oidc` mode there is nothing to
                  switch to, and /login would only offer the IdP again. */}
              {mode === "dev" && (
                <TextLink to="/login" className="whitespace-nowrap text-[13px]">
                  전환
                </TextLink>
              )}
              <Button variant="ghost" size="sm" className="-mr-2.5 md:mr-0 md:-ml-2.5" busy={loggingOut} onClick={handleLogout}>
                {loggingOut ? "로그아웃 중..." : "로그아웃"}
              </Button>
            </>
          ) : (
            <TextLink to="/login">로그인</TextLink>
          )}
        </div>
      </header>
      <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 py-6 md:px-10 md:py-9">
        {title !== null && (
          <h1 className="mb-5 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</h1>
        )}
        {/* a page that throws while rendering stops here, not at the root, so the nav and the
            logout button above stay up. Keyed by the path: moving to another page mounts a fresh
            boundary, so the fallback does not outlive the page that caused it. */}
        <PageTitleContext.Provider value={setPageTitle}>
          <ErrorBoundary key={pathname}>
            <Outlet context={{ notices, pendingApprovals } satisfies ShellContext} />
          </ErrorBoundary>
        </PageTitleContext.Provider>
      </main>
    </div>
  );
}
