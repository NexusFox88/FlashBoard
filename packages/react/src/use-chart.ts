"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  AnalyticsQuery,
  ChartDrill,
  DateFilterValues,
  Filter,
  QueryResult,
} from "@flash_board/schema";
import type { DashboardClient } from "./index.js";
let querySequence = 0;
export type ChartQueryStatus = {
  dashboardId: string;
  chartId: string;
  requestId: string;
  serverRequestId?: string;
  status: "loading" | "success" | "error";
};

export type ChartOptions = {
  client: DashboardClient;
  dashboardId: string;
  chartId: string;
  filters?: Filter[];
  dateFilters?: DateFilterValues;
  page?: number;
  drill?: ChartDrill;
  explain?: boolean;
  refreshEpoch?: number;
  onQueryStatus?: (event: ChartQueryStatus) => void;
};
/** Query one saved chart with a stable, viewer-scoped client. */
export function useChart({
  client,
  dashboardId,
  chartId,
  filters = [],
  dateFilters = {},
  page = 0,
  drill,
  explain = false,
  refreshEpoch = 0,
  onQueryStatus,
}: ChartOptions) {
  const selection = JSON.stringify([filters, dateFilters, drill]);
  const load = useMemo(
    () => (signal: AbortSignal) =>
      client.queryChart(dashboardId, chartId, filters, {
        signal,
        page,
        ...(explain ? { explain: true } : {}),
        ...(drill ? { drill } : {}),
        ...(Object.keys(dateFilters).length ? { dateFilters } : {}),
      }),
    [client, dashboardId, chartId, selection, page, explain, refreshEpoch],
  );
  return useResult(dashboardId, chartId, load, onQueryStatus);
}

export type AnalyticsOptions = {
  client: Pick<
    import("@flash_board/client/viewer").ViewerClient,
    "queryAnalytics"
  >;
  dashboardId: string;
  query: AnalyticsQuery;
  onQueryStatus?: (event: ChartQueryStatus) => void;
};
export function useAnalyticsQuery({
  client,
  dashboardId,
  query,
  onQueryStatus,
}: AnalyticsOptions) {
  const selection = JSON.stringify(query);
  const load = useMemo(
    () => (signal: AbortSignal) =>
      client.queryAnalytics(dashboardId, query, { signal }),
    [client, dashboardId, selection],
  );
  return useResult(dashboardId, query.viewId, load, onQueryStatus);
}
export function useMetric({
  metric,
  viewId,
  filters,
  range,
  baseline,
  explain,
  ...options
}: Omit<AnalyticsOptions, "query"> &
  Pick<
    AnalyticsQuery,
    "viewId" | "filters" | "range" | "baseline" | "explain"
  > & { metric: string }) {
  const result = useAnalyticsQuery({
    ...options,
    query: { viewId, metrics: [metric], filters, range, baseline, explain },
  });
  return { ...result, value: result.data?.rows[0]?.[metric] };
}
function useResult<T extends QueryResult>(
  dashboardId: string,
  chartId: string,
  load: (signal: AbortSignal) => Promise<T>,
  onQueryStatus?: ChartOptions["onQueryStatus"],
) {
  const [result, setResult] = useState<{
    request?: object;
    loading: boolean;
    data?: T;
    error?: string;
    code?: string;
  }>({ loading: true });
  const callback = useRef(onQueryStatus);
  useEffect(() => {
    callback.current = onQueryStatus;
  }, [onQueryStatus]);
  const [queryEvent, setQueryEvent] = useState<ChartQueryStatus>();
  useEffect(() => {
    if (queryEvent) callback.current?.(queryEvent);
  }, [queryEvent]);
  const [retry, setRetry] = useState(0);

  const request = useMemo(() => ({ load }), [load, retry]);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const event = {
      dashboardId,
      chartId: chartId,
      requestId: `query-${++querySequence}`,
    };
    setQueryEvent({ ...event, status: "loading" });
    setResult({ request, loading: true });
    request
      .load(controller.signal)
      .then((data) => {
        if (active) {
          setResult({ request, loading: false, data });
          setQueryEvent({
            ...event,
            status: "success",
            ...(data.execution
              ? { serverRequestId: data.execution.requestId }
              : {}),
          });
        }
      })
      .catch((e) => {
        if (active) {
          setQueryEvent({
            ...event,
            status: "error",
            ...(e && typeof e.requestId === "string"
              ? { serverRequestId: e.requestId }
              : {}),
          });
          setResult({
            request,
            loading: false,
            code: typeof e?.code === "string" ? e.code : "QUERY_FAILED",
            error:
              e instanceof Error
                ? `${e.message}${"requestId" in e && typeof e.requestId === "string" ? ` (Request ${e.requestId})` : ""}`
                : String(e),
          });
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [dashboardId, chartId, request]);

  const state = result.request === request ? result : { loading: true };
  return {
    loading: state.loading,
    error: state.error,
    code: state.code,
    data: state.data,
    retry: () => setRetry((n) => n + 1),
  };
}

/** Use instead of useChart when the saved chart also needs an explanation. */
export function useExplanation(options: Omit<ChartOptions, "explain">) {
  const result = useChart({ ...options, explain: true });
  return { ...result, explanation: result.data?.explanation };
}
