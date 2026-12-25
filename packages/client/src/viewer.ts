import { createRequest, type ClientOptions } from "./transport.js";
import { viewerMethods } from "./viewer-methods.js";
export { ApiError, type ClientOptions } from "./transport.js";
export { queryResultToCsv, type CsvExport } from "./csv.js";
export type {
  AnalyticsQuery,
  AnalyticsResult,
  AnalyticsCatalog,
  QueryResult,
  Filter,
  DateFilterValues,
  ChartDrill,
} from "@flash_board/schema";

/** Supply a viewer session issued by your backend. The server enforces all permissions. */
export function createViewerClient(options: ClientOptions) {
  return viewerMethods(createRequest(options));
}
export type ViewerClient = ReturnType<typeof createViewerClient>;
