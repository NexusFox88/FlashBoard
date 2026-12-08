import {
  querySchema,
  queryOutputFields,
  type Query,
  type Dataset,
  type Filter,
} from "@flashboard/schema";
import { fail } from "../errors.js";
function mysqlBucket(field: string, grain: string) {
  const formats: Record<string, string> = {
    hour: "%Y-%m-%d %H:00:00",
    day: "%Y-%m-%d 00:00:00",
    month: "%Y-%m-01 00:00:00",
  };
  const expression = formats[grain]
    ? `DATE_FORMAT(${field}, '${formats[grain]}')`
    : grain === "week"
      ? `DATE_SUB(DATE(${field}), INTERVAL WEEKDAY(${field}) DAY)`
      : grain === "quarter"
        ? `TIMESTAMPADD(QUARTER, QUARTER(${field}) - 1, MAKEDATE(YEAR(${field}), 1))`
        : `MAKEDATE(YEAR(${field}), 1)`;
  return `CAST(${expression} AS DATETIME)`;
}
function sqliteBucket(field: string, grain: string) {
  const formats: Record<string, string> = {
    hour: "%Y-%m-%d %H:00:00",
    day: "%Y-%m-%d 00:00:00",
    month: "%Y-%m-01 00:00:00",
    year: "%Y-01-01 00:00:00",
  };
  if (formats[grain]) return `strftime('${formats[grain]}', ${field})`;
  if (grain === "week")
    return `datetime(${field}, 'start of day', '-' || ((CAST(strftime('%w', ${field}) AS INTEGER) + 6) % 7) || ' days')`;
  return `datetime(${field}, 'start of month', '-' || ((CAST(strftime('%m', ${field}) AS INTEGER) - 1) % 3) || ' months')`;
}
/** Compile only structured, validated queries; every identifier is checked and quoted. */
export function compileQuery(
  query: Query,
  dataset: Dataset,
  extraFilters: Filter[] = [],
  dialect:
    | "postgres"
    | "duckdb"
    | "mysql"
    | "clickhouse"
    | "sqlite"
    | "trino"
    | "mssql" = "postgres",
) {
  const delimiter = dialect === "mysql" ? "`" : '"';
  const quote = (value: string) =>
    delimiter +
    (dialect === "clickhouse"
      ? value.replaceAll("\\", "\\\\")
      : value
    ).replaceAll(delimiter, delimiter + delimiter) +
    delimiter;
  const allowed = new Set(dataset.columns);
  const column = (name: string) => {
    if (!allowed.has(name))
      fail(400, "INVALID_COLUMN", `Column is not registered: ${name}`);
    return dialect === "clickhouse"
      ? `${quote("flashboard_source")}.${quote(name)}`
      : quote(name);
  };
  query = querySchema.parse(query);
  const dims = query.dimensions ?? [],
    times = query.timeDimensions ?? [],
    metrics = query.metrics ?? [],
    filters = [...(query.filters ?? []), ...extraFilters];
  const values: unknown[] = [];
  const bind = (value: unknown) => {
    values.push(value);
    if (dialect === "clickhouse") {
      const type =
        typeof value === "boolean"
          ? "Bool"
          : typeof value === "number"
            ? Number.isInteger(value)
              ? "Int64"
              : "Float64"
            : "String";
      return `{p${values.length}:${type}}`;
    }
    if (dialect === "mssql") return "@p" + values.length;
    return dialect === "mysql" || dialect === "trino" || dialect === "sqlite"
      ? "?"
      : "$" + values.length;
  };
  const compileFilters = (
    items: Filter[],
    resolve: (field: string) => string,
  ) =>
    items.map((f) => {
      const name = resolve(f.field);
      if (f.op === "in" || f.op === "not_in") {
        const items = f.value as (string | number | boolean | null)[];
        if (!items.length)
          return dialect === "mssql"
            ? f.op === "in"
              ? "1=0"
              : "1=1"
            : f.op === "in"
              ? "FALSE"
              : "TRUE";
        const nonNull = items.filter((v) => v !== null);
        if (f.op === "not_in") {
          const excluded = nonNull.length
            ? `${name} NOT IN (${nonNull.map(bind).join(", ")})`
            : undefined;
          if (items.includes(null))
            return excluded
              ? `(${excluded} AND ${name} IS NOT NULL)`
              : `${name} IS NOT NULL`;
          return `(${excluded} OR ${name} IS NULL)`;
        }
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
  const groups = [
    ...dims.map(column),
    ...times.map((t) =>
      dialect === "mssql"
        ? `DATETRUNC(${t.grain === "week" ? "iso_week" : t.grain}, CAST(SWITCHOFFSET(CAST(${column(t.field)} AS datetimeoffset), '+00:00') AS datetime2))`
        : dialect === "sqlite"
          ? sqliteBucket(column(t.field), t.grain)
          : dialect === "mysql"
            ? mysqlBucket(column(t.field), t.grain)
            : dialect === "clickhouse"
              ? `toDateTime64(dateTrunc(${bind(t.grain)}, ${column(t.field)}, 'UTC'), 3, 'UTC')`
              : dialect === "trino"
                ? `date_trunc(${bind(t.grain)}, CAST(${column(t.field)} AS TIMESTAMP WITH TIME ZONE) AT TIME ZONE 'UTC')`
                : dialect === "postgres"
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
    ...metrics.map((m) => {
      const conditions = compileFilters(m.filters ?? [], column);
      const value = m.field ? column(m.field) : conditions.length ? "1" : "*";
      const argument = conditions.length
        ? `CASE WHEN ${conditions.join(" AND ")} THEN ${value} ELSE NULL END`
        : value;
      const aggregate =
        dialect === "mssql"
          ? m.op === "count_distinct"
            ? `COUNT_BIG(DISTINCT ${argument})`
            : m.op === "count"
              ? `COUNT_BIG(${argument})`
              : m.op === "avg"
                ? `AVG(CAST(${argument} AS FLOAT))`
                : `${m.op.toUpperCase()}(${argument})`
          : dialect === "clickhouse"
            ? `${m.op === "count_distinct" ? "uniqExact" : m.op === "count" ? "count" : m.op + "OrNull"}(${argument})`
            : m.op === "count_distinct"
              ? `COUNT(DISTINCT ${argument})`
              : `${m.op.toUpperCase()}(${argument})`;
      return `${aggregate} AS ${quote(m.as)}`;
    }),
  ];
  const where = compileFilters(filters, column);
  const aggregateWhere = compileFilters(query.aggregateFilters ?? [], quote);
  const order = (query.orderBy ?? []).map((o) => {
    if (!output.includes(o.field))
      fail(
        400,
        "INVALID_COLUMN",
        `Order field must be an output column: ${o.field}`,
      );
    const sorted = `${quote(o.field)} ${o.direction.toUpperCase()}`;
    if (!o.nulls) return sorted;
    return dialect === "mssql"
      ? `CASE WHEN ${quote(o.field)} IS NULL THEN 0 ELSE 1 END ${o.nulls === "first" ? "ASC" : "DESC"}, ${sorted}`
      : dialect === "mysql"
        ? `(${quote(o.field)} IS NULL) ${o.nulls === "first" ? "DESC" : "ASC"}, ${sorted}`
        : `${sorted} NULLS ${o.nulls.toUpperCase()}`;
  });
  const limit = query.limit ?? 1000;
  const select = `SELECT ${selected.join(", ")} FROM ${quote(dataset.schema)}.${quote(dataset.table)}${dialect === "clickhouse" ? " AS " + quote("flashboard_source") : ""}${where.length ? " WHERE " + where.join(" AND ") : ""}${metrics.length && groups.length ? " GROUP BY " + (dialect === "trino" || dialect === "sqlite" ? groups.map((_, i) => i + 1) : groups).join(", ") : ""}`;
  const float = (alias: string) => {
    const name = quote(alias);
    if (dialect === "mysql") return `(${name} + 0e0)`;
    if (dialect === "clickhouse") return `toFloat64(${name})`;
    return `CAST(${name} AS ${dialect === "postgres" ? "DOUBLE PRECISION" : dialect === "sqlite" ? "REAL" : dialect === "mssql" ? "FLOAT" : "DOUBLE"})`;
  };
  // Derive ratios after aggregation, then filter/order/page the resulting outputs.
  // Scale is a bounded finite number validated by querySchema, never user SQL.
  const ratios = (query.ratios ?? []).map(
    (r) =>
      `(${float(r.numerator)} / NULLIF(${float(r.denominator)}, 0)) * ${String(r.scale ?? 1)} AS ${quote(r.as)}`,
  );
  const projected = ratios.length
    ? `SELECT *, ${ratios.join(", ")} FROM (${select}) AS ${quote("flashboard_aggregates")}`
    : select;
  // MySQL cannot safely reference aggregate aliases inside ORDER BY expressions.
  // ClickHouse also resolves source/alias collisions differently from PostgreSQL.
  // Sort the projected columns in an outer query, preserving output-name semantics.
  const statement =
    dialect === "clickhouse" ||
    aggregateWhere.length ||
    ((dialect === "mysql" || dialect === "mssql") &&
      query.orderBy?.some((o) => o.nulls))
      ? `SELECT * FROM (${projected}) AS ${quote("flashboard_result")}${aggregateWhere.length ? " WHERE " + aggregateWhere.join(" AND ") : ""}`
      : projected;
  const pageLimit =
    dialect === "postgres" || dialect === "duckdb"
      ? bind(limit + 1)
      : String(limit + 1);
  const offset = query.offset ?? 0;
  const skip = offset
    ? ` OFFSET ${dialect === "postgres" || dialect === "duckdb" ? bind(offset) : String(offset)}`
    : "";
  const page =
    dialect === "mssql"
      ? ` OFFSET ${offset} ROWS FETCH NEXT ${pageLimit} ROWS ONLY`
      : dialect === "trino"
        ? `${skip} LIMIT ${pageLimit}`
        : ` LIMIT ${pageLimit}${skip}`;
  return {
    text: `${statement}${order.length ? " ORDER BY " + order.join(", ") : dialect === "mssql" ? " ORDER BY (SELECT NULL)" : ""}${page}`,
    values,
    limit,
  };
}
