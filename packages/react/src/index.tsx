import {
  type EmbedTheme,
  defaultDateFilterValue,
  dashboardFilterBindings,
  dashboardClickFilter,
  drillStages,
  drillDisplayQuery,
  sourceDetailQuery,
} from "@flash_board/schema";
import {
  applySelection,
  readSelection,
  type ViewerState,
} from "./controlled-state.js";
export { StateFieldError, type ViewerState } from "./controlled-state.js";
export { restoreSelection } from "./controlled-state.js";
import {
  useSelectionHistory,
  type SelectionSnapshot,
} from "./selection-history.js";
import { useChart, type ChartQueryStatus } from "./use-chart.js";
import { themeStyle } from "./theme.js";
import { FilterHistory, dateSelectionLabel } from "./filter-history.js";
import { DrillNavigation } from "./drill-navigation.js";
import { DateControl } from "./date-control.js";
import { Plot } from "./plot.js";
import { ChartExplanation } from "./chart-explanation.js";
import {
  valueText,
  timeRangeText,
  numberText,
  metricText,
  resultFormat,
  resultText,
} from "./format.js";
import React, { useEffect, useMemo, useState, useRef } from "react";
import { ApiError, createClient, queryResultToCsv } from "@flash_board/client";
import type {
  Chart as ChartDefinition,
  ChartDrill,
  ViewerAction,
  Dashboard,
  Filter,
  DateFilterValues,
  QueryResult,
} from "@flash_board/schema";
export type DashboardClient = Pick<
  ReturnType<typeof createClient>,
  "queryChart"
>;
function orderKey(value: unknown) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0)
    return String(value);
  return typeof value === "string" && /^[1-9][0-9]{0,18}$/.test(value)
    ? value
    : undefined;
}
function ResultTable({
  data,
  orderAction,
  paginated = false,
  selectField,
  onSelect,
}: {
  data: QueryResult;
  orderAction?: { field: string; open: (id: string) => void };
  paginated?: boolean;
  selectField?: string;
  onSelect?: (field: string, value: unknown) => void;
}) {
  return (
    <div className="fb-table-scroll">
      <table className="fb-table">
        <thead>
          <tr>
            {data.columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
            {orderAction && <th scope="col">Order</th>}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r, i) => {
            const key =
              orderAction && data.columns.includes(orderAction.field)
                ? orderKey(r[orderAction.field])
                : undefined;
            return (
              <tr key={i}>
                {data.columns.map((c) => (
                  <td
                    key={c}
                    className={
                      data.timeSeries?.field === c ||
                      data.comparison?.series?.field === c ||
                      data.comparison?.series?.previousField === c
                        ? "fb-time-cell"
                        : undefined
                    }
                    title={resultFormat(data, c) ? valueText(r[c]) : undefined}
                  >
                    {selectField &&
                    (c === selectField ||
                      (selectField === data.comparison?.series?.field &&
                        c === data.comparison.series.previousField)) &&
                    onSelect &&
                    !(data.comparison?.series && r[c] == null) ? (
                      <button
                        type="button"
                        className="fb-drill-value"
                        onClick={() => onSelect(c, r[c])}
                      >
                        {resultText(data, c, r[c]) || "Missing"}
                      </button>
                    ) : (
                      resultText(data, c, r[c])
                    )}
                  </td>
                ))}
                {orderAction && (
                  <td>
                    {key && (
                      <button
                        type="button"
                        className="fb-small-button"
                        aria-label={"Open order " + key}
                        onClick={() => orderAction.open(key)}
                      >
                        Open order
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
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

export { useFilters, useComparison, useDrilldown } from "./selection-hooks.js";
export {
  useChart,
  useAnalyticsQuery,
  useMetric,
  type AnalyticsOptions,
  useExplanation,
  type ChartQueryStatus,
  type ChartOptions,
} from "./use-chart.js";
function ChartPanel({
  chart: definition,
  onAction,
  refreshEpoch,
  drill,
  onDrill,
  dashboardId,
  client,
  filters,
  dateFilters,
  onSelect,
  onQueryStatus,
}: {
  chart: ChartDefinition;
  onAction?: (event: ViewerAction) => void;
  refreshEpoch: number;
  drill?: ChartDrill;
  onDrill: (value: ChartDrill | undefined) => void;
  dashboardId: string;
  client: DashboardClient;
  filters: Filter[];
  dateFilters: DateFilterValues;
  onSelect: (field: string, value: unknown) => void;
  onQueryStatus?: (event: ChartQueryStatus) => void;
}) {
  const drillKey = JSON.stringify(drill);
  const activeDrill = useMemo(() => drill, [drillKey]);
  const chart = useMemo<ChartDefinition>(() => {
    if (!activeDrill) return definition;
    // Source calendar/filter resolution belongs to the service.
    const resolved = {
      query: drillDisplayQuery(definition, activeDrill),
      details: activeDrill.details ? definition.drilldown?.details : undefined,
    };
    return resolved.details
      ? {
          ...definition,
          type: "table",
          query: sourceDetailQuery(resolved.query, resolved.details),
          x: undefined,
          y: undefined,
          series: undefined,
        }
      : {
          ...definition,
          query: resolved.query,
          x:
            resolved.query.timeDimensions?.[0]?.as ??
            resolved.query.dimensions![0],
        };
  }, [definition, activeDrill]);
  const fields = drillStages(definition).map((s) => s.output);
  const depth = activeDrill?.values.length ?? 0;
  const canDrill =
    !activeDrill?.details &&
    (depth < fields.length - 1 || !!definition.drilldown?.details);
  const select = (
    field: string,
    value: unknown,
    seriesPeriod?: "current" | "previous",
  ) => {
    const prior =
      !!definition.query.comparison &&
      field === fields[depth] + "__previous" &&
      !!drillStages(definition)[depth]?.time;
    if (
      canDrill &&
      (field === fields[depth] || prior) &&
      (value === null || ["string", "number", "boolean"].includes(typeof value))
    ) {
      const previousBuckets = [
        ...(activeDrill?.previousBuckets ?? []),
        ...(prior ? [depth] : []),
      ];
      onDrill({
        ...(previousBuckets.length ? { previousBuckets } : {}),
        ...(depth === fields.length - 1 && definition.query.comparison
          ? {
              period:
                state.data?.onlyPeriod ??
                seriesPeriod ??
                (prior ? ("previous" as const) : ("current" as const)),
            }
          : {}),
        values: [
          ...(activeDrill?.values ?? []),
          value as string | number | boolean | null,
        ],
        ...(depth === fields.length - 1 ? { details: true } : {}),
      });
    } else {
      setDetails(true);
      onSelect(field, value);
    }
  };
  const [details, setDetails] = useState(false);
  const [showExplanation, setShowExplanation] = useState(false);
  const [exportStatus, setExportStatus] = useState("");
  const seriesDefinition = useMemo(
    () => JSON.stringify([dashboardId, chart]),
    [dashboardId, chart],
  );
  const [visibility, setVisibility] = useState<{
    definition: string;
    hidden: string[];
  }>({ definition: seriesDefinition, hidden: [] });
  const hiddenFields =
    visibility.definition === seriesDefinition ? visibility.hidden : [];

  const filterKey = JSON.stringify(filters);
  const activeFilters = useMemo(() => filters, [filterKey]);
  const dateFilterKey = JSON.stringify(dateFilters);
  const activeDateFilters = useMemo(() => dateFilters, [dateFilterKey]);
  const context = useMemo(
    () => ({}),
    [client, dashboardId, chart, activeFilters, activeDateFilters],
  );
  const [paging, setPaging] = useState({ context, page: 0 });
  const page = paging.context === context ? paging.page : 0;
  const paginated = chart.type === "table" && !!chart.query.orderBy?.length;
  const canAdvance =
    (chart.query.offset ?? 0) + (page + 1) * (chart.query.limit ?? 1000) <=
    100000;
  const state = useChart({
    client,
    dashboardId,
    chartId: chart.id,
    filters: activeFilters,
    dateFilters: activeDateFilters,
    drill: activeDrill,
    page,
    explain: definition.showExplanation,
    refreshEpoch,
    onQueryStatus,
  });
  useEffect(() => {
    if (state.loading) setExportStatus("");
  }, [state.loading]);
  function downloadCsv() {
    if (
      !state.data ||
      state.data.exportCsv === false ||
      state.loading ||
      state.error
    )
      return;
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
  return (
    <article
      className={`fb-chart fb-chart-${chart.type}`}
      data-chart-id={chart.id}
      data-new-row={chart.layout?.newRow || undefined}
      style={{ "--fb-span": chart.layout?.span ?? 6 } as React.CSSProperties}
    >
      {definition.drilldown && (
        <DrillNavigation
          chart={definition}
          selection={activeDrill}
          onlyPeriod={state.data?.onlyPeriod}
          onChange={onDrill}
        />
      )}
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
      {!state.loading && !state.error && state.data?.explanation && (
        <div className="fb-explanation-control">
          <button
            type="button"
            className="fb-small-button"
            aria-expanded={showExplanation}
            onClick={() => setShowExplanation(!showExplanation)}
          >
            {showExplanation ? "Hide explanation" : "Explain this result"}
          </button>
          {showExplanation && (
            <ChartExplanation data={state.data} title={chart.title} />
          )}
        </div>
      )}
      {!state.loading && !state.error && state.data?.execution && (
        <details className="fb-note" aria-label="Query diagnostics">
          <summary>Query details</summary>
          <p>
            Queued {state.data.execution.queueMs} ms · Executed{" "}
            {state.data.execution.executionMs} ms · Total{" "}
            {state.data.execution.totalMs} ms
          </p>
          <p>
            Request <code>{state.data.execution.requestId}</code>
          </p>
        </details>
      )}
      {!state.loading && !state.error && state.data?.timeRange && (
        <p className="fb-note" aria-label="Query date range">
          {timeRangeText(state.data.timeRange)}
        </p>
      )}
      {!state.loading &&
        !state.error &&
        state.data?.timeRanges?.map((range, i) => (
          <p key={i} className="fb-note" aria-label="Applied date range">
            {timeRangeText(range)}
          </p>
        ))}
      {!state.loading && !state.error && state.data?.timeSeries && (
        <p className="fb-note" aria-label="Calendar fill">
          Calendar includes empty dates. Missing flags distinguish absent
          records from NULL values.
        </p>
      )}
      {!state.loading && !state.error && state.data?.windowMetrics?.length ? (
        <p className="fb-note" aria-label="Window calculations">
          Cumulative values start at the reporting window. Moving averages
          ignore NULL values. Paging does not restart these calculations.
        </p>
      ) : null}
      {!state.loading && !state.error && state.data?.comparison && (
        <div className="fb-comparison-window" aria-label="Comparison windows">
          <p className="fb-note">
            Current: {timeRangeText(state.data.comparison.current)}
          </p>
          <p className="fb-note">
            Previous: {timeRangeText(state.data.comparison.previous)}
            {state.data.comparison.series && (
              <p>
                Periods paired by position. Both original dates are shown; an
                unmatched period has no value on the other side.
              </p>
            )}
            {state.data.comparison.clamped ? " · Shorter baseline capped" : ""}
          </p>
        </div>
      )}
      {state.loading ? (
        <div className="fb-empty" role="status">
          <span className="fb-loader" /> Querying dataset…
        </div>
      ) : state.error ? (
        <div className="fb-error" role="alert">
          <p>{state.error}</p>
          <button type="button" onClick={state.retry}>
            Retry query
          </button>
        </div>
      ) : !state.data?.rows.length ? (
        <p className="fb-empty">No data matches these filters.</p>
      ) : (
        <>
          {chart.type === "metric" ? (
            <>
              <div className="fb-metric">
                {resultFormat(state.data, chart.y ?? state.data.columns[0])
                  ? metricText(
                      state.data.rows[0][chart.y ?? state.data.columns[0]],
                      resultFormat(
                        state.data,
                        chart.y ?? state.data.columns[0],
                      ),
                    )
                  : typeof state.data.rows[0][
                        chart.y ?? state.data.columns[0]
                      ] === "number"
                    ? numberText(
                        state.data.rows[0][
                          chart.y ?? state.data.columns[0]
                        ] as number,
                      )
                    : valueText(
                        state.data.rows[0][chart.y ?? state.data.columns[0]],
                      )}
              </div>
              {state.data.comparison &&
                (() => {
                  const fields =
                    state.data.comparison.fields[
                      chart.y ?? state.data.columns[0]
                    ];
                  if (!fields) return null;
                  return (
                    <dl
                      className="fb-comparison"
                      aria-label="Period comparison"
                    >
                      {[
                        ["Previous", fields.previous],
                        ["Change", fields.change],
                        ["Change rate", fields.changeRate],
                      ].map(([label, field]) => (
                        <div key={field}>
                          <dt>{label}</dt>
                          <dd>
                            {resultText(
                              state.data!,
                              field,
                              state.data!.rows[0][field],
                            )}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  );
                })()}
            </>
          ) : chart.type === "table" ||
            (definition.query.comparison && !state.data.comparison) ? (
            <ResultTable
              data={state.data}
              orderAction={
                chart.type === "table" &&
                (activeDrill?.details ||
                  (!definition.query.metrics?.length &&
                    !definition.query.semantic)) &&
                definition.action &&
                onAction
                  ? {
                      field: definition.action.field,
                      open: (orderId) =>
                        onAction({ name: "openOrder", payload: { orderId } }),
                    }
                  : undefined
              }
              paginated={paginated && canAdvance}
              selectField={canDrill ? fields[depth] : undefined}
              onSelect={select}
            />
          ) : (
            <Plot
              chart={chart}
              data={state.data}
              hiddenFields={hiddenFields}
              onToggleSeries={(field) =>
                setVisibility((current) => {
                  const hidden =
                    current.definition === seriesDefinition
                      ? current.hidden
                      : [];
                  return {
                    definition: seriesDefinition,
                    hidden: hidden.includes(field)
                      ? hidden.filter((f) => f !== field)
                      : [...hidden, field],
                  };
                })
              }
              onShowAllSeries={() =>
                setVisibility({ definition: seriesDefinition, hidden: [] })
              }
              onSelect={select}
            />
          )}
          {details && chart.type !== "table" && (
            <section
              className="fb-detail"
              aria-label={`${chart.title} data details`}
            >
              <h4>Data details</h4>
              <ResultTable
                data={state.data}
                selectField={canDrill ? fields[depth] : undefined}
                onSelect={select}
              />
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
            {state.data.exportCsv !== false && (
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
            )}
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
export type ViewerController = {
  onAction: (fn: (action: ViewerAction) => void) => () => void;
  refresh: () => void;
  getState: () => ViewerState;
  setState: (patch: Partial<ViewerState> & { version: 1 }) => void;
  reset: () => void;
  subscribe: (listener: (state: ViewerState) => void) => () => void;
};
export type ConnectViewer = (
  dashboard: Dashboard,
  controller: ViewerController,
) => void | (() => void);
export function DashboardView({
  theme,
  single = false,
  start,
  connectViewer,
  dashboard,
  client,
  onFilterChange,
  onDateFilterChange,
  onDrillChange,
  onQueryStatus,
}: {
  dashboard: Dashboard;
  theme?: EmbedTheme;
  single?: boolean;
  start?: SelectionSnapshot;
  connectViewer?: ConnectViewer;
  client: DashboardClient;
  onFilterChange?: (filters: Filter[]) => void;
  onDateFilterChange?: (values: DateFilterValues) => void;
  onDrillChange?: (values: Record<string, ChartDrill>) => void;
  onQueryStatus?: (event: ChartQueryStatus) => void;
}) {
  const selectionKey = JSON.stringify([
    dashboard.id,
    dashboard.filters,
    dashboard.dateFilters,
    dashboard.charts.map((c) => [c.id, c.query, c.drilldown]),
  ]);
  const history = useSelectionHistory(selectionKey, start);
  const [refreshEpoch, refresh] = React.useReducer(
    (previous: number) => previous + 1,
    0,
  );
  const [actions, setActions] = useState<{
    dashboard: Dashboard;
    handler: (event: ViewerAction) => void;
  }>();
  const latest = useRef(history.snapshot);
  const listeners = useMemo(
    () => new Set<(state: ViewerState) => void>(),
    [dashboard],
  );
  const publicState = useRef<string | undefined>(undefined);
  React.useLayoutEffect(() => {
    latest.current = history.snapshot;
    const state = readSelection(dashboard, history.snapshot);
    const fingerprint = JSON.stringify(state);
    if (publicState.current !== fingerprint) {
      publicState.current = fingerprint;
      for (const fn of listeners) fn(state);
    }
  }, [history.snapshot, dashboard, listeners]);
  React.useLayoutEffect(() => {
    if (!connectViewer) return;
    const commit = (next: typeof history.snapshot, label: string) => {
      latest.current = next;
      history.commit(() => next, label);
    };
    return connectViewer(dashboard, {
      refresh,
      getState: () => readSelection(dashboard, latest.current),
      setState: (patch) =>
        commit(
          applySelection(dashboard, latest.current, patch),
          "Application filters",
        ),
      reset: () => commit({ values: {}, dates: {} }, "Reset all filters"),
      onAction(handler) {
        setActions({ dashboard, handler });
        return () =>
          setActions((old) => (old?.handler === handler ? undefined : old));
      },
      subscribe(listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    });
  }, [dashboard, selectionKey, listeners, connectViewer]);
  const { values, dates } = history.snapshot;
  const drills = useMemo(
    () => history.snapshot.drills ?? {},
    [history.snapshot.drills],
  );
  useEffect(() => {
    onDrillChange?.(drills);
  }, [drills, onDrillChange]);
  const dropDrills = (previous: typeof history.snapshot, ids: string[]) => {
    const next = Object.fromEntries(
      Object.entries(previous.drills ?? {}).filter(([id]) => !ids.includes(id)),
    );
    return Object.keys(next).length ? next : undefined;
  };
  const dateValues = useMemo<DateFilterValues>(
    () =>
      Object.fromEntries(
        (dashboard.dateFilters ?? []).map((f) => [
          f.id,
          Object.hasOwn(dates, f.id) ? dates[f.id] : defaultDateFilterValue(f),
        ]),
      ),
    [selectionKey, dates],
  );
  useEffect(() => {
    onDateFilterChange?.(dateValues);
  }, [dateValues, onDateFilterChange]);
  const setValues = (
    next:
      | Record<string, string>
      | ((previous: Record<string, string>) => Record<string, string>),
    label = "Clear dimension filters",
    group?: string,
  ) => {
    history.commit(
      (previous) => {
        const values = Object.fromEntries(
          Object.entries(
            typeof next === "function" ? next(previous.values) : next,
          ).filter(([, value]) => value.trim()),
        );
        const changed = (dashboard.filters ?? []).filter(
          (f) => values[f.field] !== previous.values[f.field],
        );
        const ids = dashboard.charts
          .filter((c) =>
            dashboardFilterBindings(dashboard, c.id).some((b) =>
              changed.some((f) => f.field === b.control.field),
            ),
          )
          .map((c) => c.id);
        return { ...previous, values, drills: dropDrills(previous, ids) };
      },
      label,
      group,
    );
  };
  const filters = useMemo<Filter[]>(
    () =>
      (dashboard.filters ?? [])
        .filter(
          (f) => Object.hasOwn(values, f.field) && values[f.field]?.trim(),
        )
        .map((f) => ({
          field: f.field,
          op: f.op ?? "eq",
          value:
            f.type === "number" ? Number(values[f.field]) : values[f.field],
        })),
    [values, selectionKey],
  );
  useEffect(() => {
    onFilterChange?.(filters);
  }, [filters, onFilterChange]);
  const collapseControls =
    (theme ?? dashboard.theme)?.controls === "collapsed" &&
    !!(
      dashboard.filters?.length ||
      dashboard.dateFilters?.length ||
      dashboard.charts.some((c) => c.drilldown)
    );
  const controls = (
    <>
      {!!dashboard.filters?.length && (
        <form className="fb-filters" onSubmit={(e) => e.preventDefault()}>
          {dashboard.filters.map((f) => (
            <label key={f.field}>
              {f.label}
              <input
                maxLength={4096}
                aria-label={f.label}
                placeholder={`All ${f.label.toLowerCase()}`}
                type={f.type === "number" ? "number" : "text"}
                value={Object.hasOwn(values, f.field) ? values[f.field] : ""}
                onFocus={history.endGroup}
                onBlur={history.endGroup}
                onChange={(e) => {
                  const value = e.target.value;
                  setValues(
                    (v) => ({ ...v, [f.field]: value }),
                    `${f.label}: ${value || "All"}`,
                    `input:${f.field}`,
                  );
                }}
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
      {!!dashboard.dateFilters?.length && (
        <div className="fb-date-filters">
          {dashboard.dateFilters.map((control) => (
            <DateControl
              key={JSON.stringify([control, dateValues[control.id]])}
              control={control}
              value={dateValues[control.id]}
              onChange={(value) =>
                history.commit(
                  (previous) => {
                    const dates = { ...previous.dates };
                    if (
                      value === undefined ||
                      JSON.stringify(value) ===
                        JSON.stringify(defaultDateFilterValue(control))
                    )
                      delete dates[control.id];
                    else
                      Object.defineProperty(dates, control.id, {
                        value,
                        enumerable: true,
                        configurable: true,
                        writable: true,
                      });
                    return {
                      ...previous,
                      dates,
                      drills: dropDrills(
                        previous,
                        control.targets.map((t) => t.chartId),
                      ),
                    };
                  },
                  `${control.label}: ${dateSelectionLabel(value === undefined ? defaultDateFilterValue(control) : value)}`,
                )
              }
            />
          ))}
        </div>
      )}
      {!!(
        dashboard.filters?.length ||
        dashboard.dateFilters?.length ||
        dashboard.charts.some((c) => c.drilldown)
      ) && (
        <FilterHistory
          dashboard={dashboard}
          filters={filters}
          dates={dateValues}
          history={history}
        />
      )}
    </>
  );
  return (
    <div
      style={themeStyle(theme ?? dashboard.theme)}
      className={single ? "fb-dashboard fb-single" : "fb-dashboard"}
    >
      {!single && (
        <header className="fb-dashboard-head">
          <div>
            <span className="fb-eyebrow">
              {dashboard.preview
                ? `Draft preview · v${dashboard.preview.draftVersion} · Unpublished`
                : "LIVE DASHBOARD"}
            </span>
            <h2>{dashboard.title}</h2>
            {dashboard.description && <p>{dashboard.description}</p>}
          </div>
          <span className="fb-live">
            <i /> Connected data
          </span>
        </header>
      )}
      {collapseControls ? (
        <details className="fb-controls">
          <summary>Dashboard controls</summary>
          {controls}
        </details>
      ) : (
        controls
      )}
      {!dashboard.charts.length && (
        <p role="status">No charts are available for your access level.</p>
      )}
      <div className="fb-chart-grid">
        {dashboard.charts.map((chart) => (
          <ChartPanel
            refreshEpoch={refreshEpoch}
            key={chart.id}
            chart={chart}
            onAction={
              actions?.dashboard === dashboard &&
              dashboard.permissions?.actions?.includes("openOrder")
                ? actions.handler
                : undefined
            }
            drill={
              Object.hasOwn(drills, chart.id) ? drills[chart.id] : undefined
            }
            onDrill={(value) =>
              history.commit(
                (previous) => {
                  const drills = { ...previous.drills };
                  if (!value || (!value.values.length && !value.details))
                    delete drills[chart.id];
                  else
                    Object.defineProperty(drills, chart.id, {
                      value,
                      enumerable: true,
                      configurable: true,
                      writable: true,
                    });
                  return { ...previous, drills };
                },
                `${chart.title}: ${value?.details ? "source rows" : value?.values.length ? value.values.map((v) => (v === null ? "Missing" : String(v))).join(" → ") : "overview"}`,
              )
            }
            dashboardId={dashboard.id}
            client={client}
            filters={filters.filter((f) =>
              dashboardFilterBindings(dashboard, chart.id).some(
                ({ control }) => control.field === f.field,
              ),
            )}
            dateFilters={Object.fromEntries(
              (dashboard.dateFilters ?? [])
                .filter((f) => f.targets.some((t) => t.chartId === chart.id))
                .map((f) => [f.id, dateValues[f.id]]),
            )}
            onQueryStatus={onQueryStatus}
            onSelect={(field, value) => {
              const filter = dashboardClickFilter(dashboard, chart.id, field);
              if (
                filter &&
                value != null &&
                (filter.type !== "number" || Number.isFinite(Number(value))) &&
                (typeof value === "string" || typeof value === "number")
              )
                setValues(
                  (v) => ({ ...v, [filter.field]: String(value) }),
                  `${filter.label}: ${String(value)}`,
                );
            }}
          />
        ))}
      </div>
    </div>
  );
}
export type EmbedStatus =
  | { status: "loading" | "loaded"; dashboardId: string }
  | {
      status: "error";
      dashboardId: string;
      httpStatus: number;
      accessDenied: boolean;
    };

type SavedChartTarget = { chartId: string; type?: "metric" | "table" };
function onlyChart(
  dashboard: Dashboard,
  target: SavedChartTarget,
): Dashboard | undefined {
  const chart = dashboard.charts.find((c) => c.id === target.chartId);
  if (!chart || (target.type && target.type !== chart.type)) return;
  const controls = new Set(
    dashboardFilterBindings(dashboard, chart.id).map((b) => b.control.field),
  );
  return {
    ...dashboard,
    charts: [chart],
    bookmarkFingerprint: undefined,
    filters: dashboard.filters?.filter((f) => controls.has(f.field)),
    dateFilters: dashboard.dateFilters?.filter((f) =>
      f.targets.some((t) => t.chartId === chart.id),
    ),
  };
}
export function EmbeddedDashboard({
  theme,
  target,
  prepareSelection,
  connectViewer,
  dashboardId,
  baseUrl,
  token,
  refreshKey,
  onStatusChange,
  onFilterChange,
  onDateFilterChange,
  onDrillChange,
  onQueryStatus,
}: {
  dashboardId: string;
  baseUrl: string;
  token: string;
  theme?: EmbedTheme;
  target?: SavedChartTarget;
  refreshKey?: string;
  prepareSelection?: (
    dashboard: Dashboard,
    signal: AbortSignal,
  ) => Promise<SelectionSnapshot>;
  connectViewer?: ConnectViewer;
  onStatusChange?: (event: EmbedStatus) => void;
  onFilterChange?: (filters: Filter[]) => void;
  onDateFilterChange?: (values: DateFilterValues) => void;
  onDrillChange?: (values: Record<string, ChartDrill>) => void;
  onQueryStatus?: (event: ChartQueryStatus) => void;
}) {
  const [status, setStatus] = useState<EmbedStatus>();
  const statusCallback = useRef(onStatusChange);
  useEffect(() => {
    statusCallback.current = onStatusChange;
  }, [onStatusChange]);
  useEffect(() => {
    if (status) statusCallback.current?.(status);
  }, [status]);
  const client = useMemo(
    () => createClient({ baseUrl, token }),
    [baseUrl, token, refreshKey],
  );
  const [loaded, setLoaded] = useState<{
    start?: SelectionSnapshot;
    restoreKey?: string;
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
    const abort = new AbortController();
    setStatus({ status: "loading", dashboardId });
    client
      .getDashboard(dashboardId)
      .then(async (dashboard) => {
        if (!active) return;
        const start = await prepareSelection?.(dashboard, abort.signal);
        if (active) {
          setFailure(undefined);
          setLoaded((previous) => ({
            dashboard,
            client,
            dashboardId,
            baseUrl,
            start,
            restoreKey: start ? refreshKey : previous?.restoreKey,
          }));
          setStatus({ status: "loaded", dashboardId });
        }
      })
      .catch((e) => {
        if (active) {
          // Explicit navigation must never fall back to a previous bookmark.
          // A failed ordinary renewal keeps same-scope selections hidden for retry.
          if (prepareSelection) setLoaded(undefined);
          setFailure({
            client,
            dashboardId,
            message:
              e instanceof Error ? e.message : "Unable to load dashboard",
          });
          const httpStatus = e instanceof ApiError ? e.status : 0;
          setStatus({
            status: "error",
            dashboardId,
            httpStatus,
            accessDenied: httpStatus === 401 || httpStatus === 403,
          });
        }
      });
    return () => {
      active = false;
      abort.abort();
    };
  }, [client, dashboardId, baseUrl, prepareSelection, refreshKey]);
  const view = useMemo(
    () =>
      loaded &&
      (target ? onlyChart(loaded.dashboard, target) : loaded.dashboard),
    [loaded, target?.chartId, target?.type],
  );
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
        {ready && !error && !view && (
          <p role="alert">Chart unavailable for this session or component.</p>
        )}
        {loaded && view && (
          <DashboardView
            theme={theme}
            single={!!target}
            key={JSON.stringify([
              loaded.baseUrl,
              loaded.dashboardId,
              loaded.dashboard.viewerScope,
              loaded.restoreKey,
              target?.chartId,
            ])}
            start={loaded.start}
            dashboard={view}
            connectViewer={ready && !error ? connectViewer : undefined}
            client={loaded.client}
            onFilterChange={ready && !error ? onFilterChange : undefined}
            onDateFilterChange={
              ready && !error ? onDateFilterChange : undefined
            }
            onDrillChange={ready && !error ? onDrillChange : undefined}
            onQueryStatus={ready && !error ? onQueryStatus : undefined}
          />
        )}
      </div>
    </>
  );
}

export type SavedChartProps = Omit<
  React.ComponentProps<typeof EmbeddedDashboard>,
  "target" | "prepareSelection"
> & { chartId: string };
export function Chart({ chartId, ...props }: SavedChartProps) {
  return <EmbeddedDashboard key={chartId} {...props} target={{ chartId }} />;
}
export function MetricCard({ chartId, ...props }: SavedChartProps) {
  return (
    <EmbeddedDashboard
      key={chartId}
      {...props}
      target={{ chartId, type: "metric" }}
    />
  );
}
export function DataTable({ chartId, ...props }: SavedChartProps) {
  return (
    <EmbeddedDashboard
      key={chartId}
      {...props}
      target={{ chartId, type: "table" }}
    />
  );
}
