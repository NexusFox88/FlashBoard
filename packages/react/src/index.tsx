import React, { useEffect, useMemo, useState } from "react";
import { createClient, queryResultToCsv } from "@flashboard/client";
import type { Chart, Dashboard, Filter, QueryResult } from "@flashboard/schema";
export type DashboardClient = Pick<
  ReturnType<typeof createClient>,
  "queryChart"
>;
const valueText = (value: unknown) =>
  value == null
    ? "—"
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);
const numberText = (value: number) =>
  new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
    notation: Math.abs(value) >= 1e6 ? "compact" : "standard",
  }).format(value);
function DataTable({
  data,
  paginated = false,
}: {
  data: QueryResult;
  paginated?: boolean;
}) {
  return (
    <div className="fb-table-scroll">
      <table className="fb-table">
        <thead>
          <tr>
            {data.columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r, i) => (
            <tr key={i}>
              {data.columns.map((c) => (
                <td key={c}>{valueText(r[c])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {data.truncated && (
        <p className="fb-note">
          {paginated
            ? "More rows are available on the next page."
            : "Result limit reached. Narrow your filters to see more specific data."}
        </p>
      )}
    </div>
  );
}
function Plot({
  chart,
  data,
  onSelect,
}: {
  chart: Chart;
  data: QueryResult;
  onSelect: (field: string, value: unknown) => void;
}) {
  const x = chart.x ?? data.columns[0],
    y = chart.y ?? data.columns.find((c) => c !== x) ?? data.columns[0];
  const points = data.rows
    .map((row, i) => ({
      row,
      label: valueText(row[x]),
      value: Number(row[y]),
      i,
    }))
    .filter((p) => Number.isFinite(p.value));
  if (!points.length)
    return (
      <p className="fb-empty">No numeric values available for this chart.</p>
    );
  const lo = Math.min(0, ...points.map((p) => p.value)),
    hi = Math.max(0, ...points.map((p) => p.value)),
    span = hi - lo || 1;
  const sy = (v: number) => 190 - ((v - lo) / span) * 155,
    sx = (i: number) => 60 + ((i + 0.5) * 490) / points.length,
    zero = sy(0);
  return (
    <svg
      className="fb-plot"
      viewBox="0 0 580 240"
      role="img"
      aria-label={`${chart.title}; ${points.length} data points. Select a point to inspect its data.`}
    >
      {[0, 1, 2, 3].map((i) => {
        const n = lo + (span * i) / 3;
        return (
          <g key={i}>
            <line x1="55" x2="555" y1={sy(n)} y2={sy(n)} stroke="#e1e4e9" />
            <text x="47" y={sy(n) + 4} textAnchor="end" className="fb-axis">
              {numberText(n)}
            </text>
          </g>
        );
      })}
      {chart.type === "line" && (
        <polyline
          fill="none"
          stroke="#2e5bff"
          strokeWidth="3"
          strokeLinejoin="round"
          points={points.map((p) => `${sx(p.i)},${sy(p.value)}`).join(" ")}
        />
      )}
      {points.map((p) => (
        <g
          key={p.i}
          role="button"
          tabIndex={0}
          aria-label={`${p.label}: ${numberText(p.value)}. Inspect data`}
          onClick={() => onSelect(x, p.row[x])}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onSelect(x, p.row[x]);
            }
          }}
          className="fb-point"
        >
          <title>
            {p.label}: {numberText(p.value)}
          </title>
          {chart.type === "bar" ? (
            <rect
              x={sx(p.i) - Math.min(24, 190 / points.length)}
              y={Math.min(zero, sy(p.value))}
              width={Math.min(48, 380 / points.length)}
              height={Math.max(2, Math.abs(sy(p.value) - zero))}
              rx="3"
              fill="#2e5bff"
            />
          ) : (
            <circle
              cx={sx(p.i)}
              cy={sy(p.value)}
              r="5"
              fill="#2e5bff"
              stroke="white"
              strokeWidth="2"
            />
          )}
          {(points.length <= 10 ||
            p.i % Math.ceil(points.length / 8) === 0) && (
            <text x={sx(p.i)} y="214" textAnchor="middle" className="fb-axis">
              {p.label.length > 14 ? p.label.slice(0, 12) + "…" : p.label}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
function ChartPanel({
  chart,
  dashboardId,
  client,
  filters,
  onSelect,
}: {
  chart: Chart;
  dashboardId: string;
  client: DashboardClient;
  filters: Filter[];
  onSelect: (field: string, value: unknown) => void;
}) {
  const [result, setResult] = useState<{
    request?: object;
    loading: boolean;
    data?: QueryResult;
    error?: string;
  }>({ loading: true });
  const [details, setDetails] = useState(false);
  const [retry, setRetry] = useState(0);
  const [exportStatus, setExportStatus] = useState("");
  const context = useMemo(() => ({}), [client, dashboardId, chart, filters]);
  const [paging, setPaging] = useState({ context, page: 0 });
  const page = paging.context === context ? paging.page : 0;
  const paginated = chart.type === "table" && !!chart.query.orderBy?.length;
  const canAdvance =
    (chart.query.offset ?? 0) + (page + 1) * (chart.query.limit ?? 1000) <=
    100000;
  const request = useMemo(() => ({}), [context, page, retry]);
  // Never render/export a result from an earlier credential or filter selection.
  const state =
    result.request === request
      ? result
      : { loading: true, data: undefined, error: undefined };
  function downloadCsv() {
    if (!state.data || state.loading || state.error) return;
    try {
      const blob = new Blob([queryResultToCsv(state.data)], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${chart.id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80) || "chart"}${paginated ? `-page-${page + 1}` : ""}.csv`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportStatus(
        paginated
          ? `Download started: page ${page + 1}, ${state.data.rowCount} ${state.data.rowCount === 1 ? "row" : "rows"}.`
          : state.data.truncated
            ? "Download started: limited result only. Narrow filters for more specific data."
            : `Download started: ${state.data.rowCount} ${state.data.rowCount === 1 ? "row" : "rows"}.`,
      );
    } catch {
      setExportStatus(
        "Unable to start download. Try again or check browser download settings.",
      );
    }
  }
  useEffect(() => {
    let active = true;
    setResult({ request, loading: true });
    setExportStatus("");
    client
      .queryChart(dashboardId, chart.id, filters, { page })
      .then((data) => {
        if (active) setResult({ request, loading: false, data });
      })
      .catch((e) => {
        if (active)
          setResult({
            request,
            loading: false,
            error: e instanceof Error ? e.message : String(e),
          });
      });
    return () => {
      active = false;
    };
  }, [client, dashboardId, chart, filters, retry, request, page]);
  return (
    <article className={`fb-chart fb-chart-${chart.type}`}>
      <header className="fb-chart-head">
        <div>
          <span className="fb-eyebrow">
            {chart.type === "metric"
              ? "KEY FIGURE"
              : chart.type === "table"
                ? "RECORDS"
                : "BREAKDOWN"}
          </span>
          <h3>{chart.title}</h3>
        </div>
        {state.data && chart.type !== "table" && (
          <button
            type="button"
            className="fb-small-button"
            onClick={() => setDetails(!details)}
            aria-expanded={details}
          >
            {details ? "Hide data" : "View data"}{" "}
            <span aria-hidden="true">↗</span>
          </button>
        )}
      </header>
      {state.loading ? (
        <div className="fb-empty" role="status">
          <span className="fb-loader" /> Querying dataset…
        </div>
      ) : state.error ? (
        <div className="fb-error" role="alert">
          <p>{state.error}</p>
          <button type="button" onClick={() => setRetry((n) => n + 1)}>
            Retry query
          </button>
        </div>
      ) : !state.data?.rows.length ? (
        <p className="fb-empty">No data matches these filters.</p>
      ) : (
        <>
          {chart.type === "metric" ? (
            <div className="fb-metric">
              {typeof state.data.rows[0][chart.y ?? state.data.columns[0]] ===
              "number"
                ? numberText(
                    state.data.rows[0][
                      chart.y ?? state.data.columns[0]
                    ] as number,
                  )
                : valueText(
                    state.data.rows[0][chart.y ?? state.data.columns[0]],
                  )}
            </div>
          ) : chart.type === "table" ? (
            <DataTable data={state.data} paginated={paginated && canAdvance} />
          ) : (
            <Plot
              chart={chart}
              data={state.data}
              onSelect={(field, value) => {
                setDetails(true);
                onSelect(field, value);
              }}
            />
          )}
          {details && chart.type !== "table" && (
            <section
              className="fb-detail"
              aria-label={`${chart.title} data details`}
            >
              <h4>Data details</h4>
              <DataTable data={state.data} />
            </section>
          )}
          <footer className="fb-chart-footer">
            <span>
              {state.data.rowCount} {state.data.rowCount === 1 ? "row" : "rows"}{" "}
              returned
              {state.data.truncated
                ? paginated && canAdvance
                  ? " · More rows available"
                  : " · Result limit reached"
                : ""}
            </span>
            <button
              type="button"
              className="fb-small-button"
              aria-label={`Download CSV for ${chart.title}`}
              onClick={downloadCsv}
            >
              {paginated
                ? "Download page CSV"
                : state.data.truncated
                  ? "Download limited CSV"
                  : "Download CSV"}{" "}
              <span aria-hidden="true">↓</span>
            </button>
          </footer>
          <p className="fb-export-status" role="status" aria-live="polite">
            {exportStatus}
          </p>
        </>
      )}
      {paginated && (
        <nav className="fb-pagination" aria-label={`${chart.title} pagination`}>
          <button
            type="button"
            className="fb-small-button"
            disabled={page === 0 || state.loading}
            onClick={() => setPaging({ context, page: page - 1 })}
          >
            ← Previous
          </button>
          <span role="status" aria-live="polite">
            Page {page + 1}
          </span>
          <button
            type="button"
            className="fb-small-button"
            disabled={
              state.loading ||
              !!state.error ||
              !state.data?.truncated ||
              !canAdvance
            }
            onClick={() => setPaging({ context, page: page + 1 })}
          >
            Next →
          </button>
        </nav>
      )}
    </article>
  );
}
export function DashboardView({
  dashboard,
  client,
  onFilterChange,
}: {
  dashboard: Dashboard;
  client: DashboardClient;
  onFilterChange?: (filters: Filter[]) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  useEffect(() => setValues({}), [dashboard.id]);
  const filters = useMemo<Filter[]>(
    () =>
      (dashboard.filters ?? [])
        .filter((f) => values[f.field]?.trim())
        .map((f) => ({
          field: f.field,
          op: f.op ?? "eq",
          value:
            f.type === "number" ? Number(values[f.field]) : values[f.field],
        })),
    [values, dashboard.filters],
  );
  useEffect(() => onFilterChange?.(filters), [filters, onFilterChange]);
  return (
    <div className="fb-dashboard">
      <header className="fb-dashboard-head">
        <div>
          <span className="fb-eyebrow">LIVE DASHBOARD</span>
          <h2>{dashboard.title}</h2>
          {dashboard.description && <p>{dashboard.description}</p>}
        </div>
        <span className="fb-live">
          <i /> Connected data
        </span>
      </header>
      {!!dashboard.filters?.length && (
        <form className="fb-filters" onSubmit={(e) => e.preventDefault()}>
          {dashboard.filters.map((f) => (
            <label key={f.field}>
              {f.label}
              <input
                aria-label={f.label}
                placeholder={`All ${f.label.toLowerCase()}`}
                type={f.type === "number" ? "number" : "text"}
                value={values[f.field] ?? ""}
                onChange={(e) =>
                  setValues((v) => ({ ...v, [f.field]: e.target.value }))
                }
              />
            </label>
          ))}
          <button
            type="button"
            className="fb-small-button"
            onClick={() => setValues({})}
            disabled={!filters.length}
          >
            Clear filters ↺
          </button>
        </form>
      )}
      <div className="fb-chart-grid">
        {dashboard.charts.map((chart) => (
          <ChartPanel
            key={chart.id}
            chart={chart}
            dashboardId={dashboard.id}
            client={client}
            filters={filters}
            onSelect={(field, value) => {
              const filter = dashboard.filters?.find((f) => f.field === field);
              if (
                filter &&
                value != null &&
                (typeof value === "string" || typeof value === "number")
              )
                setValues((v) => ({ ...v, [field]: String(value) }));
            }}
          />
        ))}
      </div>
    </div>
  );
}
export function EmbeddedDashboard({
  dashboardId,
  baseUrl,
  token,
}: {
  dashboardId: string;
  baseUrl: string;
  token: string;
}) {
  const client = useMemo(
    () => createClient({ baseUrl, token }),
    [baseUrl, token],
  );
  const [loaded, setLoaded] = useState<{
    dashboard: Dashboard;
    client: ReturnType<typeof createClient>;
    dashboardId: string;
    baseUrl: string;
  }>();
  const [failure, setFailure] = useState<{
    client: typeof client;
    dashboardId: string;
    message: string;
  }>();
  useEffect(() => {
    let active = true;
    client
      .getDashboard(dashboardId)
      .then((dashboard) => {
        if (active) {
          setFailure(undefined);
          setLoaded({ dashboard, client, dashboardId, baseUrl });
        }
      })
      .catch((e) => {
        if (active)
          setFailure({
            client,
            dashboardId,
            message:
              e instanceof Error ? e.message : "Unable to load dashboard",
          });
      });
    return () => {
      active = false;
    };
  }, [client, dashboardId, baseUrl]);
  const ready =
    loaded?.client === client &&
    loaded.dashboardId === dashboardId &&
    loaded.baseUrl === baseUrl;
  const error =
    failure?.client === client && failure.dashboardId === dashboardId
      ? failure.message
      : "";
  return (
    <>
      {error ? (
        <div className="fb-error" role="alert">
          <h2>Dashboard unavailable</h2>
          <p>{error}</p>
          <p>
            Ask the dashboard owner for a fresh embed link if this session has
            expired.
          </p>
        </div>
      ) : !ready ? (
        <div className="fb-empty" role="status">
          Loading dashboard…
        </div>
      ) : null}
      <div hidden={!ready || !!error}>
        {loaded && (
          <DashboardView
            key={`${loaded.baseUrl}::${loaded.dashboardId}`}
            dashboard={loaded.dashboard}
            client={loaded.client}
          />
        )}
      </div>
    </>
  );
}
