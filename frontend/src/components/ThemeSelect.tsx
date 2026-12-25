import { useState } from "react";

import { keep } from "../browserStorage";
import { FOCUS_RING } from "./ui/focusRing";

/**
 * The theme a person chooses for this browser: `data-theme` on the document, which `styles/app.css` reads.
 * Without it the operating system decides. `index.html` puts a kept choice back when a page opens, before the
 * first paint.
 *
 * On the rail only, so it is drawn for a dark surface and as quietly as the buttons beside it.
 */
export function ThemeSelect() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? "system");

  function choose(chosen: string) {
    setTheme(chosen);
    if (chosen === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = chosen;
    keep("forge.theme", chosen === "system" ? null : chosen);
  }

  return (
    <select
      aria-label="화면 테마"
      value={theme}
      onChange={(e) => choose(e.target.value)}
      className={
        "-ml-2 appearance-none rounded-control bg-rail bg-(image:--select-chevron) bg-[position:right_0.25rem_center] " +
        "bg-no-repeat py-1.5 pr-6 pl-2 text-[13px] font-medium text-slate-300 transition-colors hover:bg-slate-800 " +
        FOCUS_RING
      }
    >
      <option value="system">시스템 테마</option>
      <option value="light">라이트 테마</option>
      <option value="dark">다크 테마</option>
    </select>
  );
}
