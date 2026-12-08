import {
  querySchema,
  queryOutputFields,
  type Query,
  type Dataset,
  type Filter,
} from "@flashboard/schema";
import { fail } from "../errors.js";
const quote = (value: string) => '"' + value.replaceAll('"', '""') + '"';
/** Compile only structured, validated queries; every identifier is checked and quoted. */
export function compileQuery(
  query: Query,
  dataset: Dataset,
  extraFilters: Filter[] = [],
  dialect: "postgres" | "duckdb" = "postgres",
) {
  const allowed = new Set(dataset.columns);
  const column = (name: string) => {
    if (!allowed.has(name))
      fail(400, "INVALID_COLUMN", `Column is not registered: ${name}`);
    return quote(name);
  };
  query = querySchema.parse(query);
  const dims = query.dimensions ?? [],
    times = query.timeDimensions ?? [],
    metrics = query.metrics ?? [],
    filters = [...(query.filters ?? []), ...extraFilters];
  const values: unknown[] = [];
  const bind = (value: unknown) => {
    values.push(value);
    return "$" + values.length;
  };
  const groups = [
    ...dims.map(column),
    ...times.map((t) =>
      dialect === "postgres"
        ? `date_trunc(${bind(t.grain)}::text, ${column(t.field)}::timestamptz, 'UTC')`
        : `date_trunc(${bind(t.grain)}::VARCHAR, CAST(${column(t.field)} AS TIMESTAMP))`,
    ),
  ];
  const names = [...dims, ...times.map((t) => t.as)];
  const output = queryOutputFields(query, dataset.columns);
  if (new Set(output).size !== output.length)
    fail(400, "INVALID_QUERY", "Output columns must be unique");
  const dimensionSelections = [
    ...dims.map(column),
    ...times.map((t, i) => `${groups[dims.length + i]} AS ${quote(t.as)}`),
  ];
  const selected = [
    ...(names.length
      ? dimensionSelections
      : metrics.length
        ? []
        : dataset.columns.map(column)),
    ...metrics.map(
      (m) =>
        `${m.op.toUpperCase()}(${m.field ? column(m.field) : "*"}) AS ${quote(m.as)}`,
    ),
  ];
  const where = filters.map((f) => {
    const name = column(f.field);
    if (f.op === "in") {
      const items = f.value as (string | number | boolean | null)[];
      if (!items.length) return "FALSE";
      const nonNull = items.filter((v) => v !== null);
      const terms = nonNull.length
        ? [`${name} IN (${nonNull.map(bind).join(", ")})`]
        : [];
      if (items.includes(null)) terms.push(`${name} IS NULL`);
      return "(" + terms.join(" OR ") + ")";
    }
    if (f.value === null) {
      if (f.op === "eq") return `${name} IS NULL`;
      if (f.op === "neq") return `${name} IS NOT NULL`;
      fail(400, "INVALID_FILTER", "Null supports only eq, neq or in");
    }
    return `${name} ${{ eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" }[f.op]} ${bind(f.value)}`;
  });
  const order = (query.orderBy ?? []).map((o) => {
    if (!output.includes(o.field))
      fail(
        400,
        "INVALID_COLUMN",
        `Order field must be an output column: ${o.field}`,
      );
    return `${quote(o.field)} ${o.direction.toUpperCase()}`;
  });
  const limit = query.limit ?? 1000;
  return {
    text: `SELECT ${selected.join(", ")} FROM ${quote(dataset.schema)}.${quote(dataset.table)}${where.length ? " WHERE " + where.join(" AND ") : ""}${metrics.length && groups.length ? " GROUP BY " + groups.join(", ") : ""}${order.length ? " ORDER BY " + order.join(", ") : ""} LIMIT ${bind(limit + 1)}`,
    values,
    limit,
  };
}
