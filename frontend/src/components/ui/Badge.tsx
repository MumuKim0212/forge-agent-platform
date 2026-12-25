import type { HTMLAttributes, ReactNode } from "react";

import { cx } from "./cx";

export type BadgeTone = "neutral" | "success" | "danger" | "warning" | "accent";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  /** Let a long note wrap onto several lines: drops the no-wrap rule and swaps the
   * pill for a rounded box (a pill that wraps looks broken). Default is the one-line pill. */
  wrap?: boolean;
  children: ReactNode;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  // A wash, not a fixed grey, so the pill still shows on a selected (tinted) row.
  neutral: "bg-slate-900/7 text-slate-700 dark:bg-white/10 dark:text-slate-200",
  success: "bg-success-subtle text-success-strong dark:bg-emerald-950 dark:text-emerald-300",
  danger: "bg-danger-subtle text-danger-strong dark:bg-rose-950 dark:text-rose-300",
  warning: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  accent: "bg-accent text-on-accent",
};

/**
 * The tinted pill for a rating or a flag (a risk tier, a decision, a role). A status is a dot beside
 * its word instead (`StatusBadge.tsx`).
 * Takes a `tone`, never a status or role value — the callers decide which tone a given value maps to,
 * keeping that knowledge where it lives today.
 */
export function Badge({ tone = "neutral", wrap = false, className, children, ...rest }: BadgeProps) {
  return (
    <span
      className={cx(
        "inline-flex items-center px-2 py-0.5 text-xs font-medium",
        wrap ? "rounded-control" : "whitespace-nowrap rounded-full",
        TONE_CLASSES[tone],
        className,
      )}
      {...rest}
    >
      {children}
    </span>
  );
}
