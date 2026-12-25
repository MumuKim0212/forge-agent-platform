import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";

import { noticesApi } from "../api/notices";
import { formatDateTime } from "../components/formatTime";
import type { ShellContext } from "../components/Layout";
import { Alert, Badge, Button, Card, EmptyState, Icon, Skeleton, TextLink } from "../components/ui";
import { visibleControls } from "../components/ui/visibleControls";
import { noticeDisplay, type NoticeDisplay } from "./noticeDisplay";

const ICON_CLASSES: Record<NoticeDisplay["icon"], string> = {
  success: "text-success",
  error: "text-danger",
  info: "text-slate-500 dark:text-slate-400",
};

/** `/notices`. The list is the shell's own (`Layout`), so the page and the count in the menu agree. */
export function NoticesPage() {
  const { notices } = useOutletContext<ShellContext>();
  const { data, reload } = notices;
  // What was unread when it was shown. It stays marked until the reader leaves the page.
  const [arrived, setArrived] = useState<ReadonlySet<string>>(new Set());

  // Shown is read, once the tab is in front. A mark that fails is tried again with the next read.
  useEffect(() => {
    if (data === null || data.unread === 0) return undefined;
    const [newest] = data.items;

    async function markSeen() {
      if (document.visibilityState !== "visible") return;
      try {
        await noticesApi.markSeen(newest.id);
      } catch {
        return;
      }
      await reload({ background: true });
    }

    setArrived((known) => new Set([...known, ...data!.items.filter((notice) => notice.unread).map((notice) => notice.id)]));
    void markSeen();
    document.addEventListener("visibilitychange", markSeen);
    return () => document.removeEventListener("visibilitychange", markSeen);
  }, [data, reload]);

  return (
    <>
      <p className="mb-5 text-sm text-slate-600 dark:text-slate-300">
        내가 요청한 빌드가 끝나거나 요청이 승인·반려되면 알립니다. 지난 기록은 각 프로젝트의 타임라인에 남아 있습니다.
      </p>
      {notices.error !== null && (
        <Alert variant="error" live={!notices.errorIsBackground} className="mb-5">
          {notices.error}{" "}
          <Button variant="secondary" size="sm" onClick={() => void reload({ keepData: true })}>
            다시 시도
          </Button>
        </Alert>
      )}
      {data === null ? (
        notices.loading && <Skeleton label="알림을 불러오는 중" />
      ) : data.items.length === 0 ? (
        <EmptyState title="아직 알림이 없습니다" />
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.items.map((notice) => {
              const { text, icon } = noticeDisplay(notice);
              return (
                // The whole row leads to the project; the link is its name.
                <li
                  key={notice.id}
                  className="relative flex gap-3 px-5 py-4 text-sm transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                >
                  <Icon name={icon} className={`mt-0.5 h-4 w-4 ${ICON_CLASSES[icon]}`} />
                  <div className="min-w-0 flex-1 space-y-1 sm:flex sm:justify-between sm:gap-3 sm:space-y-0">
                    <div className="min-w-0 space-y-1">
                      <p className="font-medium">
                        {text}
                        {arrived.has(notice.id) && <Badge className="ml-2">새 알림</Badge>}
                      </p>
                      <TextLink to={`/projects/${notice.project_id}`} className="after:absolute after:inset-0">
                        {visibleControls(notice.project_name)}
                      </TextLink>
                    </div>
                    <time dateTime={notice.at} className="block shrink-0 text-[13px] tabular-nums text-slate-500 dark:text-slate-400">
                      {formatDateTime(notice.at)}
                    </time>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </>
  );
}
