import type { HTMLAttributes, ReactNode } from "react";

import { cx } from "./cx";

export type StatTileTone = "neutral" | "success" | "danger" | "warning" | "accent";

/** `compact` is the page-header strip: the value reads as a line of text, not a headline number. */
export type StatTileSize = "default" | "compact";

export interface StatTileProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  /** Colours the value only — the tile's own card surface stays neutral so
   * a row of tiles reads as one group, not a row of alerts. */
  tone?: StatTileTone;
  size?: StatTileSize;
}

const VALUE_TONE_CLASSES: Record<StatTileTone, string> = {
  neutral: "text-slate-900 dark:text-white",
  success: "text-emerald-700 dark:text-emerald-400",
  danger: "text-danger dark:text-rose-400",
  warning: "text-amber-700 dark:text-amber-400",
  accent: "text-accent",
};

/**
 * One label/value/note cell of a `StatGroup`. It has no border of its own: the group is one surface
 * divided by hairlines, not a row of separate cards.
 * Carries no role/status/ownership logic: `tone` is a colour choice a
 * caller makes, the same shape as `Badge`'s `tone`.
 */
export function StatTile({ label, value, note, tone = "neutral", size = "default", className, ...rest }: StatTileProps) {
  const compact = size === "compact";
  return (
    <div
      className={cx(
        "min-w-0 bg-white dark:bg-slate-900",
        "px-5",
        compact ? "py-3" : "py-4",
        className,
      )}
      {...rest}
    >
      <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
      <div className={cx(compact ? "mt-1 text-sm font-semibold" : "mt-1.5 text-2xl font-semibold tracking-tight", VALUE_TONE_CLASSES[tone])}>
        {value}
      </div>
      {note && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{note}</div>}
    </div>
  );
}

/** The surface a row of `StatTile`s sits on. The caller gives the columns; the one-pixel gaps show the
 * group's own colour, so the hairlines stay right however the cells wrap. */
export function StatGroup({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cx(
        "grid gap-px overflow-hidden rounded-card border border-slate-200 bg-slate-200 shadow-card",
        "dark:border-slate-800 dark:bg-slate-800",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
