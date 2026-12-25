import { useEffect, useRef, useState } from "react";
import { useSearchParams, type NavigateOptions } from "react-router-dom";

import { formatDate, formatDateTime } from "../components/formatTime";
import { StatusBadge, statusLabel } from "../components/StatusBadge";
import { Alert, Button, ButtonLink, Card, EmptyState, Input, Select, Skeleton, Table, TextLink } from "../components/ui";
import { visibleControls } from "../components/ui/visibleControls";
import { LIST_POLL_INTERVAL_MS, useLoaderOnChange, usePolling } from "../loading/useLoader";
import {
  isFiltered,
  lastPageOf,
  loadProjects,
  projectCountLine,
  projectQueryFrom,
  projectQueryParams,
  PROJECT_SEARCH_MAX_CHARS,
  PROJECT_STATUS_FILTERS,
  type ProjectQuery,
  type ProjectResults,
} from "./projectQuery";

/**
 * What this page says when `GET /projects` fails.
 * There used to be no failure branch at all: a rejected
 * fetch left `projects` at its initial `[]` and rendered the *empty-list*
 * copy — an error looking like success, the same class of defect
 * `ApprovalConsolePage.load` had. No existing
 * `*FailureMessage` helper lived in this file to reuse (unlike
 * `ProjectDetailPage`/`ApprovalConsolePage`, this page has exactly one
 * fetch and no other action), so this is the new one.
 */
export function projectRegistryFailureMessage(_err: unknown, fallback: string): string {
  return fallback;
}

const LOAD_FAILURE_FALLBACK = "프로젝트 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.";

/** How long typing has to pause before the list follows: a Korean syllable is several keystrokes. */
const SEARCH_PAUSE_MS = 300;

/** The query in the address, and the text in the search box, which the address follows once typing pauses. */
function useProjectQuery() {
  const [params, setParams] = useSearchParams();
  const query = projectQueryFrom(params);
  const [text, setText] = useState(query.q);
  // The text this page put in the address last, which tells its own change from one made elsewhere.
  const written = useRef(query.q);

  function show(next: ProjectQuery, options?: NavigateOptions) {
    written.current = next.q;
    setParams(projectQueryParams(next), options);
  }

  // The address changed without the box (the way back, the menu): the box follows it.
  useEffect(() => {
    if (query.q === written.current) return;
    written.current = query.q;
    setText(query.q);
  }, [query.q]);

  useEffect(() => {
    const q = text.trim();
    if (q === written.current) return undefined;
    const timer = setTimeout(() => show({ ...query, q, page: 1 }, { replace: true }), SEARCH_PAUSE_MS);
    return () => clearTimeout(timer);
    // `params` stands for `query`, which is a new object on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, params]);

  return { query, text, setText, show };
}

export function ProjectRegistryPage() {
  const { query, text, setText, show } = useProjectQuery();
  // The rows stay while the next ones load: a list that blinks at every pause in typing cannot be read.
  const list = useLoaderOnChange<ProjectResults>(
    (signal, background) => loadProjects(query, { signal, background }),
    [query.q, query.status, query.page],
    (err) => projectRegistryFailureMessage(err, LOAD_FAILURE_FALLBACK),
    { keepData: true },
  );
  const shown = list.data;
  // No polling after a failed search: the rows kept from the one before answer something else, and a
  // failed poll would put them back on screen.
  const failed = list.error !== null && !list.errorIsBackground;
  usePolling(!failed, () => list.reload({ background: true }), LIST_POLL_INTERVAL_MS);
  const listRef = useRef<HTMLDivElement | null>(null);

  /** The next page starts at its top, for the eye and for the keyboard, as any other page does. */
  function turnTo(page: number) {
    show({ ...query, page });
    window.scrollTo(0, 0);
    listRef.current?.focus({ preventScroll: true });
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-slate-700 dark:text-slate-300">
        <div role="search" className="min-w-48 flex-1 sm:max-w-70">
          <label className="flex items-center gap-2">
            <span className="whitespace-nowrap">검색</span>
            <Input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={PROJECT_SEARCH_MAX_CHARS}
              placeholder="프로젝트 이름, 소유자"
            />
          </label>
        </div>
        <label className="flex items-center gap-2">
          <span className="whitespace-nowrap">상태</span>
          <Select fit value={query.status} onChange={(e) => show({ q: text.trim(), status: e.target.value, page: 1 })}>
            <option value="">모든 상태</option>
            {PROJECT_STATUS_FILTERS.map((status) => (
              <option key={status} value={status}>
                {statusLabel(status)}
              </option>
            ))}
          </Select>
        </label>
        <ButtonLink to="/projects/new" className="ml-auto">
          새 요청
        </ButtonLink>
      </div>

      <div ref={listRef} role="region" aria-label="프로젝트 목록" tabIndex={-1} className="outline-none">
        {/* Mounted before its text, so that a screen reader hears how many a search found. */}
        <p role="status" className="mb-3 text-sm text-slate-600 empty:hidden dark:text-slate-300">
          {shown !== null && !failed && projectCountLine(shown.total, shown.query)}
        </p>
        {list.errorIsBackground && (
          <Alert variant="warning" className="mb-4">
            목록을 새로 고치지 못했습니다. 아래 목록은 최신이 아닐 수 있습니다.{" "}
            <Button variant="secondary" size="sm" onClick={() => void list.reload({ keepData: true })}>
              다시 시도
            </Button>
          </Alert>
        )}
        {failed ? (
          // Instead of the rows: the ones that were here answer an earlier search.
          <Alert variant="error" live>
            {list.error}{" "}
            <Button variant="secondary" size="sm" onClick={() => void list.reload({ keepData: true })}>
              다시 시도
            </Button>
          </Alert>
        ) : shown === null ? (
          <Skeleton label="프로젝트 목록을 불러오는 중" />
        ) : shown.total === 0 ? (
          isFiltered(shown.query) ? (
            <EmptyState
              title="조건에 맞는 프로젝트가 없습니다"
              description="검색어나 상태를 바꿔 보세요."
              action={
                <ButtonLink variant="secondary" to="/projects">
                  전체 목록 보기
                </ButtonLink>
              }
            />
          ) : (
            <EmptyState
              title="아직 생성된 프로젝트가 없습니다"
              description={
                <>
                  "새 요청"에서 첫 요청을 제출해보세요.
                </>
              }
            />
          )
        ) : (
          <>
            <Card
              aria-busy={list.loading || undefined}
              className="transition-opacity aria-busy:opacity-60 aria-busy:delay-200"
            >
              <Table className="min-w-2xl">
                <Table.Head>
                  <Table.Row>
                    <Table.HeaderCell>이름</Table.HeaderCell>
                    <Table.HeaderCell>소유자</Table.HeaderCell>
                    <Table.HeaderCell>상태</Table.HeaderCell>
                    <Table.HeaderCell>생성일</Table.HeaderCell>
                    <Table.HeaderCell>최근 활동</Table.HeaderCell>
                  </Table.Row>
                </Table.Head>
                <Table.Body>
                  {shown.items.map((project) => (
                    <Table.Row key={project.id}>
                      <Table.Cell>
                        <TextLink to={`/projects/${project.id}`}>{visibleControls(project.name)}</TextLink>
                      </Table.Cell>
                      <Table.Cell>{visibleControls(project.owner_name)}</Table.Cell>
                      <Table.Cell>
                        <StatusBadge status={project.status} />
                      </Table.Cell>
                      <Table.Cell className="whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {formatDate(project.created_at)}
                      </Table.Cell>
                      <Table.Cell className="whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {formatDateTime(project.last_active_at)}
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table>
            </Card>
            <Pager page={shown.query.page} last={lastPageOf(shown.total)} onTurn={turnTo} />
          </>
        )}
      </div>
    </div>
  );
}

function Pager({ page, last, onTurn }: { page: number; last: number; onTurn: (page: number) => void }) {
  if (last === 1) return null;
  return (
    <nav aria-label="페이지 이동" className="mt-4 flex items-center justify-center gap-4 text-sm">
      <Button variant="secondary" size="sm" disabled={page === 1} onClick={() => onTurn(page - 1)}>
        이전
      </Button>
      <span className="tabular-nums text-slate-600 dark:text-slate-300">
        {page} / {last}쪽
      </span>
      <Button variant="secondary" size="sm" disabled={page === last} onClick={() => onTurn(page + 1)}>
        다음
      </Button>
    </nav>
  );
}
