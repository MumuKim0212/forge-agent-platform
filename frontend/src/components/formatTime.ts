/**
 * Times as every screen shows them: the viewer's own time zone, to the minute, on a 24-hour clock.
 * A value that is not a time is shown as it came (`Intl` would throw on it and take the page down).
 */
const PARTS = { year: "numeric", month: "numeric", day: "numeric" } as const;
const DATE = new Intl.DateTimeFormat("ko-KR", PARTS);
const DATE_TIME = new Intl.DateTimeFormat("ko-KR", { ...PARTS, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const TIME = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function format(formatter: Intl.DateTimeFormat, iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : formatter.format(date);
}

/** `2026. 12. 22. 14:43` */
export const formatDateTime = (iso: string): string => format(DATE_TIME, iso);

/** `2026. 12. 22.` */
export const formatDate = (iso: string): string => format(DATE, iso);

/** `14:43`, for a row whose date is already said above it. */
export const formatTime = (iso: string): string => format(TIME, iso);
