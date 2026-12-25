import { api, type RequestOptions } from "./client";
import { pathSegment } from "./path";
import type { NoticeList } from "../types/api";

export const noticesApi = {
  list: (options?: RequestOptions) => api.get<NoticeList>("/notices", options),
  /** This notice and every older one count as read. */
  markSeen: (id: string) => api.post<void>(`/notices/${pathSegment(id)}/seen`),
};
