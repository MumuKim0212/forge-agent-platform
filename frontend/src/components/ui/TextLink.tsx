import type { ReactNode } from "react";
import { Link, type LinkProps } from "react-router-dom";

import { cx } from "./cx";
import { FOCUS_RING } from "./focusRing";

/**
 * The look of a link: the ink of the text around it, told apart by a thin underline that darkens on
 * hover, and the same focus ring the navigation and the buttons use.
 *
 * Exported as a function as well as a component so an external `<a href>` (it cannot be a router
 * `Link`) draws from the same string.
 */
export function linkClassName(className?: string): string {
  return cx(
    "rounded-sm font-medium text-accent underline decoration-slate-300 decoration-1 underline-offset-4 hover:decoration-current dark:decoration-slate-600",
    FOCUS_RING,
    className,
  );
}

export interface TextLinkProps extends Omit<LinkProps, "className"> {
  className?: string;
  children: ReactNode;
}

/** A router link drawn as `linkClassName`. Carries no role/status/ownership knowledge: a caller
 * decides whether to render it at all. */
export function TextLink({ className, children, ...rest }: TextLinkProps) {
  return (
    <Link className={linkClassName(className)} {...rest}>
      {children}
    </Link>
  );
}
