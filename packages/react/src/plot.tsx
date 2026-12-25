import React from "react";
import type { Chart, QueryResult } from "@flash_board/schema";
import {
  valueText,
  numberText,
  metricText,
  resultFormat,
  resultText,
} from "./format.js";
const palette = [
  "#0756b8",
  "#008b92",
  "#b85b09",
  "#8e4d9b",
  "#b53c57",
  "#596275",
  "#66801d",
  "#9b6635",
];
const dashes = [
  undefined,
  "8 4",
  "2 4",
  "10 3 2 3",
  "4 3",
  "12 4",
  "2 2",
  "8 3 2 3 2 3",
];
function numeric(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim()))
    return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
export function Plot({
  chart,
  data,
  onSelect,
  hiddenFields = [],
  onToggleSeries,
  onShowAllSeries,
}: {
  chart: Pick<Chart, "title" | "x" | "y" | "series" | "type" | "drilldown">;
  data: QueryResult;
  onSelect: (
    field: string,
    value: unknown,
    period?: "current" | "previous",
  ) => void;
  hiddenFields?: string[];
  onToggleSeries?: (field: string) => void;
  onShowAllSeries?: () => void;
}) {
  const x = chart.x ?? data.columns[0];
  const comparisonTime =
    data.comparison?.series?.field === x ? data.comparison.series : undefined;
  const pointLabel = (row: Record<string, unknown>, concise = false) => {
    if (!comparisonTime)
      return resultText(data, x, row[x], concise ? "date" : undefined);
    const current =
      row[x] == null
        ? "No current period"
        : resultText(data, x, row[x], concise ? "date" : undefined);
    const previous =
      row[comparisonTime.previousField] == null
        ? "No previous period"
        : resultText(
            data,
            comparisonTime.previousField,
            row[comparisonTime.previousField],
            concise ? "date" : undefined,
          );
    return `${current} ↔ ${previous}`;
  };
  const inspectPoint = (row: Record<string, unknown>, seriesField: string) => {
    const previous =
      !!chart.drilldown &&
      Object.values(data.comparison?.fields ?? {}).some(
        (f) => f.previous === seriesField,
      );
    const field =
      comparisonTime &&
      (row[x] == null ||
        (previous && row[comparisonTime.previousField] != null))
        ? comparisonTime.previousField
        : x;
    if (previous) onSelect(field, row[field], "previous");
    else onSelect(field, row[field]);
  };
  const calendarTime = data.timeSeries?.field === x;
  const calendarTicks = new Set(
    Array.from({ length: Math.min(data.rows.length, 2) }, (_, i) =>
      Math.round(
        (i * (data.rows.length - 1)) /
          Math.max(1, Math.min(data.rows.length, 2) - 1),
      ),
    ),
  );
  const definitions = chart.series ?? [
    { field: chart.y ?? data.columns.find((c) => c !== x) ?? data.columns[0] },
  ];
  const allSeries = definitions.map((s, index) => ({
    ...s,
    label: s.label ?? s.field,
    color:
      s.color ??
      `var(--fb-series-${index % palette.length}, ${palette[index % palette.length]})`,
    dash: dashes[index % dashes.length],
    format: resultFormat(data, s.field),
    points: data.rows.map((row, i) => ({
      row,
      i,
      label: pointLabel(row),
      value: numeric(row[s.field]),
    })),
  }));
  const series = allSeries.filter(
    (s) => !chart.series || !hiddenFields.includes(s.field),
  );
  const commonFormat =
    series.length &&
    series.every(
      (s) => JSON.stringify(s.format) === JSON.stringify(series[0].format),
    )
      ? series[0].format
      : undefined;
  const mixedFormats = series.some((s) => s.format) && !commonFormat;
  const legend = chart.series && (
    <>
      <ul className="fb-legend" aria-label={`${chart.title} series`}>
        {allSeries.map((s) => {
          const visible = !hiddenFields.includes(s.field);
          const content = (
            <>
              <svg
                width="26"
                height="12"
                viewBox="0 0 26 12"
                aria-hidden="true"
              >
                {chart.type === "line" ? (
                  <line
                    x1="1"
                    x2="25"
                    y1="6"
                    y2="6"
                    stroke={s.color}
                    strokeWidth="3"
                    strokeDasharray={s.dash}
                  />
                ) : (
                  <rect
                    x="1"
                    y="2"
                    width="22"
                    height="8"
                    rx="2"
                    fill={s.color}
                  />
                )}
              </svg>
              <span>{s.label}</span>
            </>
          );
          return (
            <li key={s.field}>
              {onToggleSeries ? (
                <button
                  type="button"
                  className="fb-legend-button"
                  aria-pressed={visible}
                  title={`${visible ? "Hide" : "Show"} ${s.label}`}
                  onClick={() => onToggleSeries(s.field)}
                >
                  {content}
                </button>
              ) : (
                content
              )}
            </li>
          );
        })}
      </ul>
      {series.length < allSeries.length && (
        <div className="fb-series-status">
          <p className="fb-note" role="status">
            Showing {series.length} of {allSeries.length} series. Data details
            and CSV include all series.
          </p>
          {onShowAllSeries && (
            <button
              type="button"
              className="fb-small-button"
              onClick={onShowAllSeries}
            >
              Show all series
            </button>
          )}
        </div>
      )}
    </>
  );
  const values = series.flatMap((s) =>
    s.points.flatMap((p) => (p.value === null ? [] : [p.value])),
  );
  if (!values.length)
    return (
      <div className="fb-plot-frame">
        {legend}
        <p className="fb-empty">
          {series.length
            ? "No numeric values available for the visible series."
            : "All series are hidden. Select a series above to show it."}
        </p>
      </div>
    );
  // Normalize first to keep coordinates finite even across opposite-sign extreme values.
  const scale = Math.max(1, ...values.map(Math.abs));
  const lo = Math.min(0, ...values.map((v) => v / scale));
  const hi = Math.max(0, ...values.map((v) => v / scale));
  const span = hi - lo || 1;
  const sy = (v: number) => 190 - ((v / scale - lo) / span) * 155;
  const sx = (i: number) => 60 + ((i + 0.5) * 490) / data.rows.length;
  const zero = sy(0);
  const groupWidth = Math.min(64, 380 / data.rows.length);
  const barSlot = groupWidth / series.length;
  return (
    <div className="fb-plot-frame">
      {legend}
      <svg
        className="fb-plot"
        viewBox={`0 0 580 ${data.timezones?.[x] ? 265 : 240}`}
        role="group"
        aria-label={`${chart.title}; ${series.length} series, ${data.rows.length} categories. Select a point to inspect its data.`}
      >
        {[0, 1, 2, 3].map((i) => {
          const n = (lo + (span * i) / 3) * scale;
          return (
            <g key={i} aria-hidden="true">
              <line x1="55" x2="555" y1={sy(n)} y2={sy(n)} stroke="#e1e4e9" />
              <text x="47" y={sy(n) + 4} textAnchor="end" className="fb-axis">
                {commonFormat
                  ? metricText(n, commonFormat, undefined, true)
                  : new Intl.NumberFormat(undefined, {
                      maximumFractionDigits: 1,
                      notation: Math.abs(n) >= 10000 ? "compact" : "standard",
                    }).format(n)}
              </text>
            </g>
          );
        })}
        {series.map((s, seriesIndex) => {
          // Missing cells create gaps, rather than zeros or lines connecting across missing data.
          const segments: string[][] = [[]];
          for (const p of s.points) {
            if (p.value === null) {
              if (segments.at(-1)!.length) segments.push([]);
            } else segments.at(-1)!.push(`${sx(p.i)},${sy(p.value)}`);
          }
          return (
            <g key={s.field} data-series={s.field}>
              {chart.type === "line" &&
                segments
                  .filter((segment) => segment.length > 1)
                  .map((segment, i) => (
                    <polyline
                      key={i}
                      fill="none"
                      stroke={s.color}
                      strokeWidth="3"
                      strokeDasharray={s.dash}
                      strokeLinejoin="round"
                      points={segment.join(" ")}
                    />
                  ))}
              {s.points.map((p) =>
                p.value === null ? null : (
                  <g
                    key={p.i}
                    role="button"
                    tabIndex={0}
                    aria-label={`${s.label}, ${p.label}: ${s.format ? metricText(p.row[s.field], s.format) : numberText(p.value)}. Inspect data`}
                    onClick={() => inspectPoint(p.row, s.field)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        inspectPoint(p.row, s.field);
                      }
                    }}
                    className="fb-point"
                  >
                    <title>
                      {`${s.label} · ${p.label}: ${metricText(p.row[s.field], s.format)}`}
                    </title>
                    {chart.type === "bar" ? (
                      <rect
                        x={
                          sx(p.i) -
                          groupWidth / 2 +
                          seriesIndex * barSlot +
                          barSlot * 0.08
                        }
                        y={Math.min(zero, sy(p.value))}
                        width={barSlot * 0.84}
                        height={Math.max(2, Math.abs(sy(p.value) - zero))}
                        rx="2"
                        fill={s.color}
                      />
                    ) : (
                      <circle
                        cx={sx(p.i)}
                        cy={sy(p.value)}
                        r="5"
                        fill={s.color}
                        stroke="white"
                        strokeWidth="2"
                      />
                    )}
                  </g>
                ),
              )}
            </g>
          );
        })}
        {data.rows.map((row, i) => {
          const label =
            comparisonTime || calendarTime
              ? pointLabel(row)
              : valueText(row[x]);
          const dateLabel = pointLabel(row, true);
          const zoned = !!data.timezones?.[x] && dateLabel !== label;
          return (
            calendarTime
              ? calendarTicks.has(i)
              : data.rows.length <= 10 ||
                i % Math.ceil(data.rows.length / 8) === 0
          ) ? (
            <text
              key={i}
              x={sx(i)}
              y="214"
              textAnchor="middle"
              className="fb-axis"
              aria-hidden="true"
            >
              {comparisonTime ? (
                <>
                  <tspan x={sx(i)}>
                    {row[x] == null
                      ? "No current period"
                      : resultText(
                          data,
                          x,
                          row[x],
                          comparisonTime.grain === "hour" ? "time" : "date",
                        )}
                  </tspan>
                  <tspan x={sx(i)} dy="1.7em">
                    ↔{" "}
                    {row[comparisonTime.previousField] == null
                      ? "No previous period"
                      : resultText(
                          data,
                          comparisonTime.previousField,
                          row[comparisonTime.previousField],
                          comparisonTime.grain === "hour" ? "time" : "date",
                        )}
                  </tspan>
                </>
              ) : zoned ? (
                <>
                  <tspan x={sx(i)}>{dateLabel}</tspan>
                  <tspan x={sx(i)} dy="1.7em">
                    {resultText(data, x, row[x], "time")}
                  </tspan>
                </>
              ) : label.length > 14 ? (
                label.slice(0, 12) + "…"
              ) : (
                label
              )}
            </text>
          ) : null;
        })}
      </svg>
      {mixedFormats && (
        <p className="fb-note">
          Series use different display formats; the shared axis shows
          unformatted values.
        </p>
      )}
      {values.length < data.rows.length * series.length && (
        <p className="fb-note">
          Missing or non-numeric values are not plotted. View data for exact
          values.
        </p>
      )}
    </div>
  );
}
