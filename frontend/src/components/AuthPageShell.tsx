import type { ReactNode } from "react";

import { BrandMark } from "./BrandMark";
import { PipelineSteps } from "./Pipeline";

/**
 * The shared shell for the two routes that render outside `Layout` (`/login`, `/signup`): what the
 * product is and how a request travels on the dark side, the form on the other. On a narrow screen the
 * dark side is a short block above the form, without the stage list.
 *
 * Not a `components/ui/` primitive: it is one page-composition shape
 * specific to these two unauthenticated routes, not a generic building
 * block another screen reaches for.
 */
export function AuthPageShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <header data-theme="dark" className="flex flex-col bg-rail px-5 py-6 text-slate-100 md:px-12 md:py-10">
        <BrandMark />
        <div className="mt-6 md:my-auto md:max-w-md md:py-10">
          <h1 className="text-xl font-semibold leading-snug tracking-tight text-white md:text-[1.75rem]">
            {/* Each phrase moves to the next line whole where it does not fit. */}
            <span className="inline-block">말로 요청하면</span>{" "}
            <span className="inline-block">실제로 운영되는 사내 서비스가 됩니다</span>
          </h1>
          <PipelineSteps className="mt-10 hidden md:block" />
        </div>
      </header>
      <main className="flex flex-1 justify-center px-5 py-10 md:items-center md:px-12">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
