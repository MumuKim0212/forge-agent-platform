import { api, type RequestOptions } from "./client";
import { pathSegment } from "./path";
import type {
  ChangeRequest,
  ChangeRequestCreateInput,
  Project,
  ProjectCreateInput,
  ProjectDetail,
  ProjectPage,
  TimelineEntry,
} from "../types/api";

export interface ProjectSearch {
  /** Looked for in the project's name and its owner's. Empty = no text filter. */
  q: string;
  /** A project status. Empty = every status. */
  status: string;
  limit: number;
  offset: number;
}

/** `GET /projects/search`'s query string. The names are contract strings, pinned in `projects.test.ts`. */
export function projectSearchQuery({ q, status, limit, offset }: ProjectSearch): string {
  const params = [`limit=${encodeURIComponent(String(limit))}`, `offset=${encodeURIComponent(String(offset))}`];
  if (q) params.push(`q=${encodeURIComponent(q)}`);
  if (status) params.push(`status=${encodeURIComponent(status)}`);
  return `?${params.join("&")}`;
}

export const projectsApi = {
  /** One page of the registry. `list` is every project at once, for a screen that needs all the names. */
  search: (search: ProjectSearch, options?: RequestOptions) =>
    api.get<ProjectPage>(`/projects/search${projectSearchQuery(search)}`, options),
  list: (options?: RequestOptions) => api.get<Project[]>("/projects", options),
  create: (input: ProjectCreateInput) => api.post<ProjectDetail>("/projects", input),
  get: (id: string, options?: RequestOptions) =>
    api.get<ProjectDetail>(`/projects/${pathSegment(id)}`, options),
  timeline: (id: string, options?: RequestOptions) =>
    api.get<TimelineEntry[]>(`/projects/${pathSegment(id)}/timeline`, options),
  submitChangeRequest: (id: string, input: ChangeRequestCreateInput) =>
    api.post<ChangeRequest>(`/projects/${pathSegment(id)}/change-requests`, input),
  // `POST /projects/{id}/unarchive` (owner or admin; 400 when the project is not
  // archived). The response is the project without `deploy_controls`, so the page re-reads instead.
  unarchive: (id: string) => api.post<ProjectDetail>(`/projects/${pathSegment(id)}/unarchive`),
};
