import { formatDate } from "./formatTime";
import { newestBuildProgress, PIPELINE_STAGES, type StageState } from "./pipelineStages";
import { cx } from "./ui/cx";
import { Icon } from "./ui/Icon";
import type { TimelineEntry } from "../types/api";

/** The six stages and what happens at each, for someone who has not sent a request yet. */
export function PipelineSteps({ className }: { className?: string }) {
  return (
    <ol className={cx("space-y-4", className)}>
      {PIPELINE_STAGES.map((stage) => (
        <li key={stage.id} className="flex gap-3">
          <Icon name={stage.id} className="mt-px h-[1.125rem] w-[1.125rem] text-slate-400" />
          <div className="min-w-0 text-sm">
            <p className="font-medium text-slate-900 dark:text-slate-100">{stage.label}</p>
            <p className="mt-0.5 text-pretty text-slate-500 dark:text-slate-400">{stage.does}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

const BAR_CLASSES: Record<StageState, string> = {
  done: "bg-slate-700 dark:bg-slate-300",
  live: "bg-ember animate-pulse",
  waiting: "bg-caution",
  failed: "bg-danger",
  idle: "bg-slate-200 dark:bg-slate-800",
};

const TEXT_CLASSES: Record<StageState, string> = {
  done: "text-slate-600 dark:text-slate-300",
  live: "text-ember-strong",
  waiting: "text-amber-800 dark:text-amber-300",
  failed: "text-danger-strong dark:text-rose-300",
  idle: "text-slate-500 dark:text-slate-400",
};

/**
 * How far the project's newest build has come, as one bar of six pieces: a piece fills when its stage
 * has a record, and the one being worked on glows. Each piece has its state in words, so the bar's
 * colours repeat what the text says. On a narrow screen the bar stands upright.
 */
export function PipelineProgress({ entries, className }: { entries: TimelineEntry[]; className?: string }) {
  const stages = newestBuildProgress(entries);
  if (stages === null) return null;
  return (
    <section aria-labelledby="pipeline-title" className={className}>
      <h2 id="pipeline-title" className="text-sm font-medium text-slate-500 dark:text-slate-400">
        가장 최근 빌드의 진행
      </h2>
      <ol className="mt-3 grid gap-x-1 gap-y-1 sm:grid-cols-6">
        {stages.map((stage) => (
          <li
            key={stage.id}
            aria-current={stage.state === "live" || stage.state === "waiting" ? "step" : undefined}
            className="flex gap-3 text-sm sm:block"
          >
            <span aria-hidden="true" className={cx("w-1.5 rounded-[2px] sm:block sm:h-1.5 sm:w-auto", BAR_CLASSES[stage.state])} />
            <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 py-1.5 sm:block sm:py-0 sm:pt-2.5">
              <p
                className={cx(
                  "w-20 font-medium sm:w-auto",
                  stage.state === "idle" ? "text-slate-500 dark:text-slate-400" : "text-slate-900 dark:text-slate-100",
                )}
              >
                {stage.label}
              </p>
              <p className={cx("sm:mt-0.5", TEXT_CLASSES[stage.state])}>{stage.text}</p>
              {stage.at !== null && (
                <p className="ml-auto text-xs tabular-nums text-slate-500 sm:mt-0.5 dark:text-slate-400">
                  {formatDate(stage.at)}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
