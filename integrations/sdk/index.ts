import { z } from "zod";
import {
  datasetRecordSchema,
  querySchema,
  semanticViewRecordSchema,
  resolveSemanticQuery,
  validateSemanticView,
  type QueryResult,
  type SemanticViewInput,
} from "@flash_board/schema";
import { compileQuery } from "../../apps/server/src/data/structured-query.js";
import { sqlDialects } from "../../apps/server/src/data/dialects.js";

import {
  explain,
  type ExplainOptions,
  name,
  chartSpec,
  cell,
  createReport,
  invalid,
  unique,
  type Panel,
  type Report,
} from "./runtime.js";
export {
  ReportError,
  type Report,
  type MetricExplanation,
  type ExplainOptions,
  type Panel,
  type DashboardResult,
  type Filter,
} from "./runtime.js";
export {
  createQueryDashboard,
  type QueryDashboard,
  type QueryHost,
} from "./queries.js";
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
    explain?: ExplainOptions;
  }>;
  timeoutMs?: number;
};
export type Statement = {
  text: string;
  values: unknown[];
  signal: AbortSignal;
};
export type DashboardHost<C> = {
  /** Re-read live access before returning a result. */
  recheckAccess?: boolean;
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
/** Construct once per trusted definition. Each call resolves a fresh host scope. */
export function createDashboard<C>(
  definition: DashboardModel,
  host: DashboardHost<C>,
): Report<C> {
  const { dialect } = definition;
  if (!Object.hasOwn(sqlDialects, dialect)) throw Error("Unknown SQL dialect");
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
    if (chart.explain && type !== "metric")
      throw Error("Only metric cards support explanations");
    const m = view.metrics.find((m) => m.id === metric);
    const parts =
      chart.explain && m?.kind === "ratio" ? [m.numerator, m.denominator] : [];
    const visible = [...new Set([metric, ...parts])];
    const query = resolve(chart, visible);
    const format = view.metrics.find((m) => m.id === metric)?.format;
    return { chart, query, format, index, visible, parts };
  });
  type Plan = (typeof plans)[number];
  function batch(items: Plan[]): { items: Plan[]; query: Plan["query"] }[] {
    const first = items[0];
    const metrics = [...new Set(items.flatMap((p) => p.visible))];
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

  return createReport(
    definition,
    host,
    exposed,
    async ({ page, chartId, drill, filters, fixed }, context, abort) => {
      if (drill) throw invalid();
      let requests = batches;
      if (chartId) {
        const plan = plans.find((p) => p.chart.id === chartId);
        if (!plan) throw invalid();
        requests = [{ items: [plan], query: plan.query }];
      }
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

      const results: Panel[] = [];
      for (const { items, text, values, limit } of statements) {
        abort.throwIfAborted();
        const rows = await host.execute(
          { text, values, signal: abort },
          context,
        );
        abort.throwIfAborted();
        for (const { chart, format, index, parts } of items) {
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
          results[page || chartId ? 0 : index] = {
            id,
            type,
            title,
            x,
            y,
            ...explain(
              chart.explain,
              filters,
              parts.length && rows[0]
                ? [rows[0][parts[0]], rows[0][parts[1]]]
                : undefined,
            ),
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

      return { charts: results };
    },
  );
}
