import { useEffect, useMemo, useRef, useState } from "react";
import type {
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
  const [result, setResult] = useState<{
    request?: object;
    loading: boolean;
    data?: QueryResult;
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

  const selection = JSON.stringify([filters, dateFilters, drill]);
  const request = useMemo(
    () => ({ filters, dateFilters, drill }),
    [
      client,
      dashboardId,
      chartId,
      selection,
      page,
      explain,
      refreshEpoch,
      retry,
    ],
  );
  const {
    filters: activeFilters,
    dateFilters: activeDateFilters,
    drill: activeDrill,
  } = request;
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
    client
      .queryChart(dashboardId, chartId, activeFilters, {
        signal: controller.signal,
        page,
        ...(explain ? { explain: true } : {}),
        ...(activeDrill ? { drill: activeDrill } : {}),
        ...(Object.keys(activeDateFilters).length
          ? { dateFilters: activeDateFilters }
          : {}),
      })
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
  }, [
    client,
    dashboardId,
    chartId,
    explain,
    activeFilters,
    activeDateFilters,
    activeDrill,
    retry,
    request,
    page,
  ]);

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
