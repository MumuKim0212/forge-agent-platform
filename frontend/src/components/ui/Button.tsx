import type { ButtonHTMLAttributes, ReactNode } from "react";

import { cx } from "./cx";
import { FOCUS_RING_DANGER_OFFSET, FOCUS_RING_OFFSET } from "./focusRing";

/**
 * The one button shape the app renders from.
 * Four variants match the mockups' vocabulary; `disabled` and `busy` are the
 * two states T2 named as undrawn anywhere in either mockup file.
 *
 * Carries no business logic (c4): a caller decides variant, disabled-ness,
 * and busy-ness. The busy *label* text stays the caller's — several of these
 * strings are contracts, not copy (T1) — this primitive only supplies the
 * spinner and the disabled-while-busy behaviour, never the words.
 */
export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

/** `sm` is for a control inside a table row or the shell's rail. */
export type ButtonSize = "md" | "sm";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** True while the action this button starts is in flight. Implies
   * `disabled` (a busy button must not be re-triggered) and renders a
   * spinner beside whatever `children` the caller passed — the caller is
   * still the one deciding whether the label text itself changes. */
  busy?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "border-transparent bg-accent text-on-accent hover:bg-accent-hover disabled:bg-accent/45",
  secondary:
    "bg-white text-slate-700 border-slate-300 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600 dark:hover:bg-slate-700 disabled:opacity-50",
  // Outlined, not filled: a destructive action is offered, never the most prominent thing on the page.
  danger:
    "border-danger/40 bg-white text-danger-strong hover:bg-danger-subtle/60 dark:border-rose-800 dark:bg-transparent dark:text-rose-300 dark:hover:bg-rose-950/50 disabled:opacity-50",
  ghost:
    "border-transparent bg-transparent text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 disabled:opacity-50",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  md: "px-3.5 py-2 text-sm",
  sm: "px-2.5 py-1.5 text-[13px]",
};

/**
 * The class string of a button, for the one other element that must look like one: a link that
 * navigates (`ButtonLink`). Kept here so both render from the same variant table.
 */
export function buttonClassName(variant: ButtonVariant = "primary", className?: string, size: ButtonSize = "md"): string {
  return cx(
    "inline-flex items-center justify-center gap-2 rounded-control border font-medium",
    SIZE_CLASSES[size],
    variant !== "ghost" && "shadow-control",
    "transition-colors active:translate-y-px",
    variant === "danger" ? FOCUS_RING_DANGER_OFFSET : FOCUS_RING_OFFSET,
    "disabled:translate-y-0 disabled:cursor-not-allowed disabled:shadow-none",
    VARIANT_CLASSES[variant],
    className,
  );
}

export function Button({
  variant = "primary",
  size = "md",
  busy = false,
  disabled,
  className,
  children,
  type,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type ?? "button"}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={buttonClassName(variant, className, size)}
      {...rest}
    >
      {busy && (
        <span
          aria-hidden="true"
          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      )}
      {children}
    </button>
  );
}
