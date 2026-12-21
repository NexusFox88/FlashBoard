import type {
  AnalyticsQuery,
  AnalyticsResult,
  AnalyticsCatalog,
  QueryRun,
  QueryRunPage,
  DraftInput,
  ReleaseOptions,
  ReleaseDraft,
  AssetRelease,
  DraftCheck,
  DraftPreviewInput,
  DraftPreview,
} from "@flash_board/schema";
import {
  databaseFailureSchema,
  validationIssuesSchema,
  assetRestoreOptionsSchema,
} from "@flash_board/schema";
import { queryResultToCsv, type CsvExport } from "./csv.js";
export { queryResultToCsv, type CsvExport } from "./csv.js";
import type {
  SemanticView,
  SemanticViewInput,
  SemanticCheckInput,
  SemanticGrainCheck,
  MetricSearch,
  MetricSearchResult,
  MetricDetail,
  SqlValidateInput,
  SqlPreviewInput,
  SqlValidation,
  SqlPreview,
  DatasetInput,
  ConnectionUpdateInput,
  QueryExecutionInput,
  SqlValues,
  Catalog,
  InputSchemaName,
  InputSchemaDocument,
  QueryValidation,
  DashboardValidation,
  ConnectorDescriptor,
  Connection,
  Dashboard,
  DashboardInput,
  Dataset,
  DatasetCheck,
  EmbedInput,
  EmbedSession,
  EmbedRevocation,
  Filter,
  DateFilterValues,
  ChartDrill,
  Query,
  QueryResult,
  ServiceCredentialInput,
  ServiceCredential,
  IssuedServiceCredential,
  AssetKind,
  AssetRevision,
  AssetHistory,
  AssetSnapshot,
  AssetDifference,
  AssetRestoreOptions,
  AuditPage,
} from "@flash_board/schema";
export type * from "@flash_board/schema";

/** Server errors preserve machine-readable codes without exposing request credentials. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
  get validationIssues() {
    if (this.code !== "VALIDATION_ERROR") return undefined;
    const result = validationIssuesSchema.safeParse(this.details);
    return result.success ? result.data : undefined;
  }
  get databaseFailure() {
    if (this.code !== "DATABASE_ERROR") return undefined;
    const result = databaseFailureSchema.safeParse(this.details);
    return result.success ? result.data : undefined;
  }
  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details === undefined ? {} : { details: this.details }),
        status: this.status,
        ...(this.requestId ? { requestId: this.requestId } : {}),
      },
    };
  }
}
export type ClientOptions = {
  baseUrl: string;
  token: string | (() => string);
  fetch?: typeof globalThis.fetch;
  /** Optional deadline for response headers and JSON body; milliseconds. */
  timeoutMs?: number;
};
export type ConnectionInput = { name: string; connectionString: string };

function revisionHeaders(options: {
  expectedVersion?: number;
  expectedRevision?: string;
}): Record<string, string> {
  if (!options || typeof options !== "object" || Array.isArray(options))
    throw new ApiError(
      0,
      "INVALID_CLIENT_OPTIONS",
      "Pass an options object containing expectedVersion or expectedRevision",
    );
  if (options.expectedVersion !== undefined) {
    if (
      options.expectedRevision !== undefined ||
      !Number.isSafeInteger(options.expectedVersion) ||
      options.expectedVersion < 1
    )
      throw new ApiError(
        0,
        "INVALID_CLIENT_OPTIONS",
        "Choose one positive asset version or one updatedAt revision",
      );
    return { "If-Match": `"v${options.expectedVersion}"` };
  }
  return options.expectedRevision === undefined
    ? {}
    : { "If-Match": JSON.stringify(options.expectedRevision) };
}
export function createClient(options: ClientOptions) {
  const timeoutMs = options.timeoutMs;
  if (
    timeoutMs !== undefined &&
    (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300000)
  )
    throw new ApiError(
      0,
      "INVALID_CLIENT_OPTIONS",
      "timeoutMs must be an integer from 1 to 300000.",
    );
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const transport = options.fetch ?? globalThis.fetch;
  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
    externalSignal?: AbortSignal,
  ): Promise<T> {
    const token =
      typeof options.token === "function" ? options.token() : options.token;
    const deadline =
      timeoutMs === undefined ? undefined : AbortSignal.timeout(timeoutMs);
    const signal =
      externalSignal && deadline
        ? AbortSignal.any([externalSignal, deadline])
        : (externalSignal ?? deadline);
    let requestId: string | undefined;
    const timeoutError = () =>
      new ApiError(
        0,
        externalSignal?.aborted ? "REQUEST_CANCELLED" : "REQUEST_TIMEOUT",
        externalSignal?.aborted
          ? "The request was cancelled."
          : "The API request exceeded its deadline. A write may already have completed; inspect saved state before retrying.",
        undefined,
        requestId,
      );
    let response: Response;
    try {
      response = await transport(`${baseUrl}/api${path}`, {
        method,
        headers: {
          ...headers,
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "error",
        ...(signal ? { signal } : {}),
      });
    } catch {
      if (signal?.aborted) throw timeoutError();
      throw new ApiError(
        0,
        "NETWORK_ERROR",
        "Unable to reach the Flashboard API. Check BASE_URL and server availability.",
      );
    }
    const receivedId = response.headers.get("x-request-id");
    if (receivedId && /^[0-9a-f-]{36}$/i.test(receivedId))
      requestId = receivedId;
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      if (signal?.aborted) throw timeoutError();
      throw new ApiError(
        response.status,
        "INVALID_RESPONSE",
        "The API returned a non-JSON response.",
        undefined,
        requestId,
      );
    }
    if (!response.ok) {
      const error = (
        data as {
          error?: { code?: unknown; message?: unknown; details?: unknown };
        } | null
      )?.error;
      throw new ApiError(
        response.status,
        typeof error?.code === "string" ? error.code : "HTTP_ERROR",
        typeof error?.message === "string"
          ? error.message
          : "The API request failed.",
        error?.details,
        requestId,
      );
    }
    return data as T;
  }
  const segment = encodeURIComponent;
  const runPath = (dashboardId?: string) =>
    dashboardId ? `/dashboards/${segment(dashboardId)}/runs` : "/runs";
  return {
    listRuns: (dashboardId?: string) =>
      request<QueryRunPage>("GET", runPath(dashboardId)),
    getRun: (id: string, dashboardId?: string) =>
      request<QueryRun>("GET", `${runPath(dashboardId)}/${segment(id)}`),
    cancelRun: (id: string, dashboardId?: string) =>
      request<QueryRun>(
        "POST",
        `${runPath(dashboardId)}/${segment(id)}/cancel`,
        {},
      ),
    listMetrics: (input: MetricSearch = {}) =>
      request<MetricSearchResult>(
        "GET",
        `/metrics?${new URLSearchParams(
          Object.entries(input)
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => [key, String(value)]),
        )}`,
      ),
    getMetric: (viewId: string, metricId: string) =>
      request<MetricDetail>(
        "GET",
        `/semantic-views/${segment(viewId)}/metrics/${segment(metricId)}`,
      ),
    listSemanticViews: (search = "") =>
      request<SemanticView[]>(
        "GET",
        `/semantic-views?search=${encodeURIComponent(search)}`,
      ),
    getSemanticView: (id: string) =>
      request<SemanticView>("GET", `/semantic-views/${segment(id)}`),
    checkSemanticView: (id: string, input: SemanticCheckInput = {}) =>
      request<SemanticGrainCheck>(
        "POST",
        `/semantic-views/${segment(id)}/check`,
        input,
      ),
    createSemanticView: (input: SemanticViewInput) =>
      request<SemanticView>("POST", "/semantic-views", input),
    updateSemanticView: (
      id: string,
      input: SemanticViewInput,
      options?: { expectedVersion?: number },
    ) =>
      request<SemanticView>(
        "PUT",
        `/semantic-views/${segment(id)}`,
        input,
        revisionHeaders(options ?? {}),
      ),
    deleteSemanticView: (id: string) =>
      request<{ deleted: true; id: string }>(
        "DELETE",
        `/semantic-views/${segment(id)}`,
      ),
    semanticViewUsage: (id: string) =>
      request<{
        viewId: string;
        datasetId: string;
        usages: { dashboardId: string; chartId: string; metricIds: string[] }[];
        relationships: { viewId: string; relationshipId: string }[];
      }>("GET", `/semantic-views/${segment(id)}/usage`),
    getAssetRevision: (kind: AssetKind, id: string) =>
      request<AssetRevision>("GET", `/assets/${segment(kind)}/${segment(id)}`),
    createDraft: (input: DraftInput) =>
      request<ReleaseDraft>("POST", "/drafts", input),
    listDrafts: () => request<ReleaseDraft[]>("GET", "/drafts"),
    getDraft: (id: string) =>
      request<ReleaseDraft>("GET", `/drafts/${segment(id)}`),
    updateDraft: (id: string, input: DraftInput, expectedVersion: number) =>
      request<ReleaseDraft>(
        "PUT",
        `/drafts/${segment(id)}`,
        input,
        revisionHeaders({ expectedVersion }),
      ),
    deleteDraft: (id: string, expectedVersion: number) =>
      request<{ id: string; deleted: true }>(
        "DELETE",
        `/drafts/${segment(id)}`,
        { expectedVersion },
      ),
    checkDraft: (id: string, options: ReleaseOptions) =>
      request<DraftCheck>("POST", `/drafts/${segment(id)}/check`, options),
    createProjectPreview: (
      id: string,
      input: ReleaseOptions & { dashboardId: string },
    ) =>
      request<import("@flash_board/schema").DraftEmbedSession>(
        "POST",
        "/drafts/" + segment(id) + "/project-preview",
        input,
      ),
    createDraftEmbed: (
      id: string,
      input: import("@flash_board/schema").DraftEmbedInput,
    ) =>
      request<import("@flash_board/schema").DraftEmbedSession>(
        "POST",
        `/drafts/${segment(id)}/embed`,
        input,
      ),
    previewDraft: (id: string, input: DraftPreviewInput) =>
      request<DraftPreview>("POST", `/drafts/${segment(id)}/preview`, input),
    publishDraft: (id: string, options: ReleaseOptions) =>
      request<AssetRelease>("POST", `/drafts/${segment(id)}/publish`, options),
    listReleases: () => request<AssetRelease[]>("GET", "/releases"),
    getRelease: (id: string) =>
      request<AssetRelease>("GET", `/releases/${segment(id)}`),
    rollbackRelease: (id: string, options: ReleaseOptions) =>
      request<AssetRelease>(
        "POST",
        `/releases/${segment(id)}/rollback`,
        options,
      ),
    listAssetHistory: (kind: AssetKind, id: string) =>
      request<AssetHistory>(
        "GET",
        `/assets/${segment(kind)}/${segment(id)}/history`,
      ),
    getAssetSnapshot: (kind: AssetKind, id: string, version: number) =>
      request<AssetSnapshot>(
        "GET",
        `/assets/${segment(kind)}/${segment(id)}/history/${segment(String(version))}`,
      ),
    diffAssetVersions: (
      kind: AssetKind,
      id: string,
      from: number,
      to: number,
    ) =>
      request<AssetDifference>(
        "GET",
        `/assets/${segment(kind)}/${segment(id)}/diff?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      ),
    restoreAssetVersion: async (
      kind: AssetKind,
      id: string,
      version: number,
      options: AssetRestoreOptions,
    ): Promise<Dataset | SemanticView | Dashboard> => {
      const parsed = assetRestoreOptionsSchema.safeParse(options);
      if (!parsed.success)
        throw new ApiError(
          0,
          "INVALID_CLIENT_OPTIONS",
          "Restore requires a positive expectedVersion and optional SQL validation context",
        );
      const snapshot = await request<AssetSnapshot>(
        "GET",
        `/assets/${segment(kind)}/${segment(id)}/history/${segment(String(version))}`,
      );
      if (
        snapshot.kind !== kind ||
        snapshot.id !== id ||
        snapshot.version !== version
      )
        throw new ApiError(
          0,
          "INVALID_SERVER_RESPONSE",
          "Historical definition identity does not match the request",
        );
      if (snapshot.deleted || !snapshot.definition)
        throw new ApiError(
          0,
          "ASSET_VERSION_DELETED",
          "Choose a retained non-deleted definition; restoration does not resurrect deleted assets",
        );
      const headers = revisionHeaders({
        expectedVersion: parsed.data.expectedVersion,
      });
      if (snapshot.kind === "dataset") {
        const { id: _, fields: __, ...input } = snapshot.definition;
        if (parsed.data.validation && !input.sql)
          throw new ApiError(
            0,
            "INVALID_CLIENT_OPTIONS",
            "Validation context requires a SQL dataset",
          );
        return request<Dataset>(
          "PUT",
          `/datasets/${segment(id)}`,
          {
            ...input,
            ...(parsed.data.validation
              ? { validation: parsed.data.validation }
              : {}),
          },
          headers,
        );
      }
      if (parsed.data.validation)
        throw new ApiError(
          0,
          "INVALID_CLIENT_OPTIONS",
          "Validation context applies only to SQL datasets",
        );
      if (snapshot.kind === "semanticView") {
        const { id: _, ...input } = snapshot.definition;
        return request<SemanticView>(
          "PUT",
          `/semantic-views/${segment(id)}`,
          input,
          headers,
        );
      }
      const {
        id: _,
        createdAt: __,
        updatedAt: ___,
        ...input
      } = snapshot.definition;
      return request<Dashboard>(
        "PUT",
        `/dashboards/${segment(id)}`,
        input,
        headers,
      );
    },
    listAudit: (after = 0, limit = 100) =>
      request<AuditPage>(
        "GET",
        `/audit?after=${encodeURIComponent(after)}&limit=${encodeURIComponent(limit)}`,
      ),
    createServiceCredential: (input: ServiceCredentialInput) =>
      request<IssuedServiceCredential>("POST", "/service-credentials", input),
    listServiceCredentials: () =>
      request<ServiceCredential[]>("GET", "/service-credentials"),
    revokeServiceCredential: (id: string) =>
      request<{ revoked: true; id: string }>(
        "DELETE",
        `/service-credentials/${segment(id)}`,
      ),
    deleteConnection: (id: string) =>
      request<{ deleted: true; id: string }>(
        "DELETE",
        `/connections/${segment(id)}`,
      ),
    deleteDataset: (id: string) =>
      request<{ deleted: true; id: string }>(
        "DELETE",
        `/datasets/${segment(id)}`,
      ),
    deleteDashboard: (id: string) =>
      request<{ deleted: true; id: string }>(
        "DELETE",
        `/dashboards/${segment(id)}`,
      ),
    health: () => request<{ status: "ok" }>("GET", "/health"),
    createConnection: (input: ConnectionInput) =>
      request<Connection>("POST", "/connections", input),
    updateConnection: (id: string, input: ConnectionUpdateInput) =>
      request<Connection>("PUT", `/connections/${segment(id)}`, input),
    listInputSchemas: () =>
      request<{ names: InputSchemaName[] }>("GET", "/schemas"),
    getInputSchema: (name: InputSchemaName) =>
      request<InputSchemaDocument>("GET", `/schemas/${segment(name)}`),
    validateSql: (input: SqlValidateInput) =>
      request<SqlValidation>("POST", "/sql/validate", input),
    previewSql: (input: SqlPreviewInput) =>
      request<SqlPreview>("POST", "/sql/preview", input),
    validateQuery: (input: Query) =>
      request<QueryValidation>("POST", "/query/validate", input),
    validateDashboard: (input: DashboardInput) =>
      request<DashboardValidation>("POST", "/dashboards/validate", input),
    listConnectors: () => request<ConnectorDescriptor[]>("GET", "/connectors"),
    getConnectionConnector: (id: string) =>
      request<ConnectorDescriptor>(
        "GET",
        `/connections/${segment(id)}/connector`,
      ),
    listConnections: () => request<Connection[]>("GET", "/connections"),
    testConnection: (id: string) =>
      request<{ ok: true }>("POST", `/connections/${segment(id)}/test`),
    catalog: (id: string) =>
      request<Catalog>("GET", `/connections/${segment(id)}/catalog`),
    createDataset: (input: DatasetInput) =>
      request<Dataset>("POST", "/datasets", input),
    updateDataset: (
      id: string,
      input: DatasetInput,
      options: { expectedVersion?: number } = {},
    ) =>
      request<Dataset>(
        "PUT",
        `/datasets/${segment(id)}`,
        input,
        revisionHeaders(options),
      ),
    checkDataset: (
      id: string,
      validation: { values?: SqlValues; identity?: SqlValues } = {},
    ) =>
      request<DatasetCheck>(
        "POST",
        `/datasets/${segment(id)}/check`,
        validation,
      ),
    listDatasets: () => request<Dataset[]>("GET", "/datasets"),
    diagnoseQuery: (input: QueryExecutionInput) =>
      request<import("@flash_board/schema").AuthorDiagnostic>(
        "POST",
        "/query/diagnose",
        input,
      ),
    query: (
      input: QueryExecutionInput,
      options: { signal?: AbortSignal } = {},
    ) => request<QueryResult>("POST", "/query", input, {}, options.signal),
    createDashboard: (input: DashboardInput) =>
      request<Dashboard>("POST", "/dashboards", input),
    listDashboards: () => request<Dashboard[]>("GET", "/dashboards"),
    analyticsCatalog: (id: string) =>
      request<AnalyticsCatalog>(
        "POST",
        `/dashboards/${segment(id)}/analytics/catalog`,
        {},
      ),
    queryAnalytics: (
      id: string,
      input: AnalyticsQuery,
      options: { signal?: AbortSignal } = {},
    ) =>
      request<AnalyticsResult>(
        "POST",
        `/dashboards/${segment(id)}/analytics/query`,
        input,
        {},
        options.signal,
      ),
    getDashboard: (id: string) =>
      request<Dashboard>("POST", `/dashboards/${segment(id)}/read`),
    updateDashboard: (
      id: string,
      input: DashboardInput,
      options: { expectedRevision?: string; expectedVersion?: number } = {},
    ) =>
      request<Dashboard>(
        "PUT",
        `/dashboards/${segment(id)}`,
        input,
        revisionHeaders(options),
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
      const result = await request<QueryResult>(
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
        page?: number;
        parameters?: SqlValues;
        dateFilters?: DateFilterValues;
        drill?: ChartDrill;
        explain?: boolean;
      } = {},
    ) => {
      const { signal, ...queryOptions } = options;
      return request<QueryResult>(
        "POST",
        `/dashboards/${segment(id)}/charts/${segment(chartId)}/query`,
        { filters: filters ?? [], ...queryOptions },
        {},
        signal,
      );
    },
    revokeEmbedSessions: (
      id: string,
      input: import("@flash_board/schema").EmbedSessionRevoke,
    ) =>
      request<{ dashboardId: string; revoked: number }>(
        "POST",
        `/dashboards/${segment(id)}/embed/sessions/revoke`,
        input,
      ),
    revokeEmbeds: (id: string) =>
      request<EmbedRevocation>(
        "POST",
        `/dashboards/${segment(id)}/embed/revoke`,
        {},
      ),
    createEmbed: (id: string, input: EmbedInput) =>
      request<EmbedSession>("POST", `/dashboards/${segment(id)}/embed`, input),
  };
}
export type FlashboardClient = ReturnType<typeof createClient>;
