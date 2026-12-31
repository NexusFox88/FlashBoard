import { z } from "zod";
import {
  metricFormatSchema,
  type Filter,
  type MetricFormat,
} from "@flash_board/schema";
import type { DashboardHost } from "./index.js";
import {
  cell,
  chartSpec,
  explain,
  type ExplainOptions,
  createReport,
  invalid,
  name,
  RequestError,
  unique,
  validValue,
  type Panel,
  type Report,
} from "./runtime.js";

type Field<R> = Extract<keyof R, string>;
type Value = number | bigint | string | null;
type Scope = Readonly<Record<string, string | boolean | number>>;
const dimension = z.strictObject({
  field: name,
  type: z.enum(["string", "number", "date", "boolean"]),
  filterable: z.boolean().default(false),
});
const chart = chartSpec.extend({
  explain: chartSpec.shape.explain
    .unwrap()
    .extend({ numerator: name.optional(), denominator: name.optional() })
    .optional(),
  format: metricFormatSchema.optional(),
  details: z.array(name).min(1).max(20).optional(),
});
export type QueryDashboard<R extends object> = {
  scope: Field<R>[];
  /** Stable identity of one business fact within a scope. */
  key: Field<R>[];
  dimensions?: Array<{
    field: Field<R>;
    type: "string" | "number" | "date" | "boolean";
    filterable?: boolean;
  }>;
  metrics: Record<string, (rows: readonly R[]) => Value>;
  eligible?: Record<string, (row: R) => boolean>;
  charts: Array<{
    explain?: ExplainOptions & { numerator?: string; denominator?: string };
    id: string;
    title: string;
    type: Panel["type"];
    metric: string;
    dimension?: Field<R>;
    format?: MetricFormat;
    limit?: number;
    details?: Field<R>[];
  }>;
  timeoutMs?: number;
};
export type QueryHost<C, R extends object> = Pick<
  DashboardHost<C>,
  "authorize" | "recheckAccess"
> & {
  load: (
    request: {
      scope: Scope;
      filters: readonly Filter[];
      signal: AbortSignal;
      limit: number;
    },
    context: C,
  ) => readonly R[] | Promise<readonly R[]>;
};
const maxRows = 5000;
function field(row: object, key: string) {
  if (!Object.hasOwn(row, key)) throw Error("Missing query field");
  return (row as Record<string, unknown>)[key];
}
// Flat projections only. Unknown object identities must never silently collapse.
function sameRow(a: object, b: object) {
  const columns = Object.keys(a);
  return (
    columns.length === Object.keys(b).length &&
    columns.every(
      (k) => Object.hasOwn(b, k) && Object.is(field(a, k), field(b, k)),
    )
  );
}
function compare(a: unknown, b: unknown) {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a as string) < (b as string) ? -1 : 1;
}
function matches(row: object, f: Filter) {
  const v = field(row, f.field);
  if (f.op === "eq") return v === f.value;
  if (v === null) return false;
  return f.op === "lt" ? compare(v, f.value) < 0 : compare(v, f.value) >= 0;
}
function pageInfo(index: number, size: number, length: number) {
  const more = (index + 1) * size < length;
  return { index, size, canAdvance: more };
}

/** Adapt a bounded, scoped business query. Large fact tables belong in createDashboard. */
export function createQueryDashboard<C, R extends object>(
  definition: QueryDashboard<R>,
  host: QueryHost<C, R>,
): Report<C> {
  const keys = z.array(name).min(1).max(16).parse(definition.key);
  unique(keys);
  const dims = z
    .array(dimension)
    .max(32)
    .parse(definition.dimensions ?? []);
  unique(dims.map((d) => d.field));
  const exposed = new Map(dims.map((d) => [d.field, d]));
  const specs = z.array(chart).min(1).max(20).parse(definition.charts);
  unique(specs.map((c) => c.id));
  const metrics = new Map(Object.entries(definition.metrics));
  const eligible = new Map(Object.entries(definition.eligible ?? {}));
  for (const [id, fn] of eligible)
    if (!metrics.has(id) || typeof fn !== "function")
      throw Error("Invalid eligibility rule");
  for (const c of specs) {
    if (c.explain) {
      const { numerator: n, denominator: d } = c.explain;
      if (
        c.type !== "metric" ||
        !!n !== !!d ||
        (n && d && (!metrics.has(n) || !metrics.has(d)))
      )
        throw Error("Invalid metric explanation");
    }
    if (
      typeof metrics.get(c.metric) !== "function" ||
      c.metric === c.dimension ||
      (c.type === "metric"
        ? !!c.dimension
        : !c.dimension || !exposed.has(c.dimension))
    )
      throw Error("Invalid chart definition");
    if (c.details) unique(c.details);
  }
  for (const s of definition.scope) {
    if (exposed.has(s) || specs.some((c) => c.details?.includes(s)))
      throw Error("Scope fields are private");
  }
  return createReport(
    definition,
    host,
    exposed,
    async ({ filters, fixed, page, drill, chartId }, context, signal) => {
      const id = chartId ?? page?.chartId ?? drill?.chartId;
      const active = id ? specs.filter((c) => c.id === id) : specs;
      if (
        !active.length ||
        (drill && drill.index * 50 >= maxRows) ||
        (page && page.index * active[0].limit >= maxRows) ||
        (page && !active[0].dimension) ||
        (drill && !active[0].details)
      )
        throw invalid();
      const scope = Object.freeze(
        Object.fromEntries(fixed.map((f) => [f.field, f.value])),
      ) as Scope;
      const loaded = await host.load(
        {
          scope,
          filters: structuredClone(filters),
          signal,
          limit: maxRows + 1,
        },
        context,
      );
      signal.throwIfAborted();
      if (!Array.isArray(loaded)) throw Error("Invalid business query");
      if (loaded.length > maxRows) throw new RequestError(422, "TOO_MANY_ROWS");
      const facts = new Map<string, R>();
      let duplicates = 0;
      for (const row of loaded) {
        if (
          !fixed.every(
            (f) =>
              Object.hasOwn(row, f.field) && field(row, f.field) === f.value,
          )
        )
          throw new RequestError(403, "ACCESS_DENIED");
        const identity = JSON.stringify(
          keys.map((k) => {
            const id = field(row, k);
            if ((typeof id !== "string" || !id) && !Number.isSafeInteger(id))
              throw Error("Invalid fact key");
            return id;
          }),
        );
        const previous = facts.get(identity);
        if (previous) {
          if (!sameRow(previous, row))
            throw new RequestError(409, "CONFLICTING_FACT");
          if (filters.every((f) => matches(row, f))) duplicates++;
          continue;
        }
        for (const d of dims) {
          const value = field(row, d.field);
          if (value !== null && !validValue(d.type, value))
            throw Error("Invalid dimension");
        }
        facts.set(identity, row);
      }
      const rows = Array.from(facts.values()).filter((row) =>
        filters.every((f) => matches(row, f)),
      );
      function applicable(metric: string, input: R[]) {
        const rule = eligible.get(metric);
        return rule
          ? input.filter((row) => {
              const keep = rule(row);
              if (typeof keep !== "boolean")
                throw Error("Invalid eligibility result");
              return keep;
            })
          : input;
      }
      if (drill) {
        const spec = active[0],
          columns = spec.details!,
          size = 50;
        const ordered = applicable(spec.metric, rows).sort((a, b) => {
          for (const k of keys) {
            const x = field(a, k),
              y = field(b, k);
            const cmp = compare(typeof x, typeof y) || compare(x, y);
            if (cmp) return cmp;
          }
          return 0;
        });
        const start = drill.index * size;

        const data = ordered
          .slice(start, start + size)
          .map((row) =>
            Object.fromEntries(columns.map((k) => [k, cell(field(row, k))])),
          );
        const info = pageInfo(drill.index, size, ordered.length);
        return {
          charts: [
            {
              id: spec.id,
              title: spec.title,
              type: "table",
              records: true,
              y: columns[0],
              selectable: false,
              page: info,
              data: {
                rows: data,
                columns: [...columns],
                rowCount: data.length,
                truncated: info.canAdvance,
              },
            },
          ],
        };
      }
      const grouped = new Map<string, Map<unknown, R[]>>();
      const charts = active.map((spec): Panel => {
        const { dimension: x, metric: y, type, title, limit, format } = spec;
        const measure = metrics.get(y)!;
        const value = (slice: R[]) => {
          const v = measure(applicable(y, slice));
          if (v !== null && !["number", "string", "bigint"].includes(typeof v))
            throw Error("Expected numeric value");
          if (typeof v === "string" && !/^-?\d+(\.\d+)?$/.test(v))
            throw Error("Expected numeric value");
          return cell(v);
        };
        let data: Record<string, ReturnType<typeof cell>>[];
        let info: Panel["page"];
        if (x) {
          let groups = grouped.get(x);
          if (!groups) {
            groups = new Map();
            for (const row of rows) {
              const k = field(row, x);
              const group = groups.get(k) ?? [];
              group.push(row);
              groups.set(k, group);
            }
            grouped.set(x, groups);
          }
          const index = page?.index ?? 0;

          info = pageInfo(index, limit, groups.size);
          data = Array.from(groups)
            .sort(([a], [b]) => compare(a, b))
            .slice(index * limit, (index + 1) * limit)
            .map(([k, slice]) => ({ [x]: cell(k), [y]: value(slice) }));
        } else data = [{ [y]: value(rows) }];
        let explanation: Panel["explanation"];
        if (spec.explain) {
          const { numerator: n, denominator: d } = spec.explain;
          const included = applicable(y, rows);
          explanation = explain(
            spec.explain,
            filters,
            n && d
              ? [metrics.get(n)!(included), metrics.get(d)!(included)]
              : undefined,
          ).explanation!;
          Object.assign(explanation, {
            included: included.length,
            excluded: rows.length - included.length,
            duplicates,
          });
          if (n && d) {
            const value = data[0][y],
              a = explanation.numerator,
              b = explanation.denominator;
            const expected =
              a == null || b == null || Number(b) === 0
                ? null
                : Number(a) / Number(b);
            if (
              expected === null
                ? value !== null
                : value === null ||
                  !Number.isFinite(expected) ||
                  Math.abs(Number(value) - expected) >
                    1e-9 * Math.max(1, Math.abs(expected))
            )
              throw new RequestError(409, "METRIC_MISMATCH");
          }
        }
        return {
          ...(explanation ? { explanation } : {}),
          id: spec.id,
          type,
          title,
          x,
          y,
          selectable: x ? !!exposed.get(x)?.filterable : false,
          ...(spec.details ? { canDrill: true } : {}),
          ...(info && (page || info.canAdvance) ? { page: info } : {}),
          data: {
            rows: data,
            columns: x ? [x, y] : [y],
            rowCount: data.length,
            truncated: !!info?.canAdvance,
            ...(format ? { formats: { [y]: format } } : {}),
          },
        };
      });
      return { charts };
    },
  );
}
