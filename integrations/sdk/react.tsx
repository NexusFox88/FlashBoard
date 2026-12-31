"use client";
import { useState } from "react";
import { ResultChart } from "@flash_board/react/chart";
import { resultText } from "../../packages/react/src/format.js";
import type { Panel } from "./index.js";
import { useAnalytics, type AnalyticsOptions } from "./headless.js";
export {
  analyticsViewerKey,
  notifyViewerChange,
  useAnalytics,
  useLocalAnalytics,
  type AnalyticsOptions,
} from "./headless.js";

export type DashboardProps = AnalyticsOptions & { title?: string };
export function Dashboard(props: DashboardProps) {
  if (!props.viewerKey?.trim()) return null;
  return (
    <View
      key={JSON.stringify([
        props.endpoint,
        props.viewerKey,
        props.filters,
        props.chartId,
      ])}
      {...props}
    />
  );
}
function View({ title = "Dashboard", ...props }: DashboardProps) {
  const {
    data,
    selection,
    drill,
    error,
    pending,
    select,
    clear,
    records,
    back,
    move,
    refresh: reload,
  } = useAnalytics(props);
  return (
    <section className="fb-inline" aria-label={title}>
      <div className="fb-inline-tools">
        <h2>{title}</h2>
        {drill && (
          <button type="button" onClick={back}>
            Back to report
          </button>
        )}
        {selection.map((f) => (
          <button
            key={f.field}
            type="button"
            aria-label={"Remove " + f.field + " filter"}
            onClick={() => clear(f.field)}
          >
            {f.field} · {String(f.value)} ×
          </button>
        ))}
        <button type="button" onClick={reload}>
          Refresh
        </button>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Loading report…</p>
      ) : (
        <div className="fb-inline-grid">
          {data.charts.map((chart) => (
            <div
              key={chart.id}
              className={
                chart.type === "metric" ? "fb-inline-value" : "fb-inline-plot"
              }
            >
              <PanelView
                key={
                  String(chart.records) + ":" + String(chart.page?.index ?? 0)
                }
                chart={chart}
                pending={pending}
                move={(index) => move(chart.id, index)}
                onSelect={
                  chart.selectable
                    ? (field, value) => {
                        if (
                          field !== chart.x ||
                          !["number", "string", "boolean"].includes(
                            typeof value,
                          )
                        )
                          return;
                        select(field, value as string | number | boolean);
                      }
                    : undefined
                }
              />
              {chart.explanation && <MetricInfo chart={chart} />}
              {chart.canDrill && (
                <button
                  className="fb-inline-drill"
                  type="button"
                  aria-label={"View records for " + chart.title}
                  onClick={() => records(chart.id)}
                >
                  View records <span aria-hidden="true">→</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function PanelView({
  chart,
  pending,
  move,
  onSelect,
}: {
  chart: Panel;
  pending: boolean;
  move: (index: number) => void;
  onSelect?: (field: string, value: unknown) => void;
}) {
  const { page, data, x, y } = chart;
  const [search, setSearch] = useState("");
  const [table, setTable] = useState(false);
  const large =
    x &&
    (chart.type === "bar" || chart.type === "table") &&
    (data.rowCount > 12 || page);
  const rows = large
    ? data.rows.filter((r) =>
        resultText(data, x, r[x])
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
      )
    : data.rows;
  const max = Math.max(
    1,
    ...data.rows.map((row) => Math.abs(Number(row[y]) || 0)),
  );
  const start = page ? page.index * page.size : 0;
  return (
    <>
      {large && x ? (
        <section className="fb-dashboard" aria-label={chart.title}>
          <article className="fb-chart">
            <header className="fb-chart-head">
              <h3>{chart.title}</h3>
              {chart.type === "bar" && (
                <button
                  type="button"
                  className="fb-small-button"
                  onClick={() => setTable(!table)}
                >
                  {table ? "Show chart" : "Show table"}
                </button>
              )}
            </header>
            <div className="fb-inline-search">
              <input
                type="search"
                placeholder="Search this page"
                aria-label={"Search this page of " + chart.title}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <span role="status">
                {rows.length} of {data.rowCount}
              </span>
            </div>
            <div className="fb-inline-list" key={search}>
              {rows.length === 0 ? (
                <p>No matches on this page.</p>
              ) : table || chart.type === "table" ? (
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{x}</th>
                      <th scope="col">{y}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, i) => (
                      <tr key={i}>
                        <td>{resultText(data, x, row[x])}</td>
                        <td>{resultText(data, y, row[y])}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                rows.map((row, i) => {
                  const n = Number(row[y]);
                  const label = (
                    <>
                      <span>{resultText(data, x, row[x])}</span>
                      <strong>{resultText(data, y, row[y])}</strong>
                      <span aria-hidden="true" className="fb-inline-track">
                        <i
                          style={{
                            width: (Math.abs(n || 0) / max) * 100 + "%",
                            backgroundColor: n < 0 ? "#bf4b31" : undefined,
                          }}
                        />
                      </span>
                    </>
                  );
                  return onSelect && row[x] != null ? (
                    <button
                      type="button"
                      key={i}
                      className="fb-inline-row"
                      onClick={() => onSelect(x, row[x])}
                    >
                      {label}
                    </button>
                  ) : (
                    <div className="fb-inline-row" key={i}>
                      {label}
                    </div>
                  );
                })
              )}
            </div>
          </article>
        </section>
      ) : (
        <ResultChart {...chart} onSelect={onSelect} />
      )}
      {page && (
        <div
          className="fb-inline-pages"
          role="group"
          aria-label={chart.title + " pages"}
        >
          <button
            type="button"
            disabled={pending || page.index === 0}
            onClick={() => move(page.index - 1)}
          >
            Previous
          </button>
          <span role="status">
            {data.rowCount
              ? `Rows ${start + 1}–${start + data.rowCount}`
              : "No rows"}
            {data.truncated && !page.canAdvance
              ? " · Narrow filters to see more"
              : ""}
          </span>
          <button
            type="button"
            disabled={pending || !page.canAdvance}
            onClick={() => move(page.index + 1)}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}

function MetricInfo({ chart }: { chart: Panel }) {
  const x = chart.explanation!;
  const display = (value?: string | number | null) =>
    value == null ? "Unknown" : String(value);
  return (
    <details className="fb-inline-explanation">
      <summary aria-label={"Explain " + chart.title}>
        How it’s calculated
      </summary>
      <p>{x.formula}</p>
      {x.numerator !== undefined && (
        <strong>
          {display(x.numerator)} ÷ {display(x.denominator)}
        </strong>
      )}
      {x.description && <p>{x.description}</p>}
      {x.included !== undefined && (
        <dl>
          {[
            ["Included", x.included],
            ["Excluded", x.excluded],
            ["Duplicates removed", x.duplicates],
          ].map(([label, count]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{count}</dd>
            </div>
          ))}
        </dl>
      )}
      {x.filters.map((f, i) => (
        <p key={i}>
          {f.field} {f.op} {String(f.value)}
        </p>
      ))}
      <small>
        Calculated{" "}
        <time dateTime={x.calculatedAt}>
          {new Date(x.calculatedAt).toLocaleString()}
        </time>
      </small>
    </details>
  );
}
