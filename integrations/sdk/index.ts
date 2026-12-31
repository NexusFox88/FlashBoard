import { z } from "zod";
import {
  datasetRecordSchema,
  filterSchema,
  querySchema,
  semanticViewRecordSchema,
  resolveSemanticQuery,
  validateSemanticView,
  type Filter,
  type QueryResult,
  type SemanticViewInput,
} from "@flash_board/schema";
import { compileQuery } from "../../apps/server/src/data/structured-query.js";
import { sqlDialects } from "../../apps/server/src/data/dialects.js";

export type Dialect =
  | "postgres"
  | "mysql"
  | "sqlite"
  | "duckdb"
  | "trino"
  | "clickhouse"
  | "mssql"
  | "starrocks"
  | "doris";
export type DashboardModel = {
  dialect: Dialect;
  source: { schema: string; table: string; columns: string[] };
  scope: string[];
  grain: SemanticViewInput["grain"];
  dimensions: SemanticViewInput["dimensions"];
  metrics: SemanticViewInput["metrics"];
  where?: SemanticViewInput["where"];
  charts: Array<{
    id: string;
    title: string;
    type: "metric" | "line" | "bar" | "table";
    dimension?: string;
    metric: string;
    limit?: number;
  }>;
  timeoutMs?: number;
};
export type Statement = {
  text: string;
  values: unknown[];
  signal: AbortSignal;
};
export type DashboardHost<C> = {
  authorize: (
    context: C,
  ) =>
    | Promise<Record<string, string | number | boolean> | null>
    | Record<string, string | number | boolean>
    | null;
  execute: (
    statement: Statement,
    context: C,
  ) => Promise<readonly Record<string, unknown>[]>;
};
export type Panel = {
  id: string;
  title: string;
  type: "metric" | "line" | "bar" | "table";
  x?: string;
  y: string;
  selectable: boolean;
  data: QueryResult;
  page?: { index: number; size: number; canAdvance: boolean };
};
export type DashboardResult = { charts: Panel[] };
export type Report<C> = {
  run: (
    context: C,
    input?: unknown,
    signal?: AbortSignal,
  ) => Promise<DashboardResult>;
  handle: (request: Request, context: C) => Promise<Response>;
};
export type { Filter };
export class ReportError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
  ) {
    super(code);
  }
}
const denied = () => new ReportError(403, "ACCESS_DENIED");
const invalid = () => new ReportError(400, "INVALID_FILTERS");
const name = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,62}$/)
  .refine((s) => !Object.hasOwn(Object.prototype, s));
const chartSpec = z.strictObject({
  id: z.string().min(1).max(128),
  title: z.string().min(1).max(200),
  type: z.enum(["metric", "bar", "line", "table"]),
  dimension: name.optional(),
  metric: name,
  limit: z.number().int().min(1).max(1000).default(200),
});
const selection = z.strictObject({
  filters: z.array(filterSchema).max(16).optional(),
  page: z
    .strictObject({
      chartId: chartSpec.shape.id,
      index: z.number().int().min(0).max(100000),
    })
    .optional(),
});
const valueSchema = z.union([
  z.number().finite(),
  z.boolean(),
  z.string().min(1).max(512),
]);
function unique(items: string[]) {
  if (new Set(items).size !== items.length)
    throw Error("Duplicate name in report definition");
}
function validValue(type: string, value: unknown) {
  if (type === "number")
    return typeof value === "number" && Number.isFinite(value);
  if (type === "boolean") return typeof value === "boolean";
  if (typeof value !== "string" || value.includes("\0") || value.length > 512)
    return false;
  if (type === "date")
    return (
      /^\d{4}-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value
    );
  if (type === "timestamp")
    return (
      /^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(value) &&
      Number.isFinite(Date.parse(value))
    );
  return true;
}
function cell(value: unknown, type?: string) {
  // node-postgres maps a DATE to local midnight. Keep its civil date for the next filter.
  if (type === "date" && value instanceof Date) {
    return [
      String(value.getFullYear()).padStart(4, "0"),
      String(value.getMonth() + 1).padStart(2, "0"),
      String(value.getDate()).padStart(2, "0"),
    ].join("-");
  }
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  )
    return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  throw new Error("Invalid query result");
}
async function body(request: Request) {
  if (request.method !== "POST") throw new ReportError(405, "POST_REQUIRED");
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    throw new ReportError(415, "JSON_REQUIRED");
  const reader = request.body?.getReader();
  if (!reader) throw invalid();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0,
    text = "";
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 16384) {
        void reader.cancel().catch(() => {});
        throw new ReportError(413, "BODY_TOO_LARGE");
      }
      text += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    throw error instanceof ReportError ? error : invalid();
  } finally {
    reader.releaseLock();
  }
}

/** Construct once per trusted definition. Each call resolves a fresh host scope. */
export function createDashboard<C>(
  definition: DashboardModel,
  host: DashboardHost<C>,
): Report<C> {
  const { dialect } = definition;
  if (!Object.hasOwn(sqlDialects, dialect)) throw Error("Unknown SQL dialect");
  const timeout = z
    .number()
    .int()
    .min(1)
    .max(60000)
    .parse(definition.timeoutMs ?? 5000);
  const dataset = datasetRecordSchema.parse({
    id: "host",
    connectionId: "host",
    name: "host",
    schema: definition.source.schema,
    table: definition.source.table,
    columns: definition.source.columns,
  });
  const scope = z.array(name).min(1).max(16).parse(definition.scope);
  unique(scope);
  unique(dataset.columns);
  for (const key of scope)
    if (!dataset.columns.includes(key)) throw Error("Unknown scope field");
  const view = semanticViewRecordSchema.parse({
    name: "report",
    id: "report",
    datasetId: dataset.id,
    grain: definition.grain,
    dimensions: definition.dimensions.map((d) => ({
      ...d,
      filterable: d.filterable ?? false,
    })),
    metrics: definition.metrics,
    where: definition.where,
  });
  if (view.grain.enforce)
    throw Error(
      "Check physical uniqueness in the host before using this dashboard",
    );
  validateSemanticView(view, dataset);
  const exposed = new Map(view.dimensions.map((d) => [name.parse(d.field), d]));
  for (const metric of view.metrics) name.parse(metric.id);
  for (const key of scope)
    if (exposed.has(key) && exposed.get(key)?.filterable)
      throw Error("Scope fields must not be filterable");
  const charts = z.array(chartSpec).min(1).max(20).parse(definition.charts);
  unique(charts.map((c) => c.id));
  type Chart = (typeof charts)[number];
  function resolve(chart: Chart, metrics: string[]) {
    const { dimension, limit } = chart;
    const query = resolveSemanticQuery(
      querySchema.parse({
        datasetId: dataset.id,
        semantic: { viewId: view.id, metrics },
        dimensions: dimension ? [dimension] : [],
        limit,
        orderBy: dimension ? [{ field: dimension, direction: "asc" }] : [],
      }),
      view,
      dataset,
    );
    compileQuery(query, dataset, [], dialect);
    return query;
  }
  // Validate panels independently. A wider query must never make a valid
  // dashboard fail just because the combined dependency graph is too large.
  const plans = charts.map((chart, index) => {
    const { dimension, metric, type } = chart;
    if (
      (type !== "metric" && !dimension) ||
      (type === "metric" && dimension) ||
      scope.includes(dimension ?? "")
    )
      throw Error("Invalid chart dimension");
    const query = resolve(chart, [metric]);
    const format = view.metrics.find((m) => m.id === metric)?.format;
    return { chart, query, format, index };
  });
  type Plan = (typeof plans)[number];
  function batch(items: Plan[]): { items: Plan[]; query: Plan["query"] }[] {
    const first = items[0];
    const metrics = [...new Set(items.map((p) => p.chart.metric))];
    if (metrics.length === 1) return [{ items, query: first.query }];
    const bases = new Set(
      items.flatMap((p) => p.query.metrics?.map((m) => m.as) ?? []),
    );
    const derived = new Set(
      items.flatMap((p) => p.query.calculations?.map((m) => m.as) ?? []),
    );
    if (bases.size > 20 || derived.size > 40) {
      const mid = Math.floor(items.length / 2);
      return [...batch(items.slice(0, mid)), ...batch(items.slice(mid))];
    }
    return [{ items, query: resolve(first.chart, metrics) }];
  }
  const groups = new Map<string, Plan[]>();
  for (const plan of plans) {
    // Every panel uses the same model, row policy and interactive filters.
    const key = JSON.stringify([plan.chart.dimension, plan.chart.limit]);
    const items = groups.get(key) ?? [];
    items.push(plan);
    groups.set(key, items);
  }
  const batches = [...groups.values()].flatMap(batch);
  async function run(
    context: C,
    input: unknown = {},
    signal?: AbortSignal,
  ): Promise<DashboardResult> {
    let auth: Awaited<ReturnType<DashboardHost<C>["authorize"]>>;
    try {
      auth = await host.authorize(context);
    } catch {
      throw denied();
    }
    if (!auth) throw denied();
    const fixed: Filter[] = scope.map((field) => {
      const v = valueSchema.safeParse(
        Object.hasOwn(auth, field) ? auth[field] : undefined,
      );
      if (!v.success) throw denied();
      return { field, op: "eq", value: v.data };
    });
    const parsed = selection.safeParse(input);
    if (!parsed.success) throw invalid();
    const filters = parsed.data.filters ?? [];
    for (const f of filters) {
      const dim = exposed.get(f.field);
      if (
        !dim?.filterable ||
        scope.includes(f.field) ||
        !["eq", "gte", "lt"].includes(f.op) ||
        (f.op !== "eq" && ["string", "boolean"].includes(dim.type)) ||
        !validValue(dim.type, f.value)
      )
        throw invalid();
    }
    const page = parsed.data.page;
    let requests = batches;
    if (page) {
      const plan = plans.find((p) => p.chart.id === page.chartId);
      if (!plan?.chart.dimension) throw invalid();
      const offset = page.index * plan.chart.limit;
      if (offset > 100000) throw invalid();
      requests = [{ items: [plan], query: { ...plan.query, offset } }];
    }
    const statements = requests.map(({ items, query }) => ({
      items,
      ...compileQuery(query, dataset, [...fixed, ...filters], dialect),
    }));
    const deadline = AbortSignal.timeout(timeout);
    const abort = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const results: Panel[] = [];
    try {
      for (const { items, text, values, limit } of statements) {
        abort.throwIfAborted();
        let cancel!: () => void;
        const aborted = new Promise<never>((_, reject) => {
          cancel = () => reject(abort.reason);
          abort.addEventListener("abort", cancel, { once: true });
        });
        let rows;
        try {
          rows = await Promise.race([
            host.execute({ text, values, signal: abort }, context),
            aborted,
          ]);
        } finally {
          abort.removeEventListener("abort", cancel);
        }
        abort.throwIfAborted();
        for (const { chart, format, index } of items) {
          const { id, type, title, dimension: x, metric: y } = chart;
          const columns = x ? [x, y] : [y];
          const data: QueryResult = {
            columns,
            truncated: rows.length > limit,
            rowCount: Math.min(limit, rows.length),
            rows: rows
              .slice(0, limit)
              .map((row) =>
                Object.fromEntries(
                  columns.map((k) => [
                    k,
                    cell(row[k], k === x ? exposed.get(k)?.type : undefined),
                  ]),
                ),
              ),
            ...(format ? { formats: { [y]: format } } : {}),
          };
          results[page ? 0 : index] = {
            id,
            type,
            title,
            x,
            y,
            selectable: !!x && !!exposed.get(x)?.filterable,
            data,
            ...((page || data.truncated) && x
              ? {
                  page: {
                    index: page?.index ?? 0,
                    size: limit,
                    canAdvance:
                      data.truncated &&
                      ((page?.index ?? 0) + 1) * limit <= 100000,
                  },
                }
              : {}),
          };
        }
      }
    } catch {
      if (abort.aborted)
        throw new ReportError(
          deadline.aborted ? 504 : 408,
          deadline.aborted ? "QUERY_TIMEOUT" : "QUERY_CANCELLED",
        );
      throw new ReportError(500, "QUERY_FAILED");
    }
    return { charts: results };
  }
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  async function handle(request: Request, context: C) {
    try {
      return Response.json(
        await run(context, await body(request), request.signal),
        { headers },
      );
    } catch (error) {
      const e =
        error instanceof ReportError
          ? error
          : new ReportError(500, "REPORT_UNAVAILABLE");
      return Response.json({ error: e.code }, { status: e.status, headers });
    }
  }
  return { run, handle };
}
