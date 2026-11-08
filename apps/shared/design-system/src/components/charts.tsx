"use client";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { cx } from "./utils";
import { Button } from "./button";
import { Icon } from "./icons";
import { Toggle } from "./ui/toggle";

/** Categorical slot from the FutxPerform chart theme (`--chart-1` … `--chart-4`), or the neutral comparison series. */
export type ChartTone = 1 | 2 | 3 | 4 | "muted";
export type ChartSeries = { label: string; values: readonly number[]; tone: ChartTone };
export type ChartSegment = { label: string; value: number; tone: ChartTone };
export type ChartTable = { caption: string; columns: readonly string[]; rows: readonly (readonly (string | number)[])[] };

const toneColor = (tone: ChartTone) => `var(--chart-${tone})`;
export const formatNumber = (value: number) => value.toLocaleString("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
export const formatCompact = (value: number) => compact.format(value);

/** Rounded axis maximum and evenly spaced ticks (1, 2 or 5 × 10ⁿ steps). */
export function niceTicks(max: number, count = 4): number[] {
  const raw = Math.max(1, max) / count;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map(factor => factor * magnitude).find(candidate => candidate >= raw) ?? magnitude * 10;
  return Array.from({ length: count + 1 }, (_, index) => index * step);
}

/** Measures an element so SVG text keeps its real size at every width. */
function useWidth<T extends HTMLElement>(fallback = 640) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setWidth(Math.max(240, Math.round(element.clientWidth)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Keyboard model shared by the category charts: arrows step, Home and End jump, Escape clears. */
export function nextActive(current: number | null, key: string, length: number): number | null | undefined {
  if (!length) return undefined;
  if (key === "Escape") return null;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  if (key === "ArrowRight") return current === null ? 0 : Math.min(length - 1, current + 1);
  if (key === "ArrowLeft") return current === null ? length - 1 : Math.max(0, current - 1);
  return undefined;
}

/** Non-data states for a chart. `loading` shows a placeholder, `empty` says there is nothing to plot, `error` offers a retry. */
export type ChartState = { kind: "loading" } | { kind: "empty"; message?: string } | { kind: "error"; message?: string; onRetry?: () => void };

function ChartStatus({ state, title }: { state: ChartState; title: string }) {
  if (state.kind === "loading") {
    return <div className="ds-chart__status" role="status" aria-busy="true"><span className="ds-chart__skeleton" aria-hidden="true" /><span>Loading {title.toLowerCase()}…</span></div>;
  }
  if (state.kind === "empty") {
    return <div className="ds-chart__status" role="status"><Icon name="chart-line" size={24} /><strong>No data for this period</strong><span>{state.message ?? "Nothing to plot yet. Try another range."}</span></div>;
  }
  return (
    <div className="ds-chart__status is-error" role="alert"><Icon name="warning" size={24} /><strong>{title} could not load</strong><span>{state.message ?? "Check the connection and try again."}</span>
      {state.onRetry && <Button variant="secondary" size="small" onClick={state.onRetry}>Try again</Button>}</div>
  );
}

/** Figure frame: title, optional description, legend, and a switch to a table of the same data. With `state`, shows a loading, empty or error status instead of the chart. */
export function ChartFigure({ title, description, legend, table, children, footer, state }: {
  title: string; description?: string; legend?: ReactNode; table: ChartTable; children: ReactNode; footer?: ReactNode; state?: ChartState;
}) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const descriptionId = `${title.replace(/\W+/g, "-").toLowerCase()}-desc`;
  return (
    <figure className="ds-chart" aria-describedby={description ? descriptionId : undefined}>
      <figcaption className="ds-chart__head">
        <div>
          <h2>{title}</h2>
          {description && <p id={descriptionId}>{description}</p>}
        </div>
        {!state && <Toggle className="ds-chart__toggle" pressed={view === "table"} onPressedChange={pressed => setView(pressed ? "table" : "chart")}>
          {view === "table" ? "Show chart" : "Show as table"}
        </Toggle>}
      </figcaption>
      {legend && view === "chart" && !state && <div className="ds-chart__legend">{legend}</div>}
      {state ? <ChartStatus state={state} title={title} /> : view === "chart" ? children : <ChartDataTable table={table} />}
      {footer}
    </figure>
  );
}

function ChartDataTable({ table }: { table: ChartTable }) {
  return (
    <div className="ds-chart__table-wrap">
      <table className="ds-chart__table">
        <caption>{table.caption}</caption>
        <thead><tr>{table.columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{table.rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => cellIndex === 0 ? <th key={cellIndex} scope="row">{cell}</th> : <td key={cellIndex}>{typeof cell === "number" ? formatNumber(cell) : cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** Colour key. Always shown for two or more series so identity is never colour alone. */
export function ChartLegend({ items }: { items: readonly { label: string; tone: ChartTone; dashed?: boolean }[] }) {
  return (
    <ul className="ds-chart__keys" aria-label="Legend">
      {items.map(item => (
        <li key={item.label}><span className={cx("ds-chart__swatch", item.dashed && "is-dashed")} data-tone={item.tone} aria-hidden="true" />{item.label}</li>
      ))}
    </ul>
  );
}

/** Tooltip beside the active point (right of it in the left half of the plot, left of it in the right half), so it never covers the point. */
function ChartTooltip({ x, width, top, title, rows }: { x: number; width: number; top: number; title: string; rows: { label: string; value: string; tone: ChartTone }[] }) {
  const onRight = x < width / 2;
  return (
    <div className="ds-chart__tooltip" style={{ left: onRight ? x + 14 : x - 14, top, transform: onRight ? "none" : "translate(-100%, 0)" }} role="status" aria-live="polite">
      <strong>{title}</strong>
      {rows.map(row => (
        <span key={row.label}><i style={{ background: toneColor(row.tone) }} aria-hidden="true" />{row.label} <b>{row.value}</b></span>
      ))}
    </div>
  );
}

const PAD = { top: 16, right: 12, bottom: 30, left: 48 };

/** Line chart with one or more series, a crosshair and a tooltip. Arrow keys move through categories when focused. */
export function LineChart({ title, description, state, categories, series, height = 260, valueFormat = formatCompact, tooltipValue = formatNumber }: {
  title: string; state?: ChartState; description?: string; categories: readonly string[]; series: readonly ChartSeries[]; height?: number;
  valueFormat?: (value: number) => string; tooltipValue?: (value: number) => string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...series.flatMap(item => item.values));
  const ticks = niceTicks(max), top = ticks[ticks.length - 1];
  const plotW = width - PAD.left - PAD.right, plotH = height - PAD.top - PAD.bottom;
  const x = (index: number) => PAD.left + (categories.length > 1 ? (index * plotW) / (categories.length - 1) : plotW / 2);
  const y = (value: number) => PAD.top + plotH - (value / top) * plotH;
  const labelEvery = Math.max(1, Math.ceil(44 / Math.max(1, plotW / Math.max(1, categories.length - 1))));
  const legend = series.length > 1 ? <ChartLegend items={series.map(item => ({ label: item.label, tone: item.tone, dashed: item.tone === "muted" }))} /> : undefined;
  const summary = series.map(item => `${item.label} ${item.values.map((value, index) => `${categories[index]} ${tooltipValue(value)}`).join(", ")}`).join(". ");
  return (
    <ChartFigure state={state} title={title} description={description} legend={legend} table={{ caption: title, columns: ["Period", ...series.map(item => item.label)], rows: categories.map((category, index) => [category, ...series.map(item => item.values[index] ?? 0)]) }}>
      <div ref={ref} className="ds-chart__plot" tabIndex={0} role="group" aria-label={`${title}. ${summary}. Use the arrow keys to read each point.`}
        onKeyDown={event => { const next = nextActive(active, event.key, categories.length); if (next !== undefined) { event.preventDefault(); setActive(next); } }}
        onBlur={() => setActive(null)}>
        <svg width={width} height={height} aria-hidden="true" focusable="false">
          {ticks.map(tick => (
            <g key={tick}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} className="ds-chart__grid" />
              <text x={PAD.left - 10} y={y(tick)} dy="0.32em" textAnchor="end" className="ds-chart__axis">{valueFormat(tick)}</text>
            </g>
          ))}
          {categories.map((category, index) => index % labelEvery === 0 && (
            <text key={category} x={x(index)} y={height - 8} textAnchor="middle" className="ds-chart__axis">{category}</text>
          ))}
          {active !== null && <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + plotH} className="ds-chart__crosshair" />}
          {series.map(item => (
            <g key={item.label}>
              <path d={item.values.map((value, index) => `${index ? "L" : "M"}${x(index)},${y(value)}`).join(" ")} fill="none" stroke={toneColor(item.tone)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={item.tone === "muted" ? "5 4" : undefined} />
              {active !== null && item.values[active] !== undefined && <circle cx={x(active)} cy={y(item.values[active])} r={4.5} fill="var(--surface)" stroke={toneColor(item.tone)} strokeWidth={2} />}
            </g>
          ))}
          {categories.map((category, index) => (
            <rect key={category} x={x(index) - plotW / (2 * Math.max(1, categories.length - 1))} y={PAD.top} width={plotW / Math.max(1, categories.length - 1)} height={plotH} fill="transparent"
              onPointerEnter={() => setActive(index)} onPointerLeave={() => setActive(null)} />
          ))}
        </svg>
        {active !== null && (
          <ChartTooltip x={x(active)} width={width} top={PAD.top} title={categories[active]}
            rows={series.map(item => ({ label: item.label, value: tooltipValue(item.values[active] ?? 0), tone: item.tone }))} />
        )}
      </div>
    </ChartFigure>
  );
}

/** Vertical bars, grouped or stacked. One series is a single bar per category; `highlight` pre-selects a bar. */
export function BarChart({ title, description, state, categories, series, stacked = false, height = 240, highlight, valueFormat = formatCompact, tooltipValue = formatNumber }: {
  title: string; state?: ChartState; description?: string; categories: readonly string[]; series: readonly ChartSeries[]; stacked?: boolean; height?: number; highlight?: number;
  valueFormat?: (value: number) => string; tooltipValue?: (value: number) => string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const totals = categories.map((_, index) => stacked ? series.reduce((sum, item) => sum + (item.values[index] ?? 0), 0) : Math.max(0, ...series.map(item => item.values[index] ?? 0)));
  const ticks = niceTicks(Math.max(1, ...totals)), top = ticks[ticks.length - 1];
  const plotW = width - PAD.left - PAD.right, plotH = height - PAD.top - PAD.bottom;
  const slot = plotW / Math.max(1, categories.length);
  const groupW = Math.min(44, slot * 0.62);
  // Labels that would overlap are thinned: every Nth category keeps a label.
  const labelEvery = Math.max(1, Math.ceil(36 / Math.max(1, slot)));
  const y = (value: number) => PAD.top + plotH - (value / top) * plotH;
  const shown = active ?? highlight ?? null;
  const legend = series.length > 1 ? <ChartLegend items={series.map(item => ({ label: item.label, tone: item.tone, dashed: item.tone === "muted" }))} /> : undefined;
  const summary = categories.map((category, index) => `${category} ${series.map(item => `${item.label} ${tooltipValue(item.values[index] ?? 0)}`).join(", ")}`).join(". ");
  return (
    <ChartFigure state={state} title={title} description={description} legend={legend} table={{ caption: title, columns: ["Period", ...series.map(item => item.label)], rows: categories.map((category, index) => [category, ...series.map(item => item.values[index] ?? 0)]) }}>
      <div ref={ref} className="ds-chart__plot" tabIndex={0} role="group" aria-label={`${title}. ${summary}. Use the arrow keys to read each bar.`}
        onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => { const next = nextActive(active, event.key, categories.length); if (next !== undefined) { event.preventDefault(); setActive(next); } }}
        onBlur={() => setActive(null)}>
        <svg width={width} height={height} aria-hidden="true" focusable="false">
          {ticks.map(tick => (
            <g key={tick}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} className="ds-chart__grid" />
              <text x={PAD.left - 10} y={y(tick)} dy="0.32em" textAnchor="end" className="ds-chart__axis">{valueFormat(tick)}</text>
            </g>
          ))}
          {categories.map((category, index) => {
            const centre = PAD.left + slot * index + slot / 2;
            let base = 0;
            return (
              <g key={category} className={cx("ds-chart__bar-group", shown === index && "is-active")} onPointerEnter={() => setActive(index)} onPointerLeave={() => setActive(null)}>
                <rect x={PAD.left + slot * index} y={PAD.top} width={slot} height={plotH} fill="transparent" />
                {series.map((item, seriesIndex) => {
                  const value = item.values[index] ?? 0;
                  if (value <= 0) return null;
                  const isTop = stacked ? seriesIndex === series.length - 1 || series.slice(seriesIndex + 1).every(next => !(next.values[index] > 0)) : true;
                  const barW = stacked ? groupW : groupW / series.length - 2;
                  const barX = stacked ? centre - groupW / 2 : centre - groupW / 2 + seriesIndex * (groupW / series.length);
                  const from = stacked ? base : 0;
                  const top1 = y(from + value), bottom = y(from);
                  const gap = stacked && from > 0 ? 2 : 0;
                  const h = Math.max(1, bottom - top1 - gap);
                  const r = Math.min(4, h / 2, barW / 2);
                  if (stacked) base += value;
                  const d = isTop
                    ? `M${barX},${bottom - gap}V${top1 + r}Q${barX},${top1} ${barX + r},${top1}H${barX + barW - r}Q${barX + barW},${top1} ${barX + barW},${top1 + r}V${bottom - gap}Z`
                    : `M${barX},${bottom - gap}V${top1}H${barX + barW}V${bottom - gap}Z`;
                  return <path key={item.label} d={d} fill={toneColor(item.tone)} className="ds-chart__bar" data-tone={item.tone} />;
                })}
                {index % labelEvery === 0 && <text x={centre} y={height - 8} textAnchor="middle" className="ds-chart__axis">{category}</text>}
              </g>
            );
          })}
        </svg>
        {shown !== null && (
          <ChartTooltip x={PAD.left + slot * shown + slot / 2} width={width} top={PAD.top}
            title={categories[shown]} rows={series.map(item => ({ label: item.label, value: tooltipValue(item.values[shown] ?? 0), tone: item.tone }))} />
        )}
      </div>
    </ChartFigure>
  );
}

/** Donut of shares. The legend is the interactive list: hovering or focusing a row lights its segment. */
export function DonutChart({ title, description, state, segments, centerLabel, centerValue, size = 180, valueFormat = formatNumber }: {
  title: string; state?: ChartState; description?: string; segments: readonly ChartSegment[]; centerLabel?: string; centerValue?: string; size?: number;
  valueFormat?: (value: number) => string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const total = segments.reduce((sum, item) => sum + item.value, 0) || 1;
  const radius = (size - 28) / 2, circumference = 2 * Math.PI * radius, stroke = 22, gap = 2;
  let offset = 0;
  const arcs = segments.map(segment => {
    const length = (segment.value / total) * circumference;
    const arc = { length, offset };
    offset += length;
    return arc;
  });
  const shareOf = (value: number) => `${((value / total) * 100).toFixed(1)}%`;
  const summary = segments.map(item => `${item.label} ${valueFormat(item.value)}, ${shareOf(item.value)}`).join("; ");
  const focused = active !== null ? segments[active] : null;
  return (
    <ChartFigure state={state} title={title} description={description} table={{ caption: title, columns: ["Segment", "Value", "Share"], rows: segments.map(item => [item.label, item.value, shareOf(item.value)]) }}>
      <div className="ds-donut">
        <div className="ds-donut__plot" role="img" aria-label={`${title}. ${summary}.`}>
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" focusable="false">
            <circle cx={size / 2} cy={size / 2} r={radius} fill="none" className="ds-chart__track" strokeWidth={stroke} />
            {segments.map((segment, index) => (
              <circle key={segment.label} cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={toneColor(segment.tone)} strokeWidth={active === index ? stroke + 4 : stroke}
                strokeDasharray={`${Math.max(0, arcs[index].length - gap)} ${circumference}`} strokeDashoffset={-arcs[index].offset}
                transform={`rotate(-90 ${size / 2} ${size / 2})`} className="ds-donut__segment" onPointerEnter={() => setActive(index)} onPointerLeave={() => setActive(null)} />
            ))}
          </svg>
          <div className="ds-donut__centre" aria-hidden="true">
            <strong>{focused ? shareOf(focused.value) : centerValue}</strong>
            {(focused ? focused.label : centerLabel) && <span>{focused ? focused.label : centerLabel}</span>}
          </div>
        </div>
        <ul className="ds-donut__legend" aria-label={`${title} legend`}>
          {segments.map((segment, index) => (
            <li key={segment.label}>
              <button type="button" aria-pressed={active === index} onPointerEnter={() => setActive(index)} onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(index)} onBlur={() => setActive(null)} onClick={() => setActive(active === index ? null : index)}>
                <span className="ds-chart__swatch" data-tone={segment.tone} aria-hidden="true" />
                <span className="ds-donut__label">{segment.label}</span>
                <b>{valueFormat(segment.value)}</b>
                <small>{shareOf(segment.value)}</small>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </ChartFigure>
  );
}
