import type {
  AnalyticsQuery,
  AnalyticsResult,
  AnalyticsCatalog,
  DateFilterValues,
  Filter,
  ChartDrill,
  Dashboard,
  QueryResult,
  SqlValues,
} from "@flash_board/schema";
import { ApiError, type createRequest } from "./transport.js";
import { queryResultToCsv, type CsvExport } from "./csv.js";

export function viewerMethods(request: ReturnType<typeof createRequest>) {
  const segment = encodeURIComponent;
  // Reject malformed successful responses before rendering data or exporting CSV.
  async function tabular<T extends QueryResult>(
    ...args: Parameters<typeof request>
  ): Promise<T> {
    const value = await request<T>(...args);
    if (
      !Array.isArray(value?.columns) ||
      !value.columns.every((column) => typeof column === "string") ||
      !Array.isArray(value.rows) ||
      value.rowCount !== value.rows.length ||
      typeof value.truncated !== "boolean" ||
      !value.rows.every(
        (row) => row !== null && typeof row === "object" && !Array.isArray(row),
      )
    ) {
      throw new ApiError(
        0,
        "INVALID_RESPONSE",
        "Expected a tabular query result.",
      );
    }
    return value;
  }
  return {
    analyticsCatalog: (id: string, options: { signal?: AbortSignal } = {}) =>
      request<AnalyticsCatalog>(
        "POST",
        `/dashboards/${segment(id)}/analytics/catalog`,
        {},
        {},
        options.signal,
      ),
    queryAnalytics: (
      id: string,
      input: AnalyticsQuery,
      options: { signal?: AbortSignal } = {},
    ) =>
      tabular<AnalyticsResult>(
        "POST",
        `/dashboards/${segment(id)}/analytics/query`,
        input,
        {},
        options.signal,
      ),
    getDashboard: (id: string, options: { signal?: AbortSignal } = {}) =>
      request<Dashboard>(
        "POST",
        `/dashboards/${segment(id)}/read`,
        undefined,
        {},
        options.signal,
      ),
    exportChart: async (
      id: string,
      chartId: string,
      filters?: Filter[],
      options: {
        page?: number;
        parameters?: SqlValues;
        dateFilters?: DateFilterValues;
        drill?: ChartDrill;
        explain?: boolean;
      } = {},
    ): Promise<CsvExport> => {
      const result = await tabular<QueryResult>(
        "POST",
        `/dashboards/${segment(id)}/charts/${segment(chartId)}/query`,
        { filters: filters ?? [], ...options },
        { Accept: "application/vnd.flashboard.export+json, application/json" },
      );
      if (result.exportCsv === false)
        throw new ApiError(
          403,
          "VIEWER_OPERATION_DENIED",
          "This session cannot export CSV",
        );
      return {
        format: "csv",
        content: queryResultToCsv(result),
        columns: result.columns,
        rowCount: result.rowCount,
        truncated: result.truncated,
      };
    },
    queryChart: (
      id: string,
      chartId: string,
      filters?: Filter[],
      options: {
        signal?: AbortSignal;
        replayOf?: string;
        page?: number;
        parameters?: SqlValues;
        dateFilters?: DateFilterValues;
        drill?: ChartDrill;
        explain?: boolean;
      } = {},
    ) => {
      const { signal, ...queryOptions } = options;
      return tabular<QueryResult>(
        "POST",
        `/dashboards/${segment(id)}/charts/${segment(chartId)}/query`,
        { filters: filters ?? [], ...queryOptions },
        {},
        signal,
      );
    },
  };
}
