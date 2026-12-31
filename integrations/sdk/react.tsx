"use client";
import { useEffect, useState } from "react";
import { ResultChart } from "@flash_board/react/chart";
import { resultText } from "../../packages/react/src/format.js";
import type { Filter, Panel, DashboardResult } from "./index.js";

export type DashboardProps = {
  endpoint: string;
  viewerKey: string;
  chartId?: string;
  title?: string;
  filters?: Filter[];
  refreshMs?: number;
};
export function Dashboard(props: DashboardProps) {
  if (!props.viewerKey) return null;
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
function View({
  endpoint,
  title = "Dashboard",
  chartId,
  filters = [],
  refreshMs = 60000,
}: DashboardProps) {
  const [selection, pick] = useState<Filter[]>([]);
  const [version, refresh] = useState(0);
  const [data, show] = useState<DashboardResult>();
  const [error, fail] = useState("");
  const [page, navigate] = useState<{ chartId: string; index: number }>();
  const [pending, wait] = useState(false);
  const [drill, inspect] = useState<{ chartId: string; index: number }>();
  const payload = JSON.stringify({
    filters: [...filters, ...selection],
    ...(drill ? { drill } : page ? { page } : { chartId }),
  });
  function reload() {
    navigate(undefined);
    show(undefined);
    fail("");
    refresh((n) => n + 1);
  }
  useEffect(() => {
    // Resetting the request after denial must not start a second fetch.
    if (error) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          redirect: "manual",
          headers: { "Content-Type": "application/json" },
          body: payload,
          signal: controller.signal,
        });
        if (!response.ok)
          throw new Error(
            response.type === "opaqueredirect" ||
            response.status === 401 ||
            response.status === 403
              ? "access"
              : "error",
          );
        const result = (await response.json()) as DashboardResult;
        if (!controller.signal.aborted) {
          if (drill) {
            const panel = result.charts[0];
            if (
              !panel?.records ||
              panel.id !== drill.chartId ||
              panel.page?.index !== drill.index
            )
              throw Error("drill");
            show(result);
          } else if (page) {
            const panel = result.charts[0];
            if (panel?.id !== page.chartId || panel.page?.index !== page.index)
              throw Error("page");
            show(
              (current) =>
                current && {
                  charts: current.charts.map((c) =>
                    c.id === panel.id ? panel : c,
                  ),
                },
            );
          } else {
            if (
              chartId &&
              (result.charts.length !== 1 || result.charts[0].id !== chartId)
            )
              throw Error("chart");
            show(result);
          }
          wait(false);
          if (refreshMs > 0)
            timer = setTimeout(reload, Math.max(5000, refreshMs));
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          wait(false);
          show(undefined);
          const denied = e instanceof Error && e.message === "access";
          if (denied) {
            pick([]);
            navigate(undefined);
            inspect(undefined);
          }
          fail(
            denied
              ? "Access denied. Check your workspace or sign in again."
              : "Could not load the report.",
          );
        }
      }
    }
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [endpoint, payload, page, drill, chartId, version, refreshMs, error]);
  return (
    <section className="fb-inline" aria-label={title}>
      <div className="fb-inline-tools">
        <h2>{title}</h2>
        {drill && (
          <button
            type="button"
            onClick={() => {
              inspect(undefined);
              reload();
            }}
          >
            Back to report
          </button>
        )}
        {selection.map((f) => (
          <button
            key={f.field}
            type="button"
            aria-label={"Remove " + f.field + " filter"}
            onClick={() => {
              pick(selection.filter((s) => s.field !== f.field));
              reload();
            }}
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
                move={(index) => {
                  wait(true);
                  if (chart.records) inspect({ chartId: chart.id, index });
                  else navigate({ chartId: chart.id, index });
                }}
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
                        pick([
                          ...selection.filter((f) => f.field !== field),
                          {
                            field,
                            op: "eq",
                            value: value as string | number | boolean,
                          },
                        ]);
                        reload();
                      }
                    : undefined
                }
              />
              {chart.canDrill && (
                <button
                  className="fb-inline-drill"
                  type="button"
                  aria-label={"View records for " + chart.title}
                  onClick={() => {
                    inspect({ chartId: chart.id, index: 0 });
                    reload();
                  }}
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
