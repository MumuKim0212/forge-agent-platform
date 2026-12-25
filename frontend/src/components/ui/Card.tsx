import type { HTMLAttributes, ReactNode } from "react";

import { cx } from "./cx";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

/** The bordered surface a panel, a table or a form sits on. No variant prop: there is one card shape
 * in both themes. A card does not lie on another card: sections inside one are divided by a hairline. */
export function Card({ className, children, ...rest }: CardProps) {
  return (
    <div
      className={cx(
        "rounded-card border border-slate-200 bg-white shadow-card",
        "dark:border-slate-800 dark:bg-slate-900",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
