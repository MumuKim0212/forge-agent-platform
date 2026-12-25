import { useId } from "react";

import type { DailyBucket } from "../../types/api";
import { Table } from "../../components/ui/Table";
import { CHART, DASHBOARD_WORDING, chartGeometry, chartSummary, dailyRows } from "./costDashboard";

/** The strip above the plot that the hovered day's figures are written in. */
const READOUT_HEIGHT = 20;

// Failed spend is the point of the split, so it alone carries a colour; the rest is the steel context.
const FAILED_FILL = "fill-danger dark:fill-rose-500";
const OTHER_FILL = "fill-slate-500 dark:fill-slate-400";
const AXIS_TEXT = "fill-slate-500 text-[11px] tabular-nums dark:fill-slate-400";

/** A bar grows from the baseline, so only its far end is rounded. */
function barPath(x: number, y: number, width: number, height: number): string {
  const r = Math.min(3, height);
  return `M${x} ${y + height}V${y + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${y + height}Z`;
}

/**
 * Daily spend as an inline SVG, with
 * the same figures in a table directly under it. No chart library: the bars are plain
 * shapes whose geometry comes from `chartGeometry`.
 *
 * Each bar is split in two: the spend of FAILED builds at the bottom (rose) and the
 * rest above it (steel), so money that went to failures is visible in the day it was
 * spent. The legend names both colours, and the table gives the failed part as a number,
 * so colour is never the only carrier.
 *
 * The SVG is one image to assistive technology (`role="img"`, named and described); the
 * table is how those figures are read without seeing it. Hovering a day writes its figures above
 * the plot: CSS alone, and nothing the table does not say. On a narrow screen the chart scrolls
 * sideways in its own box, as a wide table does, so its text keeps a readable size.
 */
export function DailySpendChart({ days }: { days: DailyBucket[] }) {
  const id = useId();
  const titleId = `${id}-title`;
  const descId = `${id}-desc`;
  const geometry = chartGeometry(days);
  const rows = dailyRows(days);
  const plotRight = CHART.width - CHART.right;

  return (
    <div className="[--inset:0px]">
      <div className="overflow-x-auto">
        <svg
          viewBox={`0 ${-READOUT_HEIGHT} ${CHART.width} ${CHART.height + READOUT_HEIGHT}`}
          role="img"
          aria-labelledby={titleId}
          aria-describedby={descId}
          className="h-auto w-full min-w-[34rem]"
        >
          <title id={titleId}>{DASHBOARD_WORDING.dailyTitle}</title>
          <desc id={descId}>{chartSummary(days)}</desc>

          {geometry.ticks.map((tick, index) => (
            <g key={tick.label}>
              <line
                x1={CHART.left}
                x2={plotRight}
                y1={tick.y}
                y2={tick.y}
                className={
                  index === 0 ? "stroke-slate-300 dark:stroke-slate-600" : "stroke-slate-200 dark:stroke-slate-800"
                }
                strokeWidth={1}
              />
              <text x={CHART.left - 8} y={tick.y + 4} textAnchor="end" className={AXIS_TEXT}>
                {tick.label}
              </text>
            </g>
          ))}

          {geometry.bars.map((bar, index) => {
            const row = rows[index];
            const slot = bar.width / CHART.barFill;
            const split = bar.failedHeight > 0 && bar.otherHeight > 0;
            return (
              <g key={bar.day} className="group">
                {/* The whole day is the hover target, not just its painted bar. */}
                <rect
                  x={bar.x - (slot - bar.width) / 2}
                  y={CHART.top}
                  width={slot}
                  height={geometry.baselineY - CHART.top}
                  className="fill-transparent group-hover:fill-slate-500/10"
                />
                {bar.otherHeight > 0 && (
                  // Two units short where it stands on the failed part: the gap is what parts them.
                  <path
                    d={barPath(bar.x, bar.otherY, bar.width, Math.max(bar.otherHeight - (split ? 2 : 0), 1))}
                    className={OTHER_FILL}
                  />
                )}
                {split && (
                  <rect x={bar.x} y={bar.failedY} width={bar.width} height={bar.failedHeight} className={FAILED_FILL} />
                )}
                {bar.failedHeight > 0 && !split && (
                  <path d={barPath(bar.x, bar.failedY, bar.width, bar.failedHeight)} className={FAILED_FILL} />
                )}
                {bar.hasUnmeasured && (
                  <circle cx={bar.x + bar.width / 2} cy={geometry.baselineY + 6} r={2.5} className="fill-caution" />
                )}
                {bar.showLabel && (
                  <text x={bar.x + bar.width / 2} y={geometry.baselineY + 22} textAnchor="middle" className={AXIS_TEXT}>
                    {bar.label}
                  </text>
                )}
                <text
                  x={plotRight}
                  y={-6}
                  textAnchor="end"
                  className="fill-slate-900 text-[12px] font-medium opacity-0 group-hover:opacity-100 dark:fill-slate-100"
                >
                  {`${row.shortLabel} · ${row.spend}${row.failedSpend === null ? "" : ` · 실패 ${row.failedSpend}`}`}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-xs bg-slate-500 dark:bg-slate-400" />
          {DASHBOARD_WORDING.otherLegend}
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-xs bg-danger dark:bg-rose-500" />
          {DASHBOARD_WORDING.failedLegend}
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-caution" />
          {DASHBOARD_WORDING.unmeasuredMarker}
        </li>
      </ul>

      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-medium text-slate-700 dark:text-slate-200">{DASHBOARD_WORDING.tableToggle}</summary>
        <Table className="mt-2">
          <caption className="sr-only">{DASHBOARD_WORDING.dailyTitle}</caption>
          <Table.Head>
            <Table.Row>
              <Table.HeaderCell scope="col">날짜</Table.HeaderCell>
              <Table.HeaderCell scope="col">지출</Table.HeaderCell>
              <Table.HeaderCell scope="col">그중 실패한 빌드</Table.HeaderCell>
              <Table.HeaderCell scope="col">빌드</Table.HeaderCell>
            </Table.Row>
          </Table.Head>
          <Table.Body>
            {rows.map((row) => (
              <Table.Row key={row.day}>
                <Table.Cell>{row.day}</Table.Cell>
                <Table.Cell>{row.spend}</Table.Cell>
                <Table.Cell>{row.failedSpend ?? "—"}</Table.Cell>
                <Table.Cell>{row.builds}</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </details>
    </div>
  );
}
