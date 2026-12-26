import { ChartTraces } from "./chart-traces.js";
import {
  openOperations,
  operationsQuery,
  type Operation,
} from "./operations.js";
import { ReleaseProtection, reviewInput } from "./release-protection.js";
import {
  planAnalytics,
  publicCatalog,
  describeAnalytics,
  validateScope,
} from "./viewer-analytics.js";
import {
  restrictPermissions,
  authorizeChart,
  viewerDashboard,
  viewerScope,
  previewTenantScope,
} from "./viewer-permissions.js";
import { authorTrace, type AuthorTrace } from "./data/author-diagnostics.js";
import {
  accessKeyHash,
  pruneEmbedSessions,
  validEmbedSession,
} from "./embed-sessions.js";
import { createHash } from "node:crypto";
import { QueryRuntime, type RunEntry } from "./query-runtime.js";
import { databaseExecution } from "./data/execution-context.js";
import { parseMetadata, type State } from "./metadata.js";
import {
  draftInputSchema,
  releaseOptionsSchema,
  draftPreviewSchema,
  draftEmbedSchema,
  type EmbedInput,
  type ReleaseDraft,
  type ReleaseOptions,
} from "@flash_board/schema";
import {
  asset,
  snapshot,
  put,
  component,
  draftOverlay,
  connectionsFor,
  requireConnections,
  makeDraft,
  assertDraft,
  graphFingerprint,
  releaseDiff,
  metricImpact,
  makeRelease,
  rollbackOverlay,
  datasetDefinition,
} from "./releases.js";
import {
  sqlResultFields,
  changedSqlFields,
  queryUsesSqlFields,
} from "./data/sql-fields.js";
import {
  compileSqlDefinition,
  bindSqlTemplate,
  compileSqlDatasetQuery,
  sqlQueryShape,
  resolveSqlValues,
} from "./data/sql-authoring.js";
import { ResultBudget } from "./data/result-budget.js";
import { embedSignature, verifyEmbedSignature } from "./embed-signing.js";
import { inspectDatasetCatalog } from "./data/dataset-catalog.js";
import { readJsonBody } from "./request-body.js";
import { loadConfig, type ServerConfig } from "./config.js";
export { loadConfig, type ServerConfig } from "./config.js";
import { failureDetails } from "./data/failure.js";
import {
  encryptCredential as encrypt,
  decryptCredential as decrypt,
} from "./credential-crypto.js";
import { openConfiguredMetadataStore } from "./metadata-store.js";
export {
  readMetadataBytes,
  readMetadataSnapshot,
} from "./metadata-snapshot.js";
import { frontend } from "./frontend.js";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ApiError, fail } from "./errors.js";
import { RoutingExecutor, type DataAdapter } from "./data/registry.js";
import type { DataExecutor } from "./data/executor.js";
import { UpstreamExecutor } from "./data/upstream.js";
export { UpstreamExecutor } from "./data/upstream.js";
export { compileQuery } from "./data/structured-query.js";
export { sqlDialects } from "./data/dialects.js";
export type { SqlDialect } from "./data/sql-dialect.js";
export type { DataExecutor } from "./data/executor.js";
export type { DataAdapter } from "./data/registry.js";
import { z, ZodError } from "zod";
import { AsyncLocalStorage } from "node:async_hooks";
import {
  advanceAssetRevisions,
  appendAudit,
  assertAssetVersion,
  auditPage,
  mutationAction,
  mutationTarget,
  newAuditContext,
  revisionOf,
  type AuditContext,
} from "./asset-audit.js";
import {
  authenticateService,
  authorizeServiceResources,
  checkServiceScopes,
  issueServiceCredential,
  publicCredential,
  visibleConnection,
  visibleDashboard,
} from "./service-credentials.js";
import type { StoredServiceCredential } from "./service-credentials.js";
import {
  compileGrainStatement,
  compileGrainGuardedQuery,
  unwrapGuardedResult,
  checkedGrainDuplicate,
  supportsCheckedQuery,
} from "./data/checked-query.js";
import { grainCheckQueries, checkedCount } from "./data/semantic-grain.js";
import {
  semanticQueryContext,
  semanticQueryViewIds,
  semanticQueryDatasetIds,
} from "./data/semantic-lookups.js";
import { explainMetrics, explainSource } from "./chart-explanation.js";
import { metricGraph, metricSummary } from "./metric-catalog.js";
import {
  captureAssetHistory,
  assetHistory,
  assetSnapshot,
  assetDifference,
} from "./asset-history.js";
import {
  sqlValidateInputSchema,
  sqlPreviewInputSchema,
  validationIssues,
  querySchema,
  queryExecutionInputSchema,
  sqlDatasetValidationSchema,
  type SqlValues,
  type SqlDefinition,
  type SemanticView,
  semanticViewInputSchema,
  metricSearchSchema,
  type MetricSummary,
  type MetricDetail,
  validateSemanticView,
  validateSemanticRelationships,
  resolveSemanticQuery,
  resolveTimeRange,
  freezeTimeRange,
  resolveQueryComparison,
  comparisonFields,
  calendarMissingFields,
  applyDateFilters,
  dashboardFilterBindings,
  mapDashboardFilters,
  DimensionFilterError,
  DrillError,
  drillFields,
  resolveChartDrill,
  sourceDetailQuery,
  validateChartDrill,
  type SourceDetails,
  type ChartExplanation,
  DateFilterError,
  SemanticError,
  type DatasetInput,
  analyticsQuerySchema,
  chartQueryInputSchema,
  connectionInputSchema as connectionInput,
  connectionUpdateInputSchema as connectionUpdateInput,
  datasetInputSchema as datasetInput,
  inputSchemaNameSchema,
  describeInputSchema,
  queryOutputFields,
  dashboardInputSchema,
  embedInputSchema,
  embedSessionRevokeSchema,
  filterSchema,
  type Query,
  type Filter,
  type Dashboard,
  type Dataset,
  type Catalog,
  type QueryResult,
  serviceCredentialInputSchema,
} from "@flash_board/schema";

interface Claims {
  theme?: EmbedInput["theme"];
  controlOrigin?: string;
  permissions?: EmbedInput["permissions"];
  viewerScope?: string;
  draft?: { draftId: string; draftVersion: number };
  sessionId?: string;
  quotaKey?: string;
  v: 1;
  dashboardId: string;
  exp: number;
  allowedOrigins: string[];
  rowFilters: Filter[];
  identity?: Record<string, SqlValues>;
  revision: string;
}
function equal(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(value));
}

function jsonDashboard(res: ServerResponse, status: number, value: Dashboard) {
  res.setHeader("ETag", JSON.stringify(value.updatedAt));
  res.setHeader(
    "Access-Control-Expose-Headers",
    "ETag, X-Request-Id, Retry-After",
  );
  json(res, status, value);
}

export async function createServer(
  overrides: Partial<ServerConfig> = {},
  dependencies: {
    executor?: DataExecutor;
    adapters?: DataAdapter[];
    queryClock?: () => number;
  } = {},
): Promise<http.Server> {
  if (dependencies.executor && dependencies.adapters)
    throw new Error(
      "Choose either a single executor override or registered adapters",
    );
  const routing = new RoutingExecutor(
    (ds) => decrypt(connection(ds.connectionId).secret, key),
    dependencies.adapters,
  );
  const config = loadConfig(overrides),
    key = Buffer.from(config.connectionKey, "base64");
  if (config.upstream && (dependencies.executor || dependencies.adapters))
    throw new Error(
      "Choose configured upstream execution or injected executors, not both",
    );
  const upstream = config.upstream
    ? new UpstreamExecutor(
        config.upstream.python,
        config.upstream.schemas,
        config.upstream.timeoutMs,
      )
    : undefined;
  const executor: DataExecutor = dependencies.executor ?? upstream ?? routing;
  if (executor instanceof UpstreamExecutor) await executor.ready();
  const bodies = new WeakMap<IncomingMessage, Promise<unknown>>();
  const body = (req: IncomingMessage) => {
    let value = bodies.get(req);
    if (!value) {
      value = readJsonBody(req, config.bodyTimeoutMs);
      bodies.set(req, value);
    }
    return value;
  };
  const traces = new ChartTraces();
  const services = new WeakMap<IncomingMessage, StoredServiceCredential>();
  const requestIdentity = new AsyncLocalStorage<{
    service?: StoredServiceCredential;
    token?: string;
    embed?: Claims;
    audit: AuditContext;
    preview?: { state: State; check: () => void };
    releasePreparation?: boolean;
    execution: {
      controller: AbortController;
      run?: RunEntry;
      runError?: string;
    };
  }>();
  const serveFrontend = config.staticDir
    ? await frontend(config.staticDir, config.embedParentOrigins)
    : undefined;
  const store = await openConfiguredMetadataStore(
    config.dataDir,
    config.metadataBackend,
  );
  const operations = (() => {
    try {
      return config.operationsRetention
        ? openOperations(
            config.dataDir,
            config.operationsRetention,
            config.tokenSecret,
          )
        : undefined;
    } catch {
      store.close();
      throw Error("Cannot open operations journal");
    }
  })();
  const readState = () =>
    requestIdentity.getStore()?.preview?.state ?? store.state;
  const connection = (cid: string) => {
    if (!visibleConnection(requestIdentity.getStore()?.service, cid))
      fail(403, "RESOURCE_FORBIDDEN", "Connection access denied");
    return (
      store.state.connections.find((c) => c.id === cid) ??
      fail(404, "NOT_FOUND", "Connection not found")
    );
  };
  const protection = config.releaseProtectionDir
    ? new ReleaseProtection(config.releaseProtectionDir, (id) =>
        decrypt(connection(id).secret, key),
      )
    : undefined;
  const dataset = (did: string) => {
    const ds =
      readState().datasets.find((d) => d.id === did) ??
      fail(404, "NOT_FOUND", "Dataset not found");
    connection(ds.connectionId);
    return ds;
  };
  const dashboard = (did: string) => {
    const state = readState();
    const saved =
      state.dashboards.find((d) => d.id === did) ??
      fail(404, "NOT_FOUND", "Dashboard not found");
    if (!visibleDashboard(requestIdentity.getStore()?.service, state, saved))
      fail(403, "RESOURCE_FORBIDDEN", "Dashboard access denied");
    return saved;
  };
  // A preview retains only the prepared component. No credentials, validation
  // samples, history, or unrelated workspace data survive the issuing request.
  const previews = new Map<
    string,
    {
      state: State;
      expiresAt: number;
      issuer?: string;
      bytes: number;
      dashboardId: string;
      accessHash?: string;
      scope: string;
      draftId: string;
    }
  >();
  function previewContext(claims: Claims) {
    const id = claims.sessionId!;
    const session =
      previews.get(id) ??
      fail(403, "FORBIDDEN", "Draft preview ended. Request a new preview.");
    const check = () => {
      const current = store.state;
      const draft = current.drafts?.find((d) => d.id === claims.draft!.draftId);
      const issuer = session.issuer
        ? current.serviceCredentials?.find((c) => c.id === session.issuer)
        : undefined;
      try {
        if (
          !draft ||
          previews.get(id) !== session ||
          session.expiresAt <= Date.now() / 1000 ||
          session.dashboardId !== claims.dashboardId ||
          (session.issuer &&
            (!issuer ||
              issuer.revokedAt ||
              Date.parse(issuer.expiresAt) <= Date.now()))
        )
          throw new Error();
        assertDraft(current, draft, claims.draft!.draftVersion, issuer);
      } catch {
        previews.delete(id);
        fail(
          403,
          "FORBIDDEN",
          "Draft preview changed or expired. Request a new preview.",
        );
      }
    };
    check();
    return { state: session.state, check };
  }
  const runtime = new QueryRuntime(config);
  const digest = (value: string) =>
    createHash("sha256").update(value).digest("hex");
  function runtimeOwner() {
    const ctx = requestIdentity.getStore()!;
    return ctx.service
      ? "service:" + ctx.service.id
      : ctx.embed
        ? "embed:" + digest(ctx.token!)
        : "administrator";
  }
  function beginRun() {
    const ctx = requestIdentity.getStore()!;
    const owner = runtimeOwner();
    const quota = ctx.embed
      ? "embed:" +
        digest(ctx.embed.quotaKey ?? "dashboard:" + ctx.embed.dashboardId)
      : owner;
    return (ctx.execution.run ??= runtime.begin(
      ctx.audit.requestId,
      owner,
      quota,
      ctx.service ? "service" : ctx.embed ? "embed" : "administrator",
      ctx.execution.controller,
    ));
  }
  function checkExecutionIdentity() {
    const ctx = requestIdentity.getStore()!;
    if (ctx.execution.controller.signal.aborted)
      fail(
        409,
        "QUERY_CANCELLED",
        "Query was cancelled; no result was delivered",
      );
    ctx.preview?.check();
    if (ctx.service) authenticateService(ctx.token!, store.state);
    if (
      ctx.embed &&
      ((!ctx.embed.draft && !validEmbedSession(store.state, ctx.embed)) ||
        ctx.embed.exp <= Date.now() / 1000 ||
        dashboard(ctx.embed.dashboardId).updatedAt !== ctx.embed.revision)
    )
      fail(
        403,
        "FORBIDDEN",
        "Embed session expired or changed; obtain a new session",
      );
  }
  async function database<T>(
    cid: string,
    run: (credential: string) => Promise<T>,
  ): Promise<T> {
    return withCredential(decrypt(connection(cid).secret, key), run);
  }
  async function withCredential<T>(
    credential: string,
    run: (credential: string) => Promise<T>,
  ): Promise<T> {
    const entry = beginRun();
    const release = await runtime.acquire(entry);
    try {
      checkExecutionIdentity();
      const result = await databaseExecution.run(entry.controller.signal, () =>
        run(credential),
      );
      checkExecutionIdentity();
      return result;
    } catch (error) {
      if (entry.controller.signal.aborted)
        fail(
          409,
          "QUERY_CANCELLED",
          "Query was cancelled; no result was delivered",
        );
      if (error instanceof ApiError) throw error;
      throw new ApiError(
        422,
        "DATABASE_ERROR",
        "Database operation failed. Check connection, permissions, field types and database availability.",
        failureDetails(error),
      );
    } finally {
      release();
    }
  }
  const catalog = (cid: string): Promise<Catalog> =>
    database(cid, (credential) => executor.catalog(credential));
  function sqlDialect(credential: string) {
    const dialect = executor.sqlDialectFor
      ? executor.sqlDialectFor(credential)
      : executor.sqlDialect;
    if (!dialect || !executor.executeStatement)
      return fail(
        400,
        "SQL_UNSUPPORTED",
        "This connector does not support SQL datasets",
      );
    return dialect;
  }
  function checkSqlAuthor() {
    const context = requestIdentity.getStore()!;
    if (!context.service) return;
    const current = authenticateService(context.token!, store.state);
    if (
      !current.scopes.includes("queries:execute") ||
      (context.releasePreparation
        ? !current.scopes.some(
            (s) => s === "releases:read" || s === "releases:publish",
          )
        : !current.scopes.includes("datasets:write"))
    )
      fail(
        403,
        "INSUFFICIENT_SCOPE",
        "SQL dataset validation requires modeling and query execution scopes",
      );
  }
  function semanticView(id: string): SemanticView {
    const view =
      readState().semanticViews?.find((v) => v.id === id) ??
      fail(404, "NOT_FOUND", "Semantic view not found");
    dataset(view.datasetId);
    return view;
  }
  function semanticOperation<T>(run: () => T): T {
    try {
      return run();
    } catch (error) {
      if (error instanceof SemanticError)
        throw new ApiError(400, error.code, error.message);
      throw error;
    }
  }
  function resolveQuery(
    query: Query,
    ds: Dataset,
    views = readState().semanticViews ?? [],
    resolveDataset: (id: string) => Dataset = dataset,
  ): Query {
    if (!query.semantic) return query;
    return semanticOperation(() => {
      const planned = semanticQueryContext(query, ds, views, resolveDataset);
      return resolveSemanticQuery(query, planned.view!, planned.dataset);
    });
  }
  function validateDatasetQuery(
    query: Query,
    ds: Dataset,
    filters: Filter[] = [],
    views = readState().semanticViews ?? [],
    resolveDataset: (id: string) => Dataset = dataset,
  ) {
    const planned = semanticOperation(() =>
      semanticQueryContext(query, ds, views, resolveDataset),
    );
    const model = planned.view;
    ds = planned.dataset;
    if (model?.grain.enforce) {
      const credential = decrypt(connection(ds.connectionId).secret, key);
      const dialect = executor.sqlDialectFor
        ? executor.sqlDialectFor(credential)
        : executor.sqlDialect;
      if (!executor.executeStatement || !supportsCheckedQuery(dialect))
        fail(
          400,
          "SEMANTIC_GUARD_UNSUPPORTED",
          "This connector has not enabled runtime grain enforcement",
        );
    }
    query = model
      ? semanticOperation(() => resolveSemanticQuery(query, model, ds))
      : query;
    if (ds.sql) {
      sqlDialect(decrypt(connection(ds.connectionId).secret, key));
      resolveSqlValues(ds.sql, query.parameters ?? {}, {}, false);
      const { parameters: _, ...structured } = query;
      return executor.validateQuery(structured, sqlQueryShape(ds), filters);
    }
    if (query.parameters)
      fail(400, "SQL_PARAMETER_SOURCE", "Parameters require a SQL dataset");
    return executor.validateQuery(query, ds, filters);
  }
  function checkCurrentQuery(ds: Dataset, secret: string) {
    const context = requestIdentity.getStore()!;
    context.preview?.check();
    if (context.service) authenticateService(context.token!, store.state);
    if (
      connection(ds.connectionId).secret !== secret ||
      JSON.stringify(dataset(ds.id)) !== JSON.stringify(ds)
    )
      fail(
        409,
        "DATASET_CHANGED",
        "Dataset or connection changed during query execution; reload and retry",
      );
    if (
      context.embed &&
      (context.embed.exp <= Date.now() / 1000 ||
        dashboard(context.embed.dashboardId).updatedAt !==
          context.embed.revision)
    )
      fail(
        403,
        "FORBIDDEN",
        "Embed session expired or dashboard changed; obtain a new session",
      );
  }
  async function previewDatasetSource(
    connectionId: string,
    sql: SqlDefinition,
    validation = { values: {} as SqlValues, identity: {} as SqlValues },
    replacementCredential?: string,
  ) {
    checkSqlAuthor();
    const context = requestIdentity.getStore()!.audit;
    const target = { kind: "connection" as const, id: connectionId };
    const originalSecret = connection(connectionId).secret;
    const run = async (credential: string) => {
      const dialect = sqlDialect(credential);
      const template = await compileSqlDefinition(
        config.sqlPython,
        dialect,
        sql,
        1,
      );
      const statement = bindSqlTemplate(
        template,
        sql,
        dialect,
        validation.values,
        validation.identity,
        1,
      );
      await store.mutate((next) =>
        appendAudit(
          next,
          context,
          "query.execute",
          "started",
          undefined,
          target,
        ),
      );
      try {
        checkSqlAuthor();
        if (connection(connectionId).secret !== originalSecret)
          fail(
            409,
            "CONNECTION_CHANGED",
            "Connection changed; retry validation",
          );
        const result = await executor.executeStatement!(credential, {
          ...statement,
          describe: true,
        });
        sqlResultFields(result);
        if (
          result.columns.length > 200 ||
          new Set(result.columns).size !== result.columns.length ||
          result.columns.some((c) => !c || c.length > 128 || c.includes("\0"))
        )
          fail(
            422,
            "SQL_OUTPUT_FIELDS",
            "SQL must expose at most 200 unique output aliases",
          );
        const budget = new ResultBudget();
        budget.account(result.columns);
        for (const row of result.rows) budget.row(row);
        await store.mutate((next) =>
          appendAudit(
            next,
            context,
            "query.execute",
            "success",
            undefined,
            target,
          ),
        );
        return result;
      } catch (error) {
        await store.mutate((next) =>
          appendAudit(
            next,
            context,
            "query.execute",
            "failure",
            undefined,
            target,
          ),
        );
        throw error;
      }
    };
    return replacementCredential === undefined
      ? database(connectionId, run)
      : withCredential(replacementCredential, run);
  }
  async function prepareDataset(
    id: string,
    input: ReturnType<typeof datasetInput.parse>,
  ): Promise<Dataset> {
    if (new Set(input.columns).size !== input.columns.length)
      fail(400, "INVALID_DATASET", "Columns must be unique");
    if (input.sql) {
      const { validation, ...definition } = input;
      const result = await previewDatasetSource(
        input.connectionId,
        input.sql,
        validation,
      );
      if (input.columns.some((name) => !result.columns.includes(name)))
        fail(
          400,
          "INVALID_DATASET",
          "Selected columns are not exposed by this SQL query",
        );
      return {
        ...definition,
        id,
        fields: input.columns.map(
          (name) => sqlResultFields(result).find((f) => f.name === name)!,
        ),
      };
    }
    if (
      inspectDatasetCatalog(input, await catalog(input.connectionId)).status ===
      "drifted"
    )
      fail(
        400,
        "INVALID_DATASET",
        "Relation or selected columns do not exist or are inaccessible",
      );
    const record = { id, ...input };
    if (record.joins?.length)
      validateDatasetQuery({ datasetId: id, limit: 1 }, record);
    return record;
  }
  async function execute(
    query: Query,
    extra: Filter[] = [],
    identity: SqlValues = {},
    sourceDetails?: SourceDetails & { offset?: number },
    explain?: {
      filters: Filter[];
      drill?: import("@flash_board/schema").ChartDrill;
      fixedConditions: boolean;
    },
    grainSummary?: SemanticView,
    rangeNow = (dependencies.queryClock ?? Date.now)(),
  ): Promise<QueryResult> {
    const startedAt = new Date().toISOString();
    const start = performance.now();
    const originalDataset = dataset(query.datasetId);
    const planned = semanticOperation(() =>
      semanticQueryContext(
        query,
        originalDataset,
        readState().semanticViews ?? [],
        dataset,
      ),
    );
    const ds = planned.dataset;
    const originalQuery = query;
    const originalView = query.semantic
      ? semanticView(query.semantic.viewId)
      : undefined;
    const source = explain
      ? explainSource(
          ds,
          revisionOf(readState(), "dataset", ds.id).version,
          originalView,
          originalView
            ? revisionOf(readState(), "semanticView", originalView.id).version
            : undefined,
        )
      : undefined;
    if (source && planned.dependencies.length)
      source.related = planned.dependencies.map((related) => ({
        relationshipId: related.relationshipId,
        dataset: {
          id: related.dataset.id,
          name: related.dataset.name,
          version: revisionOf(readState(), "dataset", related.dataset.id)
            .version,
        },
        semanticView: {
          id: related.view.id,
          name: related.view.name,
          version: revisionOf(readState(), "semanticView", related.view.id)
            .version,
        },
        columns: related.columns,
      }));
    query = planned.view
      ? semanticOperation(() => resolveSemanticQuery(query, planned.view!, ds))
      : query;
    if (sourceDetails)
      query = sourceDetailQuery(
        { ...query, offset: sourceDetails.offset ?? query.offset },
        sourceDetails,
      );
    const resolvedComparison = query.comparison
      ? (() => {
          try {
            return resolveQueryComparison(query.comparison, rangeNow);
          } catch {
            return fail(
              400,
              "INVALID_COMPARISON_RANGE",
              "Comparison windows cannot be resolved in this calendar",
            );
          }
        })()
      : undefined;
    if (resolvedComparison)
      query = {
        ...query,
        comparison: {
          ...query.comparison!,
          range: freezeTimeRange(
            query.comparison!.range,
            resolvedComparison.current,
          ),
          baseline: freezeTimeRange(
            query.comparison!.range,
            resolvedComparison.previous,
          ).range,
        },
      };
    const resolvedRanges = (query.timeRanges ?? []).map((range) => {
      try {
        return resolveTimeRange(range, rangeNow);
      } catch {
        return fail(
          400,
          "INVALID_TIME_RANGE",
          "Date range cannot be resolved in this calendar",
        );
      }
    });
    const resolvedRange = query.timeRange
      ? (() => {
          try {
            return resolveTimeRange(query.timeRange, rangeNow);
          } catch {
            return fail(
              400,
              "INVALID_TIME_RANGE",
              "Date range cannot be resolved in this calendar",
            );
          }
        })()
      : undefined;
    if (resolvedRange)
      query = {
        ...query,
        timeRange: freezeTimeRange(query.timeRange!, resolvedRange),
      };
    if (query.timeRanges)
      query = {
        ...query,
        timeRanges: query.timeRanges.map((range, i) =>
          freezeTimeRange(range, resolvedRanges[i]),
        ),
      };
    const originalSecret = connection(ds.connectionId).secret;
    const checkCurrent = () => {
      checkCurrentQuery(originalDataset, originalSecret);
      for (const related of planned.dependencies) {
        checkCurrentQuery(related.dataset, originalSecret);
        if (
          JSON.stringify(semanticView(related.view.id)) !==
          JSON.stringify(related.view)
        )
          fail(
            409,
            "SEMANTIC_VIEW_CHANGED",
            "A related semantic definition changed during execution; retry",
          );
      }
      if (
        originalView &&
        JSON.stringify(semanticView(originalView.id)) !==
          JSON.stringify(originalView)
      )
        fail(
          409,
          "SEMANTIC_VIEW_CHANGED",
          "Semantic definition changed during execution; retry",
        );
    };
    if (!ds.sql && Object.keys(identity).length)
      fail(
        400,
        "SQL_PARAMETER_SOURCE",
        "Identity parameters require a SQL dataset",
      );
    validateDatasetQuery(query, ds, extra);
    const context = requestIdentity.getStore()!.audit;
    await store.mutate((next) =>
      appendAudit(next, context, "query.execute", "started", undefined, {
        kind: "dataset",
        id: ds.id,
      }),
    );
    let result: QueryResult;
    try {
      result = await database(ds.connectionId, async (credential) => {
        if (grainSummary) {
          const checked = await compileGrainStatement({
            python: config.sqlPython,
            dialect: sqlDialect(credential),
            dataset: ds,
            view: grainSummary,
            parameters: query.parameters,
            identity,
            authorizationFilters: extra,
          });
          checkCurrent();
          return executor.executeStatement!(credential, checked.statement);
        }
        if (planned.view?.grain.enforce) {
          const dialect = executor.sqlDialectFor
            ? executor.sqlDialectFor(credential)
            : executor.sqlDialect;
          if (!executor.executeStatement || !supportsCheckedQuery(dialect))
            fail(
              400,
              "SEMANTIC_GUARD_UNSUPPORTED",
              "This connector has not enabled runtime grain enforcement",
            );
          const guarded = await compileGrainGuardedQuery(
            {
              python: config.sqlPython,
              dialect: dialect!,
              dataset: ds,
              view: planned.view,
              identity,
              authorizationFilters: extra,
            },
            query,
          );
          checkCurrent();
          return unwrapGuardedResult(
            await executor.executeStatement!(credential, guarded.statement),
            guarded,
          );
        }
        if (!ds.sql) {
          checkCurrent();
          return executor.execute(credential, query, ds, extra);
        }
        const statement = await compileSqlDatasetQuery(
          config.sqlPython,
          sqlDialect(credential),
          query,
          ds,
          extra,
          identity,
        );
        checkCurrent();
        return executor.executeStatement!(credential, statement);
      });
      for (const name of calendarMissingFields(query))
        for (const row of result.rows) {
          if (row[name] === 0 || row[name] === 1) row[name] = row[name] === 1;
          if (typeof row[name] !== "boolean")
            fail(
              502,
              "INVALID_QUERY_RESULT",
              "Calendar missing flags must be boolean",
            );
        }
      checkCurrent();
      if (
        originalView &&
        JSON.stringify(semanticView(originalView.id)) !==
          JSON.stringify(originalView)
      )
        fail(
          409,
          "SEMANTIC_VIEW_CHANGED",
          "Semantic definition changed during execution; retry",
        );
      if (ds.sql || query.timeSeries) {
        const budget = new ResultBudget();
        budget.account(result.columns);
        for (const row of result.rows) budget.row(row);
      }
    } catch (error) {
      await store.mutate((next) =>
        appendAudit(next, context, "query.execute", "failure", undefined, {
          kind: "dataset",
          id: ds.id,
        }),
      );
      throw error;
    }
    await store.mutate((next) =>
      appendAudit(next, context, "query.execute", "success", undefined, {
        kind: "dataset",
        id: ds.id,
      }),
    );
    const timezones = Object.fromEntries(
      (query.timeDimensions ?? [])
        .filter((t) => t.timezone && t.timezone !== "UTC")
        .map((t) => [t.as, t.timezone!]),
    );
    const comparison = resolvedComparison
      ? {
          ...resolvedComparison,
          fields: comparisonFields(originalQuery),
          ...(query.comparison?.timeAlignment && query.timeDimensions?.[0]
            ? {
                series: {
                  alignment: "position" as const,
                  field: query.timeDimensions[0].as,
                  previousField: query.timeDimensions[0].as + "__previous",
                  grain: query.timeDimensions[0].grain,
                },
              }
            : {}),
        }
      : undefined;
    if (comparison?.series) {
      timezones[comparison.series.field] = comparison.current.timezone;
      timezones[comparison.series.previousField] = comparison.previous.timezone;
    }
    const comparisonFormats = Object.fromEntries(
      Object.values(comparison?.fields ?? {}).map((field) => [
        field.changeRate,
        { style: "percent" as const, precision: 2 },
      ]),
    );
    const missingFields = calendarMissingFields(query);
    const timeSeries =
      query.timeSeries && query.timeDimensions?.[0]
        ? {
            fill: "calendar" as const,
            grain: query.timeDimensions[0].grain,
            field: query.timeDimensions[0].as,
            missingField: missingFields[0],
            ...(missingFields[1]
              ? { previousMissingField: missingFields[1] }
              : {}),
          }
        : undefined;
    if (timeSeries && resolvedRange && !comparison)
      timezones[timeSeries.field] = resolvedRange.timezone;
    const explanation: ChartExplanation | undefined = explain
      ? {
          source: source!,
          metrics: sourceDetails
            ? []
            : explainMetrics(originalQuery, originalView),
          selection: {
            filters: explain.filters,
            ...(explain.drill ? { drill: explain.drill } : {}),
            fixedConditions: !!(explain.fixedConditions || originalView?.where),
          },
          output:
            sourceDetails ||
            !(
              query.metrics?.length ||
              query.ratios?.length ||
              query.calculations?.length
            )
              ? "source_rows"
              : "aggregate",
          execution: {
            requestId: context.requestId,
            startedAt,
            completedAt: new Date().toISOString(),
            durationMs: Math.max(0, Math.round(performance.now() - start)),
            dataUpdatedAt: null,
          },
          page: {
            offset: query.offset ?? 0,
            limit: query.limit ?? 1000,
            returned: result.rowCount,
            truncated: result.truncated,
          },
        }
      : undefined;
    const timing = runtime.snapshot(beginRun());
    const timeMetadata = {
      execution: {
        requestId: timing.requestId,
        queueMs: timing.queueMs,
        executionMs: timing.executionMs,
        totalMs: timing.totalMs,
      },
      ...(explanation ? { explanation } : {}),
      ...(originalQuery.windowMetrics
        ? { windowMetrics: originalQuery.windowMetrics }
        : {}),
      ...(timeSeries ? { timeSeries } : {}),
      ...(comparison ? { comparison, formats: comparisonFormats } : {}),
      ...(Object.keys(timezones).length ? { timezones } : {}),
      ...(resolvedRange ? { timeRange: resolvedRange } : {}),
      ...(resolvedRanges.length ? { timeRanges: resolvedRanges } : {}),
    };
    if (originalQuery.semantic && !sourceDetails) {
      const columns = queryOutputFields(originalQuery, ds.columns);
      const formats = Object.fromEntries(
        originalView!.metrics
          .filter(
            (metric) =>
              originalQuery.semantic!.metrics.includes(metric.id) &&
              metric.format,
          )
          .map((metric) => [metric.id, metric.format!]),
      );
      for (const metric of originalQuery.windowMetrics ?? [])
        if (formats[metric.field]) formats[metric.as] = formats[metric.field];
      return {
        rowCount: result.rowCount,
        truncated: result.truncated,
        columns,
        ...(Object.keys(formats).length ? { formats } : {}),
        ...timeMetadata,
        ...(comparison
          ? {
              formats: {
                ...formats,
                ...comparisonFormats,
                ...Object.fromEntries(
                  Object.entries(comparison.fields).flatMap(([name, fields]) =>
                    formats[name]
                      ? [
                          [fields.previous, formats[name]],
                          [fields.change, formats[name]],
                        ]
                      : [],
                  ),
                ),
              },
            }
          : {}),
        rows: result.rows.map((row) =>
          Object.fromEntries(columns.map((name) => [name, row[name]])),
        ),
      };
    }
    // Author-only driver descriptors must not flow into ordinary or embedded query responses.
    return {
      ...timeMetadata,
      columns: result.columns,
      rows: result.rows,
      rowCount: result.rowCount,
      truncated: result.truncated,
    };
  }
  function validateDashboard(
    input: ReturnType<typeof dashboardInputSchema.parse>,
    resolveDataset: (id: string) => Dataset = dataset,
    views = readState().semanticViews ?? [],
  ) {
    validateScope(input, views);
    for (const chart of input.charts) {
      const originalDataset = resolveDataset(chart.query.datasetId);
      const planned = semanticOperation(() =>
        semanticQueryContext(
          chart.query,
          originalDataset,
          views,
          resolveDataset,
        ),
      );
      const ds = planned.dataset;
      const bindings = dashboardFilterBindings(input, chart.id);
      semanticOperation(() => validateChartDrill(chart, ds, planned.view));
      for (let depth = 0; depth < drillFields(chart).length; depth++) {
        const variant = resolveChartDrill(
          chart,
          { values: Array(depth).fill(null) },
          applyDateFilters(input, chart, {}, true),
          planned.view,
          undefined,
          true,
        );
        validateDatasetQuery(
          variant.query,
          originalDataset,
          [],
          views,
          resolveDataset,
        );
      }
      if (chart.drilldown?.details)
        validateDatasetQuery(
          sourceDetailQuery(
            resolveQuery(
              applyDateFilters(input, chart, {}, true),
              originalDataset,
              views,
              resolveDataset,
            ),
            chart.drilldown.details,
          ),
          ds,
        );

      validateDatasetQuery(
        applyDateFilters(input, chart, {}, true),
        originalDataset,
        bindings.map(({ control, field }) => ({
          field,
          op: control.op ?? "eq",
          value: control.type === "number" ? 0 : "",
        })),
        views,
        resolveDataset,
      );
      if (chart.query.semantic) {
        const view = planned.view!;
        if (
          bindings.some(
            (f) =>
              !view.dimensions.some((d) => d.field === f.field && d.filterable),
          )
        )
          fail(
            400,
            "SEMANTIC_FILTER_FORBIDDEN",
            "Dashboard controls must use filterable semantic dimensions",
          );
      }
      for (const f of bindings)
        if (!ds.columns.includes(f.field))
          fail(
            400,
            "INVALID_COLUMN",
            `Dashboard filter ${f.field} must exist in its target chart dataset`,
          );
      const fields = queryOutputFields(chart.query, ds.columns);
      for (const axis of [
        chart.x,
        chart.y,
        ...(chart.series ?? []).map((s) => s.field),
      ])
        if (axis && !fields.includes(axis))
          fail(
            400,
            "INVALID_COLUMN",
            `Chart field ${axis} is not an output column`,
          );
    }
  }
  function sign(claims: Claims) {
    const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
    if (payload.length > 12000)
      fail(
        400,
        "EMBED_POLICY_TOO_LARGE",
        "Embed policy exceeds the token size limit; reduce identity values or row restrictions",
      );
    return payload + "." + embedSignature(payload, config.tokenSecret);
  }
  async function issueEmbed(
    dashboardId: string,
    input: EmbedInput,
    draft?: Claims["draft"],
  ) {
    const context = requestIdentity.getStore()!;
    const { service, audit: auditContext } = context;
    const saved = dashboard(dashboardId);
    const sqlIds = new Set(
      saved.charts
        .filter((c) => dataset(c.query.datasetId).sql)
        .map((c) => c.query.datasetId),
    );
    if (Object.keys(input.identity ?? {}).some((id) => !sqlIds.has(id)))
      fail(
        400,
        "SQL_PARAMETER_SOURCE",
        "Identity context must target SQL datasets used by this dashboard",
      );
    for (const chart of saved.charts) {
      const ds = dataset(chart.query.datasetId);
      validateDatasetQuery(chart.query, ds, input.rowFilters ?? []);
      if (ds.sql)
        resolveSqlValues(
          ds.sql,
          chart.query.parameters ?? {},
          input.identity?.[ds.id] ?? {},
        );
    }
    const exp = Math.min(
      Math.floor(Date.now() / 1000) + (input.expiresIn ?? (draft ? 300 : 900)),
      service ? Math.floor(Date.parse(service.expiresAt) / 1000) : Infinity,
    );
    const sessionId = randomUUID();
    const permissions = restrictPermissions(saved, input.permissions);
    const scope = viewerScope(
      config.tokenSecret,
      saved.id,
      input,
      permissions,
      service?.id,
    );
    const login = input.accessKey
      ? accessKeyHash(saved.id, input.accessKey)
      : undefined;
    const token = sign({
      theme: input.theme,
      controlOrigin: input.controlOrigin,
      permissions,
      viewerScope: scope,
      sessionId,
      ...(draft ? { draft } : {}),
      v: 1,
      dashboardId: saved.id,
      exp,
      allowedOrigins: input.allowedOrigins,
      ...(input.quotaKey ? { quotaKey: input.quotaKey } : {}),
      rowFilters: input.rowFilters ?? [],
      ...(input.identity ? { identity: input.identity } : {}),
      revision: saved.updatedAt,
    });
    if (draft) {
      const state = context.preview!.state;
      const bytes = Buffer.byteLength(JSON.stringify(state));
      await store.mutate((next) => {
        context.preview!.check();
        let total = bytes;
        for (const [id, entry] of previews) {
          if (entry.expiresAt <= Date.now() / 1000) previews.delete(id);
          else total += entry.bytes;
        }
        if (previews.size >= 100 || total > 16 * 1024 * 1024)
          fail(
            429,
            "PREVIEW_CAPACITY",
            "Wait for previous previews to expire or revoke them",
          );
        appendAudit(next, auditContext, "embed.issue", "success", undefined, {
          kind: "dashboard",
          id: saved.id,
        });
      });
      context.preview!.check();
      if (login)
        for (const [id, old] of previews) {
          if (
            old.draftId === draft.draftId &&
            old.accessHash === login &&
            old.issuer === service?.id &&
            old.scope !== scope
          )
            previews.delete(id);
        }
      previews.set(sessionId, {
        scope,
        draftId: draft.draftId,
        state,
        bytes,
        dashboardId,
        expiresAt: exp,
        issuer: service?.id,
        accessHash: login,
      });
    } else
      await store.mutate((next) => {
        if (service) authenticateService(context.token!, next);
        if (
          next.dashboards.find((d) => d.id === saved.id)?.updatedAt !==
          saved.updatedAt
        )
          fail(409, "CONFLICT", "Dashboard changed; retry session issuance");
        pruneEmbedSessions(next);
        // Replace only this login's previous grant. Same-scope tabs remain valid.
        if (login)
          next.embedSessions = next.embedSessions!.filter(
            (record) =>
              record.accessKeyHash !== login ||
              record.issuerServiceId !== service?.id ||
              record.viewerScope === scope ||
              (!record.viewerScope && !permissions),
          );
        if (next.embedSessions!.length >= 10000)
          fail(
            429,
            "EMBED_SESSION_LIMIT",
            "Active session capacity reached; revoke unused sessions or wait for expiry",
          );
        next.embedSessions!.push({
          id: sessionId,
          dashboardId: saved.id,
          revision: saved.updatedAt,
          expiresAt: exp,
          ...(service ? { issuerServiceId: service.id } : {}),
          ...(login ? { accessKeyHash: login, viewerScope: scope } : {}),
        });
        appendAudit(next, auditContext, "embed.issue", "success", undefined, {
          kind: "dashboard",
          id: saved.id,
        });
      });
    return {
      sessionId,
      token,
      expiresAt: new Date(exp * 1000).toISOString(),
      url:
        config.publicAppUrl.replace(/\/$/, "") +
        "/embed/" +
        encodeURIComponent(saved.id) +
        "#token=" +
        encodeURIComponent(token),
    };
  }
  function auth(req: IncomingMessage, dashboardId?: string): Claims | null {
    const header = req.headers.authorization ?? "";
    if (!header.startsWith("Bearer "))
      fail(401, "UNAUTHORIZED", "Bearer authorization required");
    const token = header.slice(7);
    if (equal(token, config.adminToken)) {
      requestIdentity.getStore()!.audit.actor = { kind: "administrator" };
      return null;
    }
    if (token.startsWith("fbsvc_")) {
      const record = authenticateService(token, store.state);
      requestIdentity.getStore()!.audit.actor = {
        kind: "service",
        id: record.id,
      };
      checkServiceScopes(
        record,
        req.method ?? "GET",
        new URL(req.url ?? "/", "http://localhost").pathname,
      );
      services.set(req, record);
      requestIdentity.getStore()!.service = record;
      requestIdentity.getStore()!.token = token;
      requestIdentity.getStore()!.audit.actor = {
        kind: "service",
        id: record.id,
      };
      return null;
    }
    if (!dashboardId) fail(403, "FORBIDDEN", "Admin authorization required");
    const parts = token.split(".");
    if (
      parts.length !== 2 ||
      !verifyEmbedSignature(
        parts[0]!,
        parts[1]!,
        config.tokenSecret,
        config.previousTokenSecrets,
      )
    )
      fail(401, "UNAUTHORIZED", "Invalid embed token");
    let claims: Claims;
    try {
      claims = JSON.parse(Buffer.from(parts[0]!, "base64url").toString());
    } catch {
      fail(401, "UNAUTHORIZED", "Invalid embed token");
    }
    if (
      claims!.v !== 1 ||
      claims!.dashboardId !== dashboardId ||
      !Number.isFinite(claims!.exp) ||
      claims!.exp <= Date.now() / 1000
    )
      fail(403, "FORBIDDEN", "Expired token or dashboard mismatch");
    if (
      !req.headers.origin ||
      !claims!.allowedOrigins.includes(req.headers.origin)
    )
      fail(403, "ORIGIN_DENIED", "Origin is not allowed by this embed token");
    if (claims!.draft)
      requestIdentity.getStore()!.preview = previewContext(claims!);
    if (
      claims!.revision !== dashboard(dashboardId!).updatedAt ||
      (!claims!.draft && !validEmbedSession(store.state, claims!))
    )
      fail(
        403,
        "FORBIDDEN",
        "Embed session revoked or dashboard changed; obtain a new session",
      );
    requestIdentity.getStore()!.audit.actor = {
      kind: "embed",
      ...(z.string().uuid().safeParse(dashboardId).success
        ? { id: dashboardId }
        : {}),
    };
    requestIdentity.getStore()!.embed = claims!;
    requestIdentity.getStore()!.token = token;
    return claims!;
  }
  let activeRequests = 0;
  let closed = false;
  const releaseWhenDrained = () => {
    if (closed && activeRequests === 0) {
      operations?.close();
      store.close();
    }
  };
  async function prepareReleaseGraph(
    before: State,
    next: State,
    refs: { kind: import("@flash_board/schema").AssetKind; id: string }[],
    options: ReleaseOptions,
    edited: { kind: import("@flash_board/schema").AssetKind; id: string }[],
  ) {
    const datasetIds = new Set(
      refs.filter((r) => r.kind === "dataset").map((r) => r.id),
    );
    if (
      Object.keys(options.validation ?? {}).some(
        (id) =>
          !datasetIds.has(id) || !next.datasets.find((d) => d.id === id)?.sql,
      )
    )
      fail(
        400,
        "INVALID_VALIDATION_CONTEXT",
        "Validation context must refer to SQL datasets in the candidate graph",
      );
    for (const ref of refs)
      if (ref.kind === "dataset") {
        const ds = next.datasets.find((d) => d.id === ref.id);
        if (!ds) continue;
        const definition = datasetDefinition(ds);
        const prepared = await prepareDataset(
          ds.id,
          datasetInput.parse({
            ...definition,
            ...(options.validation?.[ds.id]
              ? { validation: options.validation[ds.id] }
              : {}),
          }),
        );
        put(next, { ...ref, definition: prepared });
        const prior = before.datasets.find((d) => d.id === ref.id);
        if (
          prior?.sql &&
          changedSqlFields(
            prior.fields,
            prepared.fields ??
              prepared.columns.map((name) => ({
                name,
                databaseType: null,
                nullable: null,
              })),
          ).length
        ) {
          const dependentViews = (before.semanticViews ?? []).filter(
            (v) => v.datasetId === ds.id,
          );
          const dependentDashboards = before.dashboards.filter((d) =>
            d.charts.some((c) =>
              semanticQueryDatasetIds(
                c.query,
                before.semanticViews ?? [],
              ).includes(ds.id),
            ),
          );
          if (
            dependentViews.some(
              (v) =>
                !edited.some((a) => a.kind === "semanticView" && a.id === v.id),
            ) ||
            dependentDashboards.some(
              (d) =>
                !edited.some((a) => a.kind === "dashboard" && a.id === d.id),
            )
          )
            fail(
              409,
              "SQL_FIELD_CONTRACT_CHANGED",
              "Include affected views and dashboards explicitly when changing SQL field contracts",
            );
        }
      }
    validateReleaseGraph(next, refs);
  }
  function validateReleaseGraph(
    next: State,
    refs: { kind: import("@flash_board/schema").AssetKind; id: string }[],
  ) {
    // Reuse the full persisted-graph validator without comparing it to old journals.
    try {
      parseMetadata({
        ...next,
        assetHistory: undefined,
        assetRevisions: undefined,
        drafts: undefined,
        releases: undefined,
      });
    } catch {
      fail(
        409,
        "RELEASE_DEPENDENCY_INVALID",
        "Candidate graph has missing or incompatible dependencies; update the related definitions together",
      );
    }
    for (const ref of refs)
      if (ref.kind === "dashboard") {
        const d = next.dashboards.find((d) => d.id === ref.id);
        if (d)
          validateDashboard(
            d,
            (id) =>
              next.datasets.find((d) => d.id === id) ??
              fail(404, "NOT_FOUND", "Candidate dataset not found"),
            next.semanticViews ?? [],
          );
      }
  }
  function releaseCapacity(next: State) {
    if (
      (next.drafts?.length ?? 0) > 100 ||
      (next.releases?.length ?? 0) > 100 ||
      Buffer.byteLength(
        JSON.stringify([next.drafts ?? [], next.releases ?? []]),
      ) >
        16 * 1024 * 1024
    )
      fail(
        409,
        "RELEASE_STORAGE_LIMIT",
        "Release storage is bounded to 100 drafts, 100 releases and 16 MiB; remove unused drafts or archive the installation before further publication",
      );
  }
  const handleRequest = async (req: IncomingMessage, res: ServerResponse) => {
    const requestContext = requestIdentity.getStore()!;
    const auditContext = requestContext.audit;
    let operation: Operation | undefined;
    res.setHeader("X-Request-Id", auditContext.requestId);
    res.setHeader("Access-Control-Expose-Headers", "X-Request-Id, Retry-After");
    const closeAfterResponse = () => {
      res.setHeader("Connection", "close");
      res.once("finish", () => req.destroy());
    };
    if (activeRequests >= config.maxHttpRequests) {
      closeAfterResponse();
      res.setHeader("Retry-After", "1");
      json(res, 429, {
        error: {
          code: "SERVER_BUSY",
          message: "HTTP capacity is busy; retry shortly",
        },
      });
      return;
    }
    activeRequests++;
    let handlerDone = false,
      responseDone = false,
      released = false;
    const release = () => {
      if (!handlerDone || !responseDone || released) return;
      released = true;
      activeRequests--;
      releaseWhenDrained();
    };
    const responseEnded = () => {
      responseDone = true;
      release();
    };
    res.once("finish", responseEnded);
    res.once("close", () => {
      if (!res.writableFinished) {
        const ctx = requestContext;
        if (ctx.execution.run) runtime.cancel(ctx.execution.run, "disconnect");
        else ctx.execution.controller.abort();
      }
      responseEnded();
    });
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const path = url.pathname;
      const method = req.method ?? "GET";
      res.setHeader("Vary", "Origin");
      if (serveFrontend && (await serveFrontend(req, res, path))) return;
      // Preflight does not carry authorization. Actual responses only permit origins after capability validation.
      if (method === "OPTIONS") {
        const origin = req.headers.origin;
        if (!origin || !/^https?:\/\//.test(origin))
          fail(403, "ORIGIN_DENIED", "HTTP(S) Origin required");
        res.writeHead(204, {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
          "Access-Control-Allow-Headers": "Authorization,Content-Type,If-Match",
          "Access-Control-Max-Age": "300",
        });
        res.end();
        return;
      }
      if (method === "GET" && path === "/api/health") {
        json(res, 200, { status: "ok" });
        return;
      }
      const dashMatch = path.match(
        /^\/api\/dashboards\/([^/]+)(?:\/charts\/([^/]+)\/query)?$/,
      );
      const analyticsMatch =
        method === "POST"
          ? path.match(
              /^\/api\/dashboards\/([^/]+)\/analytics\/(catalog|query)$/,
            )
          : null;
      const readMatch =
        method === "POST"
          ? path.match(/^\/api\/dashboards\/([^/]+)\/read$/)
          : null;
      const readDashboard =
        dashMatch &&
        ((method === "GET" && !dashMatch[2]) ||
          (method === "POST" && !!dashMatch[2]));
      const runRoute = path.match(
        /^\/api\/(?:dashboards\/([^/]+)\/)?runs(?:\/([^/]+))?(?:\/(cancel))?$/,
      );
      if (operations) {
        if (method === "POST") {
          if (/^\/api\/drafts\/[^/]+\/review$/.test(path))
            operation = { action: "review" };
          else if (/^\/api\/drafts\/[^/]+\/publish$/.test(path))
            operation = { action: "publish" };
          else if (/^\/api\/releases\/[^/]+\/rollback$/.test(path))
            operation = { action: "rollback" };
          else if (
            /^\/api\/dashboards\/[^/]+\/embed\/(sessions\/)?revoke$/.test(path)
          )
            operation = { action: "revoke" };
          else if (
            path === "/api/query" ||
            path === "/api/query/diagnose" ||
            path === "/api/sql/preview" ||
            dashMatch?.[2] ||
            analyticsMatch?.[2] === "query"
          )
            operation = { action: "query" };
        }
        if (
          method === "DELETE" &&
          /^\/api\/service-credentials\/[^/]+$/.test(path)
        )
          operation = { action: "revoke" };
      }
      const claims = auth(
        req,
        runRoute?.[1]
          ? decodeURIComponent(runRoute[1])
          : analyticsMatch
            ? decodeURIComponent(analyticsMatch[1]!)
            : readMatch
              ? decodeURIComponent(readMatch[1]!)
              : readDashboard
                ? decodeURIComponent(dashMatch![1]!)
                : undefined,
      );
      if (
        req.headers.origin &&
        (claims || req.headers.origin === new URL(config.publicAppUrl).origin)
      )
        res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
      const service = services.get(req);
      const serviceBody =
        service && ["POST", "PUT"].includes(method)
          ? await body(req)
          : undefined;
      if (service) {
        authenticateService(req.headers.authorization!.slice(7), store.state);
        authorizeServiceResources(
          service,
          store.state,
          method,
          path,
          serviceBody,
        );
      }
      if (
        protection &&
        ((["PUT", "DELETE"].includes(method) &&
          /^\/api\/(connections|datasets|semantic-views|dashboards)\/[^/]+$/.test(
            path,
          )) ||
          (method === "POST" &&
            /^\/api\/(connections|datasets|semantic-views|dashboards)$/.test(
              path,
            )))
      )
        fail(
          403,
          "PROTECTED_ASSET",
          "Use an independently reviewed release in this environment.",
        );
      if (method === "GET" && path === "/api/operations") {
        if (
          !service ||
          service.connectionIds !== "*" ||
          service.scopes.length !== 1 ||
          !service.scopes.includes("operations:read")
        )
          return fail(
            403,
            "INSUFFICIENT_SCOPE",
            "Use a dedicated operations reader.",
          );
        if (!operations)
          return fail(
            409,
            "OPERATIONS_DISABLED",
            "Enable OPERATIONS_RETENTION and restart.",
          );
        json(
          res,
          200,
          operations.page(
            operationsQuery.parse(Object.fromEntries(url.searchParams)),
          ),
        );
        return;
      }
      const traceMatch = path.match(/^\/api\/query\/traces\/([^/]+)$/);
      if (method === "GET" && traceMatch) {
        const id = z.string().uuid().parse(traceMatch[1]);
        json(res, 200, traces.read(id, connection));
        return;
      }
      if (runRoute) {
        const owner = runtimeOwner();
        const scope = owner === "administrator" ? undefined : owner;
        const id = runRoute[2]
          ? z.string().uuid().parse(decodeURIComponent(runRoute[2]))
          : undefined;
        if (method === "GET" && !runRoute[3]) {
          json(
            res,
            200,
            id ? runtime.snapshot(runtime.get(id, scope)) : runtime.list(scope),
          );
          return;
        }
        if (method === "POST" && id && runRoute[3] === "cancel") {
          z.object({})
            .strict()
            .parse(await body(req));
          json(res, 200, runtime.cancel(runtime.get(id, scope)));
          return;
        }
        fail(404, "NOT_FOUND", "Query run operation not found");
      }
      if (
        method === "POST" &&
        (path === "/api/query" ||
          path === "/api/query/diagnose" ||
          path === "/api/sql/preview" ||
          /\/(query|preview|check)$/.test(path))
      )
        beginRun();
      const mutate: typeof store.mutate = (update) =>
        store.mutate((next) => {
          if (service) {
            const current = authenticateService(
              req.headers.authorization!.slice(7),
              next,
            );
            checkServiceScopes(current, method, path);
            authorizeServiceResources(current, next, method, path, serviceBody);
          }
          const before = structuredClone(next);
          const result = update(next);
          const changes = advanceAssetRevisions(before, next);
          captureAssetHistory(before, next);
          const action = mutationAction(method, path);
          appendAudit(
            next,
            auditContext,
            action,
            "success",
            changes,
            mutationTarget(before, next, action),
          );
          return result;
        });
      const releaseRoute = path.match(
        /^\/api\/(drafts|releases)(?:\/([^/]+))?(?:\/(check|preview|embed|project-preview|review|publish|rollback))?$/,
      );
      if (releaseRoute) {
        const [, kind, encodedId, action] = releaseRoute;
        const id = encodedId ? decodeURIComponent(encodedId) : undefined;
        const visible = (ids: string[]) =>
          ids.every((id) => visibleConnection(service, id));
        if (method === "GET" && !action) {
          if (kind === "drafts") {
            const entries = (store.state.drafts ?? []).filter((d) =>
              visible([
                ...d.connectionPins.map((p) => p.id),
                ...connectionsFor(store.state, d.base),
              ]),
            );
            json(
              res,
              200,
              id
                ? (entries.find((d) => d.id === id) ??
                    fail(404, "NOT_FOUND", "Draft not found"))
                : entries,
            );
          } else {
            const entries = (store.state.releases ?? []).filter((r) =>
              visible([
                ...r.connectionIds,
                ...connectionsFor(store.state, r.after),
              ]),
            );
            json(
              res,
              200,
              id
                ? (entries.find((r) => r.id === id) ??
                    fail(404, "NOT_FOUND", "Release not found"))
                : entries,
            );
          }
          return;
        }
        if (
          kind === "drafts" &&
          !action &&
          ((method === "POST" && !id) || (method === "PUT" && id))
        ) {
          const input = draftInputSchema.parse(await body(req));
          const expected = z
            .string()
            .regex(/^"v[1-9][0-9]*"$/)
            .transform((v) => Number(v.slice(2, -1)))
            .pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER))
            .safeParse(req.headers["if-match"]);
          if (id && !expected.success)
            fail(
              400,
              "INVALID_REVISION",
              "Updating a draft requires its quoted numeric If-Match version",
            );
          const result = await mutate((next) => {
            const prior = id
              ? (next.drafts?.find((d) => d.id === id) ??
                fail(404, "NOT_FOUND", "Draft not found"))
              : undefined;
            if (prior) {
              requireConnections(service, [
                ...prior.connectionPins.map((p) => p.id),
                ...connectionsFor(next, prior.base),
              ]);
              if (prior.version !== expected.data)
                fail(
                  412,
                  "REVISION_CONFLICT",
                  "Draft changed; reload before updating",
                );
              if (prior.status !== "draft")
                fail(409, "DRAFT_PUBLISHED", "Published drafts are immutable");
            }
            const draft = makeDraft(next, input, service, prior);
            next.drafts = [
              ...(next.drafts ?? []).filter((d) => d.id !== draft.id),
              draft,
            ];
            releaseCapacity(next);
            return draft;
          });
          json(res, id ? 200 : 201, result);
          return;
        }
        if (kind === "drafts" && id && !action && method === "DELETE") {
          const options = releaseOptionsSchema.parse(await body(req));
          await mutate((next) => {
            const d =
              next.drafts?.find((d) => d.id === id) ??
              fail(404, "NOT_FOUND", "Draft not found");
            requireConnections(service, [
              ...d.connectionPins.map((p) => p.id),
              ...connectionsFor(next, d.base),
            ]);
            if (d.version !== options.expectedVersion)
              fail(412, "REVISION_CONFLICT", "Draft changed");
            next.drafts = next.drafts!.filter((d) => d.id !== id);
          });
          protection?.forget(id);
          json(res, 200, { id, deleted: true });
          return;
        }
        if (
          method === "POST" &&
          id &&
          ((kind === "drafts" &&
            [
              "check",
              "preview",
              "embed",
              "project-preview",
              "review",
              "publish",
            ].includes(action ?? "")) ||
            (kind === "releases" && action === "rollback"))
        ) {
          const project =
            action === "project-preview"
              ? releaseOptionsSchema
                  .extend({ dashboardId: z.string().min(1).max(128) })
                  .parse(await body(req))
              : undefined;
          const rule = project
            ? config.projectPreview?.find(
                (r) =>
                  r.credentialId === service?.id &&
                  r.dashboardId === project.dashboardId,
              )
            : undefined;
          if (
            project &&
            (!rule ||
              !service ||
              service.connectionIds === "*" ||
              service.connectionIds.some(
                (cid) => !rule.connectionIds.includes(cid),
              ) ||
              service.scopes.some(
                (s) =>
                  (s.endsWith(":write") && s !== "releases:write") ||
                  s === "releases:publish",
              ))
          )
            fail(
              403,
              "PREVIEW_NOT_ALLOWED",
              "Use the configured test-only developer credential and dashboard.",
            );
          const review =
            action === "review"
              ? reviewInput.parse(await body(req))
              : undefined;
          const options =
            review ??
            (project
              ? draftEmbedSchema.parse({ ...project, policy: rule!.policy })
              : action === "embed"
                ? draftEmbedSchema.parse(await body(req))
                : action === "preview"
                  ? draftPreviewSchema.parse(await body(req))
                  : releaseOptionsSchema.parse(await body(req)));
          const before = structuredClone(store.state),
            fingerprint = graphFingerprint(before);
          const draft =
            kind === "drafts"
              ? (before.drafts?.find((d) => d.id === id) ??
                fail(404, "NOT_FOUND", "Draft not found"))
              : undefined;
          const release =
            kind === "releases"
              ? (before.releases?.find((r) => r.id === id) ??
                fail(404, "NOT_FOUND", "Release not found"))
              : undefined;
          if (protection && (action === "publish" || action === "rollback")) {
            protection.publisher(service);
            if (release?.operation === "rollback")
              fail(
                409,
                "REVIEW_REQUIRED",
                "Submit a new draft to republish a reverted change.",
              );
            if (
              draft?.status === "published" &&
              draft.version === options.expectedVersion + 1
            ) {
              const prior = before.releases?.find(
                (r) => r.id === draft.releaseId && r.draftId === draft.id,
              );
              if (prior) {
                requireConnections(service, [
                  ...prior.connectionIds,
                  ...connectionsFor(before, prior.after),
                ]);
                json(res, 200, prior);
                return;
              }
            }
          }
          if (draft)
            assertDraft(before, draft, options.expectedVersion, service);
          if (operation) operation.revision = options.expectedVersion;
          if (review && draft) {
            if (!protection)
              return fail(
                409,
                "REVIEW_DISABLED",
                "This environment has no independent review gate.",
              );
            const receipt = protection.record(draft, review, service);
            if (operation && !review.passed) operation.result = "rejected";
            json(res, 200, receipt);
            return;
          }
          if (action === "publish" && draft)
            protection?.authorize(before, draft, options);
          const candidate = draft
            ? draftOverlay(before, draft.input)
            : rollbackOverlay(
                before,
                release!,
                options.expectedVersion,
                service,
              );
          const refs = component(
            before,
            candidate,
            draft?.input.assets ?? release!.before,
          );
          requireConnections(service, [
            ...connectionsFor(before, refs),
            ...connectionsFor(candidate, refs),
          ]);
          if (
            draft &&
            refs.some(
              (ref) =>
                !draft!.base.some(
                  (pin) => pin.kind === ref.kind && pin.id === ref.id,
                ),
            )
          )
            fail(
              409,
              "RELEASE_GRAPH_CHANGED",
              "Dependencies changed since draft creation. Review changes and generate a new plan.",
            );
          const unchanged = () => {
            if (service)
              authenticateService(
                req.headers.authorization!.slice(7),
                store.state,
              );
            if (graphFingerprint(store.state) !== fingerprint)
              fail(
                409,
                "RELEASE_GRAPH_CHANGED",
                "Assets or connections changed during validation; inspect and retry",
              );
            if (
              draft &&
              store.state.drafts?.find((d) => d.id === id)?.version !==
                draft.version
            )
              fail(412, "REVISION_CONFLICT", "Draft changed during validation");
            if (
              release &&
              store.state.releases?.find((r) => r.id === id)?.version !==
                release.version
            )
              fail(
                412,
                "REVISION_CONFLICT",
                "Release changed during validation",
              );
          };
          await requestIdentity.run(
            { ...requestIdentity.getStore()!, releasePreparation: true },
            () =>
              prepareReleaseGraph(
                before,
                candidate,
                refs,
                options,
                draft?.input.assets ?? release!.before,
              ),
          );
          unchanged();
          if (action === "check") {
            json(res, 200, {
              valid: true,
              draftId: id,
              draftVersion: draft!.version,
              assets: releaseDiff(before, candidate, refs),
              metricImpact: metricImpact(before, candidate, draft!),
              binding: protection?.binding(draft!, options),
              databaseExecuted: true,
              published: false,
            });
            return;
          }
          if (action === "embed" || project) {
            const { dashboardId, policy } = draftEmbedSchema.parse(options);
            if (
              !refs.some((r) => r.kind === "dashboard" && r.id === dashboardId)
            )
              fail(
                400,
                "PREVIEW_OUTSIDE_DRAFT",
                "Choose a dashboard in this draft component",
              );
            advanceAssetRevisions(before, candidate);
            const preview = {
              draftId: draft!.id,
              draftVersion: draft!.version,
            };
            // Bind evidence to the ephemeral dashboard read, never to the
            // published dashboard, review file or caller-supplied embed policy.
            const tenantScope =
              rule &&
              previewTenantScope(
                config.tokenSecret,
                preview,
                dashboardId,
                rule.tenantField,
                policy,
              );
            const state: State = {
              schemaVersion: candidate.schemaVersion,
              connections: [],
              datasets: candidate.datasets.filter((d) =>
                refs.some((r) => r.kind === "dataset" && r.id === d.id),
              ),
              semanticViews: candidate.semanticViews?.filter((v) =>
                refs.some((r) => r.kind === "semanticView" && r.id === v.id),
              ),
              dashboards: candidate.dashboards
                .filter((d) => d.id === dashboardId)
                .map((d) => ({
                  ...d,
                  preview: tenantScope ? { ...preview, tenantScope } : preview,
                })),
              assetRevisions: candidate.assetRevisions?.filter((a) =>
                refs.some((r) => r.kind === a.kind && r.id === a.id),
              ),
            };
            const session = await requestIdentity.run(
              {
                ...requestIdentity.getStore()!,
                preview: { state, check: unchanged },
              },
              () => issueEmbed(dashboardId, policy, preview),
            );
            json(res, 200, { ...session, ...preview, published: false });
            return;
          }
          if (action === "preview") {
            const { identity, ...query } =
              draftPreviewSchema.parse(options).query;
            if (
              !refs.some(
                (r) => r.kind === "dataset" && r.id === query.datasetId,
              )
            )
              fail(
                400,
                "PREVIEW_OUTSIDE_DRAFT",
                "Preview query must use a dataset in this draft graph",
              );
            const context = requestIdentity.getStore()!;
            const result = await requestIdentity.run(
              { ...context, preview: { state: candidate, check: unchanged } },
              () => execute(query, [], identity),
            );
            unchanged();
            json(res, 200, {
              mode: "author-preview",
              draftId: id,
              draftVersion: draft!.version,
              published: false,
              result,
            });
            return;
          }
          const published = await mutate((next) => {
            unchanged();
            if (draft) protection?.authorize(next, draft, options);
            // Copy only this validated component, preserving audit/grants and other drafts.
            for (const ref of refs)
              put(next, {
                ...ref,
                definition: asset(candidate, ref.kind, ref.id) ?? null,
              });
            validateReleaseGraph(next, refs);
            const record = makeRelease(
              before,
              next,
              refs,
              draft?.input.name ?? release!.name,
              draft ? { draftId: draft.id } : { rollbackOf: release!.id },
            );
            (next.releases ??= []).push(record);
            if (draft) {
              const d = next.drafts!.find((d) => d.id === id)!;
              d.status = "published";
              d.releaseId = record.id;
              d.version++;
              d.updatedAt = record.createdAt;
            }
            if (release) {
              const r = next.releases!.find((r) => r.id === id)!;
              r.status = "rolledBack";
              r.rollbackId = record.id;
              r.version++;
            }
            releaseCapacity(next);
            return record;
          });
          if (draft) protection?.forget(draft.id);
          json(res, 201, published);
          return;
        }
        fail(404, "NOT_FOUND", "Release operation not found");
      }
      if (path === "/api/audit" && method === "GET") {
        const input = z
          .object({
            after: z.coerce
              .number()
              .int()
              .min(0)
              .max(Number.MAX_SAFE_INTEGER)
              .default(0),
            limit: z.coerce.number().int().min(1).max(200).default(100),
          })
          .strict()
          .parse(Object.fromEntries(url.searchParams));
        json(res, 200, auditPage(store.state, input.after, input.limit));
        return;
      }
      const historyMatch = path.match(
        /^\/api\/assets\/(dataset|semanticView|dashboard)\/([^/]+)\/(history|diff)(?:\/([1-9][0-9]*))?$/,
      );
      if (method === "GET" && historyMatch) {
        const kind = historyMatch[1] as
          | "dataset"
          | "semanticView"
          | "dashboard";
        const id = decodeURIComponent(historyMatch[2]!);
        const allowed = service
          ? (id: string) => visibleConnection(service, id)
          : undefined;
        const positive = z.coerce
          .number()
          .int()
          .positive()
          .max(Number.MAX_SAFE_INTEGER);
        if (historyMatch[3] === "diff") {
          if (historyMatch[4]) fail(404, "NOT_FOUND", "Route not found");
          const input = z
            .object({ from: positive, to: positive })
            .strict()
            .parse(Object.fromEntries(url.searchParams));
          json(
            res,
            200,
            assetDifference(
              store.state,
              kind,
              id,
              input.from,
              input.to,
              allowed,
            ),
          );
        } else {
          z.object({}).strict().parse(Object.fromEntries(url.searchParams));
          json(
            res,
            200,
            historyMatch[4]
              ? assetSnapshot(
                  store.state,
                  kind,
                  id,
                  positive.parse(historyMatch[4]),
                  allowed,
                )
              : assetHistory(store.state, kind, id, allowed),
          );
        }
        return;
      }
      const assetMatch = path.match(
        /^\/api\/assets\/(dataset|dashboard|semanticView)\/([^/]+)$/,
      );
      if (assetMatch && method === "GET") {
        const kind = assetMatch[1] as "dataset" | "dashboard" | "semanticView",
          id = decodeURIComponent(assetMatch[2]!);
        if (service) {
          if (kind === "semanticView") semanticView(id);
          else if (kind === "dataset") dataset(id);
          else dashboard(id);
        }
        const revision = revisionOf(store.state, kind, id);
        res.setHeader("ETag", `"v${revision.version}"`);
        res.setHeader(
          "Access-Control-Expose-Headers",
          "ETag, X-Request-Id, Retry-After",
        );
        json(res, 200, revision);
        return;
      }
      if (path === "/api/service-credentials" && method === "GET") {
        json(
          res,
          200,
          (store.state.serviceCredentials ?? []).map(publicCredential),
        );
        return;
      }
      if (path === "/api/service-credentials" && method === "POST") {
        const input = serviceCredentialInputSchema.parse(await body(req));
        const { record, token } = issueServiceCredential(input);
        await mutate((next) => {
          if ((next.serviceCredentials?.length ?? 0) >= 1000)
            fail(409, "CREDENTIAL_LIMIT", "Service credential limit reached");
          if (
            input.connectionIds !== "*" &&
            input.connectionIds.some(
              (id) => !next.connections.some((c) => c.id === id),
            )
          )
            fail(400, "INVALID_CONNECTION", "Choose existing connection IDs");
          (next.serviceCredentials ??= []).push(record);
        });
        json(res, 201, { credential: publicCredential(record), token });
        return;
      }
      const serviceRevoke = path.match(/^\/api\/service-credentials\/([^/]+)$/);
      if (serviceRevoke && method === "DELETE") {
        const id = decodeURIComponent(serviceRevoke[1]!);
        await mutate((next) => {
          const record = next.serviceCredentials?.find((c) => c.id === id);
          if (!record) fail(404, "NOT_FOUND", "Service credential not found");
          record!.revokedAt ??= new Date().toISOString();
        });
        json(res, 200, { revoked: true, id });
        return;
      }
      const deleteMatch = path.match(
        /^\/api\/(connections|datasets|dashboards)\/([^/]+)$/,
      );
      if (method === "DELETE" && deleteMatch) {
        const kind = deleteMatch[1] as
          | "connections"
          | "datasets"
          | "dashboards";
        const resourceId = decodeURIComponent(deleteMatch[2]!);
        await mutate((next) => {
          if (!next[kind].some((item) => item.id === resourceId))
            fail(404, "NOT_FOUND", "Resource not found");
          const dependents =
            kind === "connections"
              ? next.datasets
                  .filter((d) => d.connectionId === resourceId)
                  .map((d) => ({ type: "dataset", id: d.id, name: d.name }))
              : kind === "datasets"
                ? next.dashboards
                    .filter((d) =>
                      d.charts.some((c) =>
                        semanticQueryDatasetIds(
                          c.query,
                          next.semanticViews ?? [],
                        ).includes(resourceId),
                      ),
                    )
                    .map((d) => ({
                      type: "dashboard",
                      id: d.id,
                      name: d.title,
                    }))
                : [];
          if (kind === "datasets")
            dependents.push(
              ...(next.semanticViews ?? [])
                .filter((v) => v.datasetId === resourceId)
                .map((v) => ({ type: "semanticView", id: v.id, name: v.name })),
            );
          if (dependents.length)
            throw new ApiError(
              409,
              "RESOURCE_IN_USE",
              "Remove or update dependent resources first",
              { dependents: service ? undefined : dependents },
            );
          if (kind === "connections")
            next.connections = next.connections.filter(
              (d) => d.id !== resourceId,
            );
          if (kind === "datasets")
            next.datasets = next.datasets.filter((d) => d.id !== resourceId);
          if (kind === "dashboards")
            next.dashboards = next.dashboards.filter(
              (d) => d.id !== resourceId,
            );
        });
        json(res, 200, { deleted: true, id: resourceId });
        return;
      }
      if (analyticsMatch) {
        const permissions = claims?.permissions;
        const scope = permissions?.analytics;
        if (!scope || !claims || !permissions)
          return fail(
            403,
            "ANALYTICS_DENIED",
            "The session does not grant analytics queries.",
          );
        const saved = dashboard(claims.dashboardId);
        validateScope(saved, readState().semanticViews ?? []);
        const view = semanticView(scope.viewId);
        if (analyticsMatch[2] === "catalog") {
          z.object({})
            .strict()
            .parse(await body(req));
          checkExecutionIdentity();
          json(res, 200, publicCatalog(view, scope));
          return;
        }
        const requested = analyticsQuerySchema.safeParse(await body(req));
        if (!requested.success)
          return fail(
            400,
            "INVALID_ANALYTICS_QUERY",
            "Use only the fields in the analytics query contract.",
          );
        const query = planAnalytics(requested.data, permissions, view);
        const result = await execute(
          query,
          claims.rowFilters,
          claims.identity?.[view.datasetId] ?? {},
        );
        checkExecutionIdentity();
        json(res, 200, {
          ...result,
          ...(!permissions.exportCsv ? { exportCsv: false } : {}),
          ...(requested.data.explain
            ? {
                definition: describeAnalytics(
                  view,
                  scope,
                  requested.data.metrics,
                ),
              }
            : {}),
        });
        return;
      }
      if (readMatch) {
        z.object({})
          .strict()
          .parse(await body(req));
        checkExecutionIdentity();
        jsonDashboard(
          res,
          200,
          viewerDashboard(dashboard(decodeURIComponent(readMatch[1]!)), claims),
        );
        return;
      }
      if (path === "/api/schemas" && method === "GET") {
        json(res, 200, { names: inputSchemaNameSchema.options });
        return;
      }
      const schemaMatch = path.match(/^\/api\/schemas\/([^/]+)$/);
      if (schemaMatch && method === "GET") {
        json(
          res,
          200,
          describeInputSchema(
            inputSchemaNameSchema.parse(decodeURIComponent(schemaMatch[1]!)),
          ),
        );
        return;
      }
      if (path === "/api/connectors" && method === "GET") {
        json(
          res,
          200,
          executor.list?.() ?? [
            { id: "custom", schemes: [], capabilities: null },
          ],
        );
        return;
      }
      if (path === "/api/connections" && method === "GET") {
        json(
          res,
          200,
          store.state.connections
            .filter((c) => visibleConnection(service, c.id))
            .map(({ id, name }) => ({ id, name })),
        );
        return;
      }
      if (path === "/api/connections" && method === "POST") {
        const input = connectionInput.parse(await body(req));
        executor.validateConnection(input.connectionString);
        const record = {
          id: randomUUID(),
          name: input.name,
          secret: encrypt(input.connectionString, key),
        };
        await mutate((next) => next.connections.push(record));
        json(res, 201, { id: record.id, name: record.name });
        return;
      }
      const connectionUpdate = path.match(/^\/api\/connections\/([^/]+)$/);
      if (connectionUpdate && method === "PUT") {
        const cid = decodeURIComponent(connectionUpdate[1]!);
        const before = connection(cid);
        const input = connectionUpdateInput.parse(await body(req));
        const sqlDatasets = store.state.datasets.filter(
          (d) => d.connectionId === cid && d.sql,
        );
        if (input.connectionString !== undefined && sqlDatasets.length)
          checkSqlAuthor();
        if (
          Object.keys(input.sqlValidation ?? {}).some(
            (id) => !sqlDatasets.some((d) => d.id === id),
          )
        )
          fail(
            400,
            "INVALID_SQL_VALIDATION",
            "SQL validation must reference SQL datasets on this connection",
          );
        let discovered: Catalog | undefined;
        if (input.connectionString !== undefined) {
          executor.validateConnection(input.connectionString);
          discovered = await withCredential(
            input.connectionString,
            async (credential) => {
              await executor.test(credential);
              return executor.catalog(credential);
            },
          );
          for (const ds of sqlDatasets) {
            const result = await previewDatasetSource(
              cid,
              ds.sql!,
              input.sqlValidation?.[ds.id],
              input.connectionString,
            );
            if (
              ds.columns.some((name) => !result.columns.includes(name)) ||
              changedSqlFields(ds.fields!, sqlResultFields(result)).length
            )
              throw new ApiError(
                409,
                "INCOMPATIBLE_CONNECTION",
                "Replacement connection changes the SQL dataset field contract",
                { datasetIds: [ds.id] },
              );
          }
        }
        const result = await mutate((next) => {
          const current = next.connections.find((c) => c.id === cid);
          if (!current)
            fail(404, "NOT_FOUND", "Connection was removed while updating");
          if (current!.secret !== before.secret)
            fail(
              409,
              "CONNECTION_CHANGED",
              "Connection changed; retry the update",
            );
          if (discovered) {
            const affected = next.datasets.filter(
              (d) => d.connectionId === cid,
            );
            if (
              JSON.stringify(affected.filter((d) => d.sql)) !==
              JSON.stringify(sqlDatasets)
            )
              fail(
                409,
                "DATASET_CHANGED",
                "SQL datasets changed during connection validation; reload and retry",
              );
            const incompatible = affected.filter(
              (d) =>
                (!d.sql &&
                  inspectDatasetCatalog(d, discovered!).status === "drifted") ||
                (!!d.joins?.length &&
                  executor instanceof RoutingExecutor &&
                  !executor.describe(input.connectionString!).capabilities
                    ?.joins),
            );
            if (incompatible.length)
              throw new ApiError(
                409,
                "INCOMPATIBLE_CONNECTION",
                "Existing dataset relations or columns are inaccessible",
                { datasetIds: incompatible.map((d) => d.id) },
              );
            current!.secret = encrypt(input.connectionString!, key);
            const ids = new Set(affected.map((d) => d.id));
            for (const saved of next.dashboards) {
              if (saved.charts.some((chart) => ids.has(chart.query.datasetId)))
                saved.updatedAt = new Date(
                  Math.max(Date.now(), Date.parse(saved.updatedAt) + 1),
                ).toISOString();
            }
          }
          if (input.name !== undefined) current!.name = input.name;
          return { id: current!.id, name: current!.name };
        });
        json(res, 200, result);
        return;
      }
      const connMatch = path.match(
        /^\/api\/connections\/([^/]+)\/(test|catalog|connector)$/,
      );
      if (connMatch && method === "GET" && connMatch[2] === "connector") {
        const stored = connection(decodeURIComponent(connMatch[1]!));
        json(
          res,
          200,
          executor.describe?.(decrypt(stored.secret, key)) ?? {
            id: "custom",
            schemes: [],
            capabilities: null,
          },
        );
        return;
      }
      if (connMatch && method === "POST" && connMatch[2] === "test") {
        await database(decodeURIComponent(connMatch[1]!), (credential) =>
          executor.test(credential),
        );
        json(res, 200, { ok: true });
        return;
      }
      if (connMatch && method === "GET" && connMatch[2] === "catalog") {
        json(res, 200, await catalog(decodeURIComponent(connMatch[1]!)));
        return;
      }
      if (
        method === "POST" &&
        ["/api/sql/validate", "/api/sql/preview"].includes(path)
      ) {
        const preview = path === "/api/sql/preview";
        const raw = await body(req);
        const input = preview
          ? sqlPreviewInputSchema.parse(raw)
          : sqlValidateInputSchema.parse(raw);
        const previewInput = preview
          ? sqlPreviewInputSchema.parse(raw)
          : undefined;
        const originalSecret = connection(input.connectionId).secret;
        const target = { kind: "connection" as const, id: input.connectionId };
        const output = await database(
          input.connectionId,
          async (credential) => {
            const dialect = executor.sqlDialectFor
              ? executor.sqlDialectFor(credential)
              : executor.sqlDialect;
            if (!dialect || !executor.executeStatement)
              return fail(
                400,
                "SQL_UNSUPPORTED",
                "This connector has not enabled SQL authoring; inspect its descriptor",
              );
            const template = await compileSqlDefinition(
              config.sqlPython,
              dialect,
              input.sql,
              previewInput?.limit,
            );
            if (connection(input.connectionId).secret !== originalSecret)
              fail(
                409,
                "CONNECTION_CHANGED",
                "Connection changed during SQL compilation; retry the operation",
              );
            if (!previewInput)
              return {
                valid: true,
                dialect,
                databaseExecuted: false,
                parameters: input.sql.parameters,
                references: template.references,
              };
            const statement = bindSqlTemplate(
              template,
              input.sql,
              dialect,
              previewInput.values,
              previewInput.identity,
              previewInput.limit,
            );
            // Parsing is asynchronous. Recheck author authorization before executing.
            if (service) {
              const current = authenticateService(
                req.headers.authorization!.slice(7),
                store.state,
              );
              checkServiceScopes(current, method, path);
              authorizeServiceResources(
                current,
                store.state,
                method,
                path,
                raw,
              );
            }
            await store.mutate((next) =>
              appendAudit(
                next,
                auditContext,
                "query.execute",
                "started",
                undefined,
                target,
              ),
            );
            try {
              if (service) {
                const current = authenticateService(
                  req.headers.authorization!.slice(7),
                  store.state,
                );
                checkServiceScopes(current, method, path);
                authorizeServiceResources(
                  current,
                  store.state,
                  method,
                  path,
                  raw,
                );
              }
              if (connection(input.connectionId).secret !== originalSecret)
                fail(
                  409,
                  "CONNECTION_CHANGED",
                  "Connection changed before SQL execution; retry the operation",
                );
              const result = await executor.executeStatement(credential, {
                ...statement,
                describe: true,
              });
              if (
                result.columns.length > 200 ||
                new Set(result.columns).size !== result.columns.length ||
                result.columns.some(
                  (c) => !c || c.length > 128 || c.includes("\0"),
                )
              )
                fail(
                  422,
                  "SQL_OUTPUT_FIELDS",
                  "Use at most 200 unique, nonempty output aliases of up to 128 characters",
                );
              const fields = sqlResultFields(result);
              const budget = new ResultBudget();
              budget.account(fields);
              budget.account(result.columns);
              for (const row of result.rows) budget.row(row);
              await store.mutate((next) =>
                appendAudit(
                  next,
                  auditContext,
                  "query.execute",
                  "success",
                  undefined,
                  target,
                ),
              );
              return {
                ...result,
                fields,
                identityMode: "author-simulation",
              };
            } catch (error) {
              await store.mutate((next) =>
                appendAudit(
                  next,
                  auditContext,
                  "query.execute",
                  "failure",
                  undefined,
                  target,
                ),
              );
              throw error;
            }
          },
        );
        json(res, 200, output);
        return;
      }
      const datasetCheck = path.match(/^\/api\/datasets\/([^/]+)\/check$/);
      if (datasetCheck && method === "POST") {
        const raw = await body(req);
        const did = decodeURIComponent(datasetCheck[1]!);
        const before = dataset(did);
        const originalSecret = connection(before.connectionId).secret;
        let inspection;
        if (before.sql) {
          const result = await previewDatasetSource(
            before.connectionId,
            before.sql,
            sqlDatasetValidationSchema.parse(raw),
          );
          const missingColumns = before.columns.filter(
            (name) => !result.columns.includes(name),
          );
          const fields = sqlResultFields(result);
          const changedFields = changedSqlFields(before.fields, fields);
          inspection = {
            fields,
            changedFields,
            status:
              missingColumns.length || changedFields.length
                ? ("drifted" as const)
                : ("ok" as const),
            relationAvailable: true,
            missingColumns,
            availableColumns: fields.map((field) => ({
              name: field.name,
              type: field.databaseType ?? "unknown",
            })),
            unregisteredColumns: result.columns.filter(
              (name) => !before.columns.includes(name),
            ),
          };
        } else {
          z.object({}).strict().parse(raw);
          inspection = inspectDatasetCatalog(
            before,
            await catalog(before.connectionId),
          );
        }
        const current = dataset(did);
        if (JSON.stringify(current) !== JSON.stringify(before))
          fail(
            409,
            "DATASET_CHANGED",
            "Dataset changed during discovery; reload and retry the check",
          );
        if (connection(current.connectionId).secret !== originalSecret)
          fail(
            409,
            "CONNECTION_CHANGED",
            "Connection changed during discovery; retry the check",
          );

        json(res, 200, {
          datasetId: did,
          checkedAt: new Date().toISOString(),
          ...inspection,
          dependentDashboards: store.state.dashboards
            .filter((d) => visibleDashboard(service, store.state, d))
            .filter((d) =>
              d.charts.some((c) =>
                semanticQueryDatasetIds(
                  c.query,
                  store.state.semanticViews ?? [],
                ).includes(did),
              ),
            )
            .map((d) => ({
              id: d.id,
              title: d.title,
              chartIds: d.charts
                .filter((c) =>
                  semanticQueryDatasetIds(
                    c.query,
                    store.state.semanticViews ?? [],
                  ).includes(did),
                )
                .map((c) => c.id),
            })),
        });
        return;
      }
      if (path === "/api/metrics" && method === "GET") {
        const raw = Object.fromEntries(url.searchParams);
        const options = metricSearchSchema.parse({
          ...raw,
          ...(raw.limit === undefined ? {} : { limit: Number(raw.limit) }),
          ...(raw.offset === undefined ? {} : { offset: Number(raw.offset) }),
        });
        const search = options.search.toLowerCase();
        const sources = new Map(store.state.datasets.map((d) => [d.id, d]));
        const views = (store.state.semanticViews ?? [])
          .filter((v) => {
            const source = sources.get(v.datasetId);
            return (
              source &&
              visibleConnection(service, source.connectionId) &&
              (!options.viewId || v.id === options.viewId)
            );
          })
          .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        const items: MetricSummary[] = [];
        let skipped = 0;
        outer: for (const view of views) {
          const version = revisionOf(
            store.state,
            "semanticView",
            view.id,
          ).version;
          for (const metric of [...view.metrics].sort((a, b) =>
            a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
          )) {
            if (
              search &&
              ![
                metric.id,
                metric.label,
                metric.description ?? "",
                view.name,
              ].some((value) => value.toLowerCase().includes(search))
            )
              continue;
            if (skipped++ < options.offset) continue;
            items.push(metricSummary(view, metric, version));
            if (items.length > options.limit) break outer;
          }
        }
        const more = items.length > options.limit;
        json(res, 200, {
          items: items.slice(0, options.limit),
          nextOffset: more ? options.offset + options.limit : null,
        });
        return;
      }
      const metricMatch = path.match(
        /^\/api\/semantic-views\/([^/]+)\/metrics\/([^/]+)$/,
      );
      if (metricMatch && method === "GET") {
        const view = semanticView(decodeURIComponent(metricMatch[1]!));
        const metricId = decodeURIComponent(metricMatch[2]!);
        const graph = metricGraph(view);
        const metric = graph.definition(metricId);
        const detail: MetricDetail = {
          ...metricSummary(
            view,
            metric,
            revisionOf(store.state, "semanticView", view.id).version,
          ),
          definition: metric,
          datasetVersion: revisionOf(store.state, "dataset", view.datasetId)
            .version,
          grain: view.grain,
          dimensions: view.dimensions,
          ...(view.time ? { time: view.time } : {}),
          ...(view.where ? { fixedWhere: view.where } : {}),
          dependencies: graph.dependencies(metricId),
          dependents: graph.dependents(metricId),
          sourceFields: graph.sourceFields(metricId),
          lineage: "declared-dataset-fields",
          usages: store.state.dashboards
            .filter((d) => visibleDashboard(service, store.state, d))
            .flatMap((d) =>
              d.charts.flatMap((chart) => {
                const reference = chart.query.semantic;
                if (reference?.viewId !== view.id) return [];
                const selectedMetricIds = reference.metrics.filter(
                  (id) =>
                    id === metricId || graph.closure(id).includes(metricId),
                );
                return selectedMetricIds.length
                  ? [
                      {
                        dashboardId: d.id,
                        chartId: chart.id,
                        selectedMetricIds,
                        direct: selectedMetricIds.includes(metricId),
                      },
                    ]
                  : [];
              }),
            ),
        };
        json(res, 200, detail);
        return;
      }
      if (path === "/api/semantic-views" && method === "GET") {
        const search = url.searchParams.get("search")?.toLowerCase() ?? "";
        if (search.length > 200)
          fail(400, "INVALID_SEARCH", "Search is limited to 200 characters");
        json(
          res,
          200,
          (store.state.semanticViews ?? []).filter((v) => {
            const source = store.state.datasets.find(
              (d) => d.id === v.datasetId,
            );
            return (
              source &&
              visibleConnection(service, source.connectionId) &&
              (!search ||
                [
                  v.name,
                  v.description ?? "",
                  ...v.metrics.flatMap((m) => [
                    m.id,
                    m.label,
                    m.description ?? "",
                  ]),
                ].some((value) => value.toLowerCase().includes(search)))
            );
          }),
        );
        return;
      }
      if (path === "/api/semantic-views" && method === "POST") {
        const input = semanticViewInputSchema.parse(await body(req));
        const record = { id: randomUUID(), ...input };
        semanticOperation(() =>
          validateSemanticView(record, dataset(input.datasetId)),
        );
        await mutate((next) => {
          const source =
            next.datasets.find((d) => d.id === input.datasetId) ??
            fail(404, "NOT_FOUND", "Dataset no longer exists");
          semanticOperation(() => validateSemanticView(record, source));
          if ((next.semanticViews?.length ?? 0) >= 10000)
            fail(409, "ASSET_LIMIT", "Semantic view limit reached");
          (next.semanticViews ??= []).push(record);
          semanticOperation(() =>
            validateSemanticRelationships(next.semanticViews!, next.datasets),
          );
        });
        json(res, 201, record);
        return;
      }
      const semanticMatch = path.match(
        /^\/api\/semantic-views\/([^/]+)(?:\/(usage|check))?$/,
      );
      if (semanticMatch) {
        const id = decodeURIComponent(semanticMatch[1]!);
        const before = semanticView(id);
        if (method === "POST" && semanticMatch[2] === "check") {
          const ds = dataset(before.datasetId);
          const secret = connection(ds.connectionId).secret;
          const viewVersion = revisionOf(
            store.state,
            "semanticView",
            id,
          ).version;
          const datasetVersion = revisionOf(
            store.state,
            "dataset",
            ds.id,
          ).version;
          const validation = sqlDatasetValidationSchema.parse(await body(req));
          if (
            !ds.sql &&
            (Object.keys(validation.values).length ||
              Object.keys(validation.identity).length)
          )
            fail(
              400,
              "SQL_PARAMETER_SOURCE",
              "Author context parameters require a SQL dataset",
            );
          const unchanged = () => {
            checkCurrentQuery(ds, secret);
            if (
              revisionOf(store.state, "semanticView", id).version !==
                viewVersion ||
              JSON.stringify(semanticView(id)) !== JSON.stringify(before)
            )
              fail(
                409,
                "SEMANTIC_VIEW_CHANGED",
                "Semantic view changed during grain checking; retry",
              );
            if (
              revisionOf(store.state, "dataset", ds.id).version !==
              datasetVersion
            )
              fail(
                409,
                "DATASET_CHANGED",
                "Dataset changed during grain checking; retry",
              );
          };
          const queries = grainCheckQueries(
            before,
            ds.columns,
            ds.sql ? validation.values : undefined,
          );
          unchanged();
          validateDatasetQuery(queries.summary, ds);
          validateDatasetQuery(queries.duplicates, ds);
          const credential = decrypt(secret, key);
          const dialect = executor.sqlDialectFor
            ? executor.sqlDialectFor(credential)
            : executor.sqlDialect;
          const singleStatement =
            !!executor.executeStatement && supportsCheckedQuery(dialect);
          const summary = await execute(
            queries.summary,
            [],
            validation.identity,
            undefined,
            undefined,
            singleStatement ? before : undefined,
          );
          unchanged();
          const duplicateKeyFound = singleStatement
            ? checkedGrainDuplicate(summary, queries.duplicateField)
            : (await execute(queries.duplicates, [], validation.identity)).rows
                .length > 0;
          unchanged();
          const sourceRows = checkedCount(summary, queries.rows),
            nullKeyRows = checkedCount(summary, queries.nulls);
          json(res, 200, {
            viewId: id,
            datasetId: ds.id,
            viewVersion,
            datasetVersion,
            grain: before.grain,
            status:
              duplicateKeyFound || nullKeyRows !== "0"
                ? "invalid"
                : sourceRows === "0"
                  ? "empty"
                  : "valid",
            sourceRows,
            nullKeyRows,
            duplicateKeyFound,
            checkedAt: new Date().toISOString(),
            consistency: singleStatement
              ? "single-statement"
              : "separate-read-queries",
            persisted: false,
            context: {
              mode: "author-simulation",
              userParameterNames: Object.keys(validation.values),
              identityParameterNames: Object.keys(validation.identity),
              fixedViewFilter: !!before.where,
            },
          });
          return;
        }
        const usages = () =>
          store.state.dashboards
            .filter((d) => visibleDashboard(service, store.state, d))
            .flatMap((d) =>
              d.charts
                .filter((c) =>
                  semanticQueryViewIds(
                    c.query,
                    store.state.semanticViews ?? [],
                  ).includes(id),
                )
                .map((c) => ({
                  dashboardId: d.id,
                  chartId: c.id,
                  metricIds:
                    c.query.semantic?.viewId === id
                      ? c.query.semantic.metrics
                      : [],
                })),
            );
        if (method === "GET" && semanticMatch[2] !== "check") {
          json(
            res,
            200,
            semanticMatch[2]
              ? {
                  viewId: id,
                  datasetId: before.datasetId,
                  usages: usages(),
                  relationships: (store.state.semanticViews ?? [])
                    .filter((v) => {
                      const source = store.state.datasets.find(
                        (d) => d.id === v.datasetId,
                      );
                      return (
                        source &&
                        visibleConnection(service, source.connectionId)
                      );
                    })
                    .flatMap((v) =>
                      (v.relationships ?? [])
                        .filter((r) => r.targetViewId === id)
                        .map((r) => ({ viewId: v.id, relationshipId: r.id })),
                    ),
                }
              : before,
          );
          return;
        }
        if (!semanticMatch[2] && method === "PUT") {
          assertAssetVersion(
            store.state,
            "semanticView",
            id,
            req.headers["if-match"],
          );
          const record = {
            id,
            ...semanticViewInputSchema.parse(await body(req)),
          };
          dataset(record.datasetId);
          await mutate((next) => {
            assertAssetVersion(
              next,
              "semanticView",
              id,
              req.headers["if-match"],
            );
            const index =
              next.semanticViews?.findIndex((v) => v.id === id) ?? -1;
            if (index < 0)
              fail(404, "NOT_FOUND", "Semantic view no longer exists");
            if (
              JSON.stringify(next.semanticViews![index]) !==
              JSON.stringify(before)
            )
              fail(
                409,
                "SEMANTIC_VIEW_CHANGED",
                "Semantic view changed; reload and merge",
              );
            const source =
              next.datasets.find((d) => d.id === record.datasetId) ??
              fail(404, "NOT_FOUND", "Dataset no longer exists");
            semanticOperation(() => validateSemanticView(record, source));
            const views = next.semanticViews!.map((v) =>
              v.id === id ? record : v,
            );
            semanticOperation(() =>
              validateSemanticRelationships(views, next.datasets),
            );
            const affected = next.dashboards.filter((d) =>
              d.charts.some((c) =>
                semanticQueryViewIds(
                  c.query,
                  next.semanticViews ?? [],
                ).includes(id),
              ),
            );
            for (const saved of affected) {
              try {
                validateDashboard(
                  saved,
                  (datasetId) => next.datasets.find((d) => d.id === datasetId)!,
                  views,
                );
              } catch (error) {
                if (!(error instanceof ApiError)) throw error;
                throw new ApiError(
                  409,
                  "SEMANTIC_VIEW_IN_USE",
                  "Semantic update would invalidate a saved dashboard",
                  service
                    ? undefined
                    : { dashboardIds: affected.map((d) => d.id) },
                );
              }
            }
            next.semanticViews![index] = record;
            if (JSON.stringify(before) !== JSON.stringify(record))
              for (const saved of affected)
                saved.updatedAt = new Date(
                  Math.max(Date.now(), Date.parse(saved.updatedAt) + 1),
                ).toISOString();
          });
          json(res, 200, record);
          return;
        }
        if (!semanticMatch[2] && method === "DELETE") {
          await mutate((next) => {
            if (
              next.semanticViews?.some(
                (v) =>
                  v.id !== id &&
                  v.relationships?.some((r) => r.targetViewId === id),
              )
            )
              fail(
                409,
                "RESOURCE_IN_USE",
                "Remove incoming semantic relationships before deleting this view",
              );
            const affected = next.dashboards.filter((d) =>
              d.charts.some((c) =>
                semanticQueryViewIds(
                  c.query,
                  next.semanticViews ?? [],
                ).includes(id),
              ),
            );
            if (affected.length)
              throw new ApiError(
                409,
                "RESOURCE_IN_USE",
                "Update dependent dashboards before removing the semantic view",
                service
                  ? undefined
                  : { dashboardIds: affected.map((d) => d.id) },
              );
            next.semanticViews = next.semanticViews?.filter((v) => v.id !== id);
          });
          json(res, 200, { deleted: true, id });
          return;
        }
      }
      if (path === "/api/datasets" && method === "GET") {
        json(
          res,
          200,
          store.state.datasets.filter((d) =>
            visibleConnection(service, d.connectionId),
          ),
        );
        return;
      }
      if (path === "/api/datasets" && method === "POST") {
        const input = datasetInput.parse(await body(req));
        const originalSecret = connection(input.connectionId).secret;
        const record = await prepareDataset(randomUUID(), input);
        await mutate((next) => {
          if (!next.connections.some((c) => c.id === input.connectionId))
            fail(
              404,
              "NOT_FOUND",
              "Connection was removed while registering dataset",
            );
          if (
            next.connections.find((c) => c.id === input.connectionId)!
              .secret !== originalSecret
          )
            fail(
              409,
              "CONNECTION_CHANGED",
              "Connection changed; retry dataset registration",
            );
          next.datasets.push(record);
        });
        json(res, 201, record);
        return;
      }
      const datasetUpdate = path.match(/^\/api\/datasets\/([^/]+)$/);
      if (datasetUpdate && method === "PUT") {
        const did = decodeURIComponent(datasetUpdate[1]!);
        const before = dataset(did);
        assertAssetVersion(
          store.state,
          "dataset",
          did,
          req.headers["if-match"],
        );
        const input = datasetInput.parse(await body(req));
        const source = connection(input.connectionId);
        const record = await prepareDataset(did, input);
        await mutate((next) => {
          const index = next.datasets.findIndex((d) => d.id === did);
          if (index < 0)
            fail(404, "NOT_FOUND", "Dataset was removed while updating");
          assertAssetVersion(next, "dataset", did, req.headers["if-match"]);
          if (JSON.stringify(next.datasets[index]) !== JSON.stringify(before))
            fail(
              409,
              "DATASET_CHANGED",
              "Dataset changed; reload and retry the update",
            );
          if (
            next.connections.find((c) => c.id === input.connectionId)
              ?.secret !== source.secret
          )
            fail(
              409,
              "CONNECTION_CHANGED",
              "Connection changed; retry the dataset update",
            );
          for (const view of next.semanticViews ?? [])
            if (view.datasetId === did)
              semanticOperation(() => validateSemanticView(view, record));
          semanticOperation(() =>
            validateSemanticRelationships(
              next.semanticViews ?? [],
              next.datasets.map((d) => (d.id === did ? record : d)),
            ),
          );
          const affected = next.dashboards.filter((d) =>
            d.charts.some((c) =>
              semanticQueryDatasetIds(
                c.query,
                next.semanticViews ?? [],
              ).includes(did),
            ),
          );
          const typeChanges = before.sql
            ? changedSqlFields(
                before.fields,
                record.sql
                  ? record.fields
                  : record.columns.map((name) => ({
                      name,
                      databaseType: null,
                      nullable: null,
                    })),
              )
            : [];
          const changedNames = new Set(typeChanges.map((field) => field.name));
          if (
            typeChanges.length &&
            next.semanticViews?.some((v) => v.datasetId === did)
          )
            fail(
              409,
              "SEMANTIC_VIEW_IN_USE",
              "Migrate semantic views before changing their dataset field contract",
            );
          const typeAffected = affected.filter(
            (saved) =>
              changedNames.size &&
              saved.charts.some(
                (chart) =>
                  chart.query.datasetId === did &&
                  ([
                    ...drillFields(chart),
                    ...(chart.drilldown?.details?.columns ?? []),
                  ].some((field) => changedNames.has(field)) ||
                    dashboardFilterBindings(saved, chart.id).some((f) =>
                      changedNames.has(f.field),
                    ) ||
                    queryUsesSqlFields(
                      applyDateFilters(saved, chart, {}, true),
                      changedNames,
                    )),
              ),
          );
          if (typeAffected.length)
            throw new ApiError(
              409,
              "SQL_FIELD_CONTRACT_CHANGED",
              "SQL output types changed for fields used by saved dashboards; migrate dependent dashboards before updating",
              {
                fields: typeChanges,
                ...(service
                  ? {}
                  : { dashboardIds: typeAffected.map((d) => d.id) }),
              },
            );
          const invalid: string[] = [];
          for (const saved of affected) {
            try {
              validateDashboard(
                saved,
                (id) =>
                  id === did ? record : next.datasets.find((d) => d.id === id)!,
                next.semanticViews ?? [],
              );
            } catch (error) {
              if (!(error instanceof ApiError)) throw error;
              invalid.push(saved.id);
            }
          }
          if (invalid.length)
            throw new ApiError(
              409,
              "DATASET_IN_USE",
              "Dataset update would invalidate saved dashboards; update those dashboards first",
              service ? undefined : { dashboardIds: invalid },
            );
          const changed =
            JSON.stringify(before.sql) !== JSON.stringify(record.sql) ||
            JSON.stringify(before.fields) !== JSON.stringify(record.fields) ||
            before.connectionId !== input.connectionId ||
            before.schema !== input.schema ||
            before.table !== input.table ||
            JSON.stringify(before.columns) !== JSON.stringify(input.columns) ||
            JSON.stringify(before.joins ?? []) !==
              JSON.stringify(input.joins ?? []);
          next.datasets[index] = record;
          if (changed)
            for (const saved of affected)
              saved.updatedAt = new Date(
                Math.max(Date.now(), Date.parse(saved.updatedAt) + 1),
              ).toISOString();
        });
        json(res, 200, record);
        return;
      }
      if (path === "/api/query/validate" && method === "POST") {
        const input = querySchema.parse(await body(req));
        const ds = dataset(input.datasetId);
        validateDatasetQuery(input, ds);
        json(res, 200, {
          valid: true,
          datasetId: ds.id,
          outputFields: queryOutputFields(input, ds.columns),
          databaseExecuted: false,
        });
        return;
      }
      if (path === "/api/dashboards/validate" && method === "POST") {
        const input = dashboardInputSchema.parse(await body(req));
        validateDashboard(input);
        json(res, 200, {
          valid: true,
          databaseExecuted: false,
          charts: input.charts.map((chart) => ({
            id: chart.id,
            datasetId: chart.query.datasetId,
            outputFields: queryOutputFields(
              chart.query,
              dataset(chart.query.datasetId).columns,
            ),
          })),
        });
        return;
      }
      if (path === "/api/query/diagnose" && method === "POST") {
        const { identity, ...query } = queryExecutionInputSchema.parse(
          await body(req),
        );
        const ds = dataset(query.datasetId);
        const sourceVersion = revisionOf(store.state, "dataset", ds.id).version;
        const trace: AuthorTrace = { statements: [] };
        const entry = beginRun();
        let result: QueryResult | undefined;
        let diagnosticError: import("@flash_board/schema").AuthorDiagnostic["error"];
        await authorTrace.run(trace, async () => {
          try {
            result = await execute(query, [], identity);
          } catch (error) {
            if (
              !(error instanceof ApiError) ||
              [401, 403].includes(error.status)
            )
              throw error;
            requestIdentity.getStore()!.execution.runError = error.code;
            const reason = (error.details as { reason?: string } | undefined)
              ?.reason;
            const actions: Record<string, string> = {
              source_changed:
                "Refresh the catalog and dataset field contract; compare referenced columns and relations.",
              invalid_query:
                "Inspect the statement and parameter types; check casts, aggregation and arithmetic.",
              permission:
                "Verify the read-only database account can access the referenced relations.",
              authentication:
                "Check the connection credential on the backend; never place it in diagnostic output.",
              timeout:
                "Reduce the selected range or result complexity; inspect the query plan in your database.",
              unavailable:
                "Check database connectivity and availability before retrying.",
            };
            diagnosticError = {
              code: error.code,
              message: error.message,
              ...(reason ? { reason } : {}),
              nextAction:
                actions[reason ?? ""] ??
                "Inspect the input schema, registered asset versions and statement; correct the definition before retrying.",
            };
          }
        });
        checkExecutionIdentity();
        runtime.finish(entry, diagnosticError?.code);
        const report: import("@flash_board/schema").AuthorDiagnostic = {
          requestId: entry.record.requestId,
          outcome: diagnosticError ? "failed" : "completed",
          phase:
            trace.statements.length || result
              ? "execution"
              : entry.admitted
                ? "unknown"
                : "validation",
          statementCapture: trace.statements.length
            ? "available"
            : "unavailable",
          source: {
            datasetId: ds.id,
            connectionId: ds.connectionId,
            version: sourceVersion,
            kind: ds.sql ? "sql" : "table",
          },
          ...trace,
          execution: runtime.snapshot(entry),
          ...(result
            ? {
                result: {
                  columns: result.columns,
                  rowCount: result.rowCount,
                  truncated: result.truncated,
                },
              }
            : {}),
          ...(diagnosticError ? { error: diagnosticError } : {}),
        };
        json(res, 200, report);
        return;
      }
      if (path === "/api/query" && method === "POST") {
        const { identity, ...query } = queryExecutionInputSchema.parse(
          await body(req),
        );
        json(res, 200, await execute(query, [], identity));
        return;
      }
      if (path === "/api/dashboards" && method === "GET") {
        json(
          res,
          200,
          store.state.dashboards.filter((d) =>
            visibleDashboard(service, store.state, d),
          ),
        );
        return;
      }
      if (path === "/api/dashboards" && method === "POST") {
        const input = dashboardInputSchema.parse(await body(req));
        validateDashboard(input);
        const now = new Date().toISOString();
        const record = {
          ...input,
          id: randomUUID(),
          createdAt: now,
          updatedAt: now,
        };
        await mutate((next) => {
          validateDashboard(input);
          next.dashboards.push(record);
        });
        jsonDashboard(res, 201, record);
        return;
      }
      if (dashMatch) {
        const did = decodeURIComponent(dashMatch[1]!);
        const saved = dashboard(did);
        if (method === "GET" && !dashMatch[2]) {
          jsonDashboard(res, 200, viewerDashboard(saved, claims));
          return;
        }
        if (method === "PUT" && !dashMatch[2]) {
          const condition = req.headers["if-match"];
          if (condition === undefined)
            fail(
              428,
              "PRECONDITION_REQUIRED",
              "Supply the version or updatedAt revision you edited",
            );
          let expectedRevision: string | undefined;
          const numericVersion =
            typeof condition === "string" && condition.startsWith('"v');
          if (numericVersion)
            assertAssetVersion(store.state, "dashboard", did, condition);
          else if (condition !== undefined) {
            if (
              typeof condition !== "string" ||
              !condition.startsWith('"') ||
              !condition.endsWith('"')
            )
              fail(
                400,
                "INVALID_PRECONDITION",
                "If-Match must contain one quoted updatedAt revision",
              );
            const parsed = z
              .string()
              .datetime()
              .safeParse((condition as string).slice(1, -1));
            if (!parsed.success)
              fail(
                400,
                "INVALID_PRECONDITION",
                "If-Match must contain one quoted updatedAt revision",
              );
            expectedRevision = parsed.data;
          }
          const input = dashboardInputSchema.parse(await body(req));
          validateDashboard(input);
          const record = {
            ...input,
            id: saved.id,
            createdAt: saved.createdAt,
            updatedAt: new Date(
              Math.max(Date.now(), Date.parse(saved.updatedAt) + 1),
            ).toISOString(),
          };
          await mutate((next) => {
            const index = next.dashboards.findIndex((d) => d.id === did);
            if (index < 0)
              fail(404, "NOT_FOUND", "Dashboard was removed while updating");
            const currentRevision = next.dashboards[index]!.updatedAt;
            if (numericVersion)
              assertAssetVersion(next, "dashboard", did, condition);
            if (
              expectedRevision !== undefined &&
              currentRevision !== expectedRevision
            )
              throw new ApiError(
                412,
                "REVISION_CONFLICT",
                "Dashboard changed. Reload it and merge your changes before retrying.",
                { currentRevision },
              );
            validateDashboard(input);
            record.updatedAt = new Date(
              Math.max(
                Date.now(),
                Date.parse(next.dashboards[index]!.updatedAt) + 1,
              ),
            ).toISOString();
            next.dashboards[index] = record;
          });
          jsonDashboard(res, 200, record);
          return;
        }
        if (method === "POST" && dashMatch[2]) {
          const chart =
            saved.charts.find(
              (c) => c.id === decodeURIComponent(dashMatch[2]!),
            ) ?? fail(404, "NOT_FOUND", "Chart not found");
          const input = chartQueryInputSchema.parse(await body(req));
          authorizeChart(
            claims?.permissions,
            chart,
            input,
            saved,
            req.headers.accept?.includes(
              "application/vnd.flashboard.export+json",
            ),
          );
          if (
            Object.keys(input.dateFilters ?? {}).some(
              (id) => !saved.dateFilters?.some((f) => f.id === id),
            )
          )
            fail(
              400,
              "INVALID_DATE_FILTER",
              "Date filter is not declared by this dashboard",
            );
          const rangeNow = (dependencies.queryClock ?? Date.now)();
          const drill = resolveChartDrill(
            chart,
            input.drill,
            applyDateFilters(saved, chart, input.dateFilters),
            chart.query.semantic
              ? semanticView(chart.query.semantic.viewId)
              : undefined,
            rangeNow,
          );
          const runChart = () =>
            execute(
              querySchema.parse({
                ...drill.query,
                ...(input.parameters
                  ? {
                      parameters: {
                        ...chart.query.parameters,
                        ...input.parameters,
                      },
                    }
                  : {}),
                offset:
                  (drill.query.offset ?? 0) +
                  (drill.details
                    ? 0
                    : (input.page ?? 0) * (drill.query.limit ?? 1000)),
              }),
              [
                ...mapDashboardFilters(saved, chart.id, input.filters),
                ...(claims?.rowFilters ?? []),
              ],
              claims?.identity?.[chart.query.datasetId] ?? {},
              drill.details
                ? {
                    ...drill.details,
                    offset: (input.page ?? 0) * (drill.details.limit ?? 100),
                  }
                : undefined,
              input.explain && chart.showExplanation
                ? {
                    filters: input.filters ?? [],
                    drill: input.drill,
                    fixedConditions: !!(
                      chart.query.filters?.length || chart.query.where
                    ),
                  }
                : undefined,
              undefined,
              rangeNow,
            );
          const { replayOf, ...selection } = input;
          const enabled = input.explain && chart.showExplanation;
          if (replayOf && !enabled)
            fail(403, "FORBIDDEN", "Replay requires an enabled explanation.");
          const connectionId = dataset(chart.query.datasetId).connectionId;
          const chartResult = enabled
            ? await traces.run(
                {
                  state: readState,
                  dashboardId: did,
                  chartId: chart.id,
                  dimensions: drill.query.dimensions ?? [],
                  owner: runtimeOwner(),
                  connectionId,
                  credential: () =>
                    decrypt(connection(connectionId).secret, key),
                  preview: !!requestIdentity.getStore()?.preview,
                  selection,
                  replayOf,
                },
                runChart,
              )
            : await runChart();
          checkExecutionIdentity();
          json(res, 200, {
            ...chartResult,
            ...(drill.onlyPeriod ? { onlyPeriod: drill.onlyPeriod } : {}),
            ...(claims?.permissions && !claims.permissions.exportCsv
              ? { exportCsv: false }
              : {}),
          });
          return;
        }
      }
      const sessionRevokeMatch = path.match(
        /^\/api\/dashboards\/([^/]+)\/embed\/sessions\/revoke$/,
      );
      if (sessionRevokeMatch && method === "POST") {
        const input = embedSessionRevokeSchema.parse(await body(req));
        const id = decodeURIComponent(sessionRevokeMatch[1]!);
        const previewIds = [...previews]
          .filter(
            ([sid, entry]) =>
              entry.dashboardId === id &&
              (!service || service.id === entry.issuer) &&
              ("sessionId" in input
                ? sid === input.sessionId
                : entry.accessHash === accessKeyHash(id, input.accessKey)),
          )
          .map(([sid]) => sid);
        const live = store.state.dashboards.some((d) => d.id === id);
        if (!previewIds.length || live) dashboard(id);
        const revoked = await store.mutate((next) => {
          if (service) {
            const current = authenticateService(
              req.headers.authorization!.slice(7),
              next,
            );
            checkServiceScopes(current, method, path);
            if (
              live &&
              !visibleDashboard(
                current,
                next,
                next.dashboards.find((d) => d.id === id) ??
                  fail(404, "NOT_FOUND", "Dashboard not found"),
              )
            )
              fail(404, "NOT_FOUND", "Dashboard not found");
          }
          pruneEmbedSessions(next);
          const before = next.embedSessions!.length;
          next.embedSessions = next.embedSessions!.filter(
            (record) =>
              record.dashboardId !== id ||
              ("sessionId" in input
                ? record.id !== input.sessionId
                : record.accessKeyHash !== accessKeyHash(id, input.accessKey)),
          );
          appendAudit(
            next,
            auditContext,
            "embed.revoke",
            "success",
            undefined,
            { kind: "dashboard", id },
          );
          return before - next.embedSessions.length;
        });
        for (const sid of previewIds) previews.delete(sid);
        json(res, 200, {
          dashboardId: id,
          revoked: revoked + previewIds.length,
        });
        return;
      }
      const revokeMatch = path.match(
        /^\/api\/dashboards\/([^/]+)\/embed\/revoke$/,
      );
      if (revokeMatch && method === "POST") {
        z.object({})
          .strict()
          .parse(await body(req));
        const id = decodeURIComponent(revokeMatch[1]!);
        const result = await mutate((next) => {
          const saved =
            next.dashboards.find((d) => d.id === id) ??
            fail(404, "NOT_FOUND", "Dashboard not found");
          saved.updatedAt = new Date(
            Math.max(Date.now(), Date.parse(saved.updatedAt) + 1),
          ).toISOString();
          return {
            dashboardId: id,
            revision: saved.updatedAt,
            revoked: true as const,
          };
        });
        json(res, 200, result);
        return;
      }
      const embedMatch = path.match(/^\/api\/dashboards\/([^/]+)\/embed$/);
      if (embedMatch && method === "POST") {
        const input = embedInputSchema.parse(await body(req));
        if (service)
          authenticateService(req.headers.authorization!.slice(7), store.state);
        json(
          res,
          200,
          await issueEmbed(decodeURIComponent(embedMatch[1]!), input),
        );
        return;
      }
      fail(404, "NOT_FOUND", "Route not found");
    } catch (error) {
      requestIdentity.getStore()!.execution.runError =
        error instanceof ApiError
          ? error.code
          : error instanceof DrillError
            ? "INVALID_DRILL"
            : error instanceof DimensionFilterError
              ? "INVALID_FILTER"
              : error instanceof DateFilterError
                ? "INVALID_DATE_FILTER"
                : error instanceof ZodError
                  ? "VALIDATION_ERROR"
                  : "INTERNAL_ERROR";
      if (error instanceof ApiError && error.status === 429)
        res.setHeader("Retry-After", "60");
      if (res.headersSent) {
        res.end();
        return;
      }
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        try {
          await store.mutate((next) =>
            appendAudit(next, auditContext, "access.denied", "failure"),
          );
        } catch {
          error = new ApiError(
            503,
            "AUDIT_UNAVAILABLE",
            "Cannot record access decision; inspect metadata storage",
          );
          requestIdentity.getStore()!.execution.runError = "AUDIT_UNAVAILABLE";
        }
      }
      if (
        error instanceof ApiError &&
        ["BODY_TOO_LARGE", "BODY_TIMEOUT", "REQUEST_ABORTED"].includes(
          error.code,
        )
      )
        closeAfterResponse();
      if (error instanceof DrillError) {
        json(res, 400, {
          error: { code: "INVALID_DRILL", message: error.message },
        });
      } else if (error instanceof DimensionFilterError) {
        json(res, 400, {
          error: { code: "INVALID_FILTER", message: error.message },
        });
      } else if (error instanceof DateFilterError) {
        json(res, 400, {
          error: { code: "INVALID_DATE_FILTER", message: error.message },
        });
      } else if (error instanceof ZodError) {
        json(res, 400, {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid request",
            details: validationIssues(error),
          },
        });
      } else if (error instanceof ApiError) {
        json(res, error.status, {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details ? { details: error.details } : {}),
          },
        });
      } else {
        json(res, 500, {
          error: { code: "INTERNAL_ERROR", message: "Internal server error" },
        });
      }
    } finally {
      const ctx = requestIdentity.getStore()!;
      if (ctx.execution.run)
        runtime.finish(
          ctx.execution.run,
          ctx.execution.runError ??
            (res.statusCode >= 400 ? "REQUEST_FAILED" : undefined),
        );
      if (operations && (operation || ctx.execution.run)) {
        const run = ctx.execution.run;
        const status = run?.record.status;
        const result =
          status === "cancelled"
            ? "cancelled"
            : res.statusCode >= 500
              ? "failed"
              : res.statusCode >= 400
                ? "rejected"
                : status === "failed"
                  ? "failed"
                  : "completed";
        operations.record(
          auditContext.requestId,
          ctx.embed
            ? "embed:" + (ctx.embed.quotaKey ?? ctx.token!)
            : auditContext.actor.kind +
                ":" +
                ("id" in auditContext.actor ? auditContext.actor.id : ""),
          operation ?? { action: "query" },
          result,
        );
      }
      handlerDone = true;
      responseDone ||= res.writableFinished || res.destroyed;
      release();
    }
  };
  const server = http.createServer((req, res) =>
    requestIdentity.run(
      {
        audit: newAuditContext(),
        execution: { controller: new AbortController() },
      },
      () => handleRequest(req, res),
    ),
  );
  server.once("close", () => {
    closed = true;
    releaseWhenDrained();
  });
  server.on("error", () => {
    if (!server.listening) {
      closed = true;
      releaseWhenDrained();
    }
  });
  // A closed server's in-memory state cannot safely be reused after another writer.
  const listen = server.listen;
  let attemptedListen = false;
  Object.defineProperty(server, "listen", {
    value: function (...args: unknown[]) {
      if (attemptedListen || closed)
        throw new Error("Create a new server instance before listening again");
      attemptedListen = true;
      return Reflect.apply(listen, server, args);
    },
  });
  server.maxConnections = config.maxHttpConnections;
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  return server;
}
export async function startServer(overrides: Partial<ServerConfig> = {}) {
  const config = loadConfig(overrides);
  const server = await createServer(config);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.port, () => {
      server.off("error", reject);
      resolve();
    });
  });
  return server;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  startServer()
    .then((s) => {
      for (const signal of ["SIGINT", "SIGTERM"] as const) {
        process.once(signal, () => {
          s.close(() => {
            process.exitCode = 0;
          });
          s.closeIdleConnections();
        });
      }
      console.log(
        `Flashboard API listening on ${(s.address() as import("node:net").AddressInfo).port}`,
      );
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
