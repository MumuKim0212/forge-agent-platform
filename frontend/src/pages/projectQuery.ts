/**
 * What the registry page is asked for. It lives in the page's address (`/projects?q=휴가&status=ACTIVE&page=2`),
 * so a filtered list survives a reload and the way back from a project, and can be sent to someone.
 */
import type { RequestOptions } from "../api/client";
import { projectsApi, type ProjectSearch } from "../api/projects";
import { PROJECT_NAME_MAX_CHARS } from "../api/requestLimits";
import type { ProjectPage } from "../types/api";

export interface ProjectQuery {
  q: string;
  status: string;
  /** Counted from 1. */
  page: number;
}

export const PROJECTS_PER_PAGE = 20;

/** The most the backend takes as `q`. */
export const PROJECT_SEARCH_MAX_CHARS = PROJECT_NAME_MAX_CHARS;

/** What the list can be narrowed to, in the order a project goes through them. Not `DRAFT`: nothing makes one. */
export const PROJECT_STATUS_FILTERS: readonly string[] = [
  "SUBMITTED",
  "BUILD_PENDING",
  "PREVIEW_READY",
  "AWAITING_APPROVAL",
  "ACTIVE",
  "ARCHIVED",
];

/** Reads the address. A value the page's own controls cannot produce counts as not given. */
export function projectQueryFrom(params: URLSearchParams): ProjectQuery {
  const status = params.get("status") ?? "";
  const page = Number(params.get("page"));
  return {
    q: [...(params.get("q") ?? "").trim()].slice(0, PROJECT_SEARCH_MAX_CHARS).join(""),
    status: PROJECT_STATUS_FILTERS.includes(status) ? status : "",
    page: Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1,
  };
}

/** The address of a query: only what differs from the plain list. */
export function projectQueryParams({ q, status, page }: ProjectQuery): Record<string, string> {
  return { ...(q && { q }), ...(status && { status }), ...(page > 1 && { page: String(page) }) };
}

export function projectSearchFor({ q, status, page }: ProjectQuery): ProjectSearch {
  return { q, status, limit: PROJECTS_PER_PAGE, offset: (page - 1) * PROJECTS_PER_PAGE };
}

/** The rows on screen and the query they answer, which the address may already have moved on from. */
export interface ProjectResults extends ProjectPage {
  query: ProjectQuery;
}

/** Reads the page. One past the last (an old link, or rows that left the filter) answers with the last there is. */
export async function loadProjects(query: ProjectQuery, options?: RequestOptions): Promise<ProjectResults> {
  const found = await projectsApi.search(projectSearchFor(query), options);
  const last = lastPageOf(found.total);
  return query.page > last ? loadProjects({ ...query, page: last }, options) : { ...found, query };
}

export function isFiltered({ q, status }: ProjectQuery): boolean {
  return q !== "" || status !== "";
}

export function lastPageOf(total: number): number {
  return Math.max(1, Math.ceil(total / PROJECTS_PER_PAGE));
}

/** The line above the list: how many projects there are and, when they do not fit on one page, which are shown. */
export function projectCountLine(total: number, query: ProjectQuery): string {
  const what = `${isFiltered(query) ? "조건에 맞는 프로젝트" : "프로젝트"} ${total}개`;
  if (total <= PROJECTS_PER_PAGE) return what;
  const first = (query.page - 1) * PROJECTS_PER_PAGE + 1;
  return `${what} 중 ${first}–${Math.min(total, first + PROJECTS_PER_PAGE - 1)}번째`;
}
