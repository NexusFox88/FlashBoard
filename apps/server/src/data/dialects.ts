import type { SqlDialect, TimeGrain, BindValue } from "./sql-dialect.js";
import { fail } from "../errors.js";
export type { SqlDialect } from "./sql-dialect.js";

const quote = (value: string) => '"' + value.replaceAll('"', '""') + '"';
const order: SqlDialect["order"] = (expression, direction, nulls) =>
  `${expression} ${direction.toUpperCase()}${nulls ? " NULLS " + nulls.toUpperCase() : ""}`;
const limitPage =
  (bound: boolean, offsetFirst = false): SqlDialect["page"] =>
  (order, limit, offset, bind) => {
    const count = bound ? bind(limit) : String(limit);
    const skip = offset
      ? ` OFFSET ${bound ? bind(offset) : String(offset)}`
      : "";
    return (
      (order.length ? " ORDER BY " + order.join(", ") : "") +
      (offsetFirst ? `${skip} LIMIT ${count}` : ` LIMIT ${count}${skip}`)
    );
  };
const standard = {
  quoteIdentifier: quote,
  parameter: (index: number) => "$" + index,
  contains: (field: string, parameter: string) =>
    `strpos(${field}, ${parameter}) > 0`,
  booleanPredicate: (value: boolean) => (value ? "TRUE" : "FALSE"),
  aggregate: (operation, argument) =>
    operation === "count_distinct"
      ? `COUNT(DISTINCT ${argument})`
      : `${operation.toUpperCase()}(${argument})`,
  float: (expression: string) => `CAST(${expression} AS DOUBLE)`,
  order,
  page: limitPage(true),
  groupBy: "expression",
  projection: "when-filtered",
} satisfies Omit<SqlDialect, "timeBucket">;
function mysqlBucket(field: string, grain: TimeGrain) {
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
function sqliteBucket(field: string, grain: TimeGrain, weekStart = 1) {
  const formats: Record<string, string> = {
    hour: "%Y-%m-%d %H:00:00",
    day: "%Y-%m-%d 00:00:00",
    month: "%Y-%m-01 00:00:00",
    year: "%Y-01-01 00:00:00",
  };
  if (formats[grain]) return `strftime('${formats[grain]}', ${field})`;
  if (grain === "week")
    return `datetime(${field}, 'start of day', '-' || ((CAST(strftime('%w', ${field}) AS INTEGER) + ${7 - (weekStart % 7)}) % 7) || ' days')`;
  return `datetime(${field}, 'start of month', '-' || ((CAST(strftime('%m', ${field}) AS INTEGER) - 1) % 3) || ' months')`;
}

/** Keep repeated local hours separate by preserving the input instant's offset. */
function zonedBucket(
  field: string,
  grain: TimeGrain,
  timezone: string,
  bind: BindValue,
  weekStart = 1,
) {
  const zone = bind(timezone);
  const instant = `CAST(${field} AS TIMESTAMPTZ)`;
  const local = `timezone(${zone}, ${instant})`;
  const shift =
    grain === "week" && weekStart !== 1
      ? `(${bind(weekStart - 1)} * INTERVAL '1 day')`
      : undefined;
  const truncated = shift
    ? `(date_trunc(${bind(grain)}, ${local} - ${shift}) + ${shift})`
    : `date_trunc(${bind(grain)}, ${local})`;
  return grain === "hour"
    ? `(${instant} - (${local} - ${truncated}))`
    : `timezone(${zone}, ${truncated})`;
}

/** Immutable built-in syntax strategies. MariaDB deliberately shares the MySQL strategy. */
const temporalBounds: NonNullable<SqlDialect["timeRangeBounds"]> = (
  field,
  kind,
  start,
  end,
) => {
  const type = kind === "date" ? "DATE" : "TIMESTAMPTZ";
  return `(CAST(${field} AS ${type}) >= CAST(${start} AS ${type}) AND CAST(${field} AS ${type}) < CAST(${end} AS ${type}))`;
};
const temporalRange: NonNullable<SqlDialect["timeRange"]> = (
  field,
  range,
  bind,
) => {
  return temporalBounds(field, range.type, bind(range.start), bind(range.end));
};
export const sqlDialects = Object.freeze({
  postgres: Object.freeze({
    ...standard,
    timeRange: temporalRange,
    timeRangeBounds: temporalBounds,
    zonedTimeBucket: zonedBucket,
    timeBucket: (field: string, grain: TimeGrain, bind: BindValue) =>
      `date_trunc(${bind(grain)}::text, ${field}::timestamptz, 'UTC')`,
    float: (expression: string) => `CAST(${expression} AS DOUBLE PRECISION)`,
  } satisfies SqlDialect),
  duckdb: Object.freeze({
    ...standard,
    timeRange: temporalRange,
    timeRangeBounds: temporalBounds,
    zonedTimeBucket: zonedBucket,
    timeBucket: (field: string, grain: TimeGrain, bind: BindValue) =>
      `date_trunc(${bind(grain)}::VARCHAR, CAST(${field} AS TIMESTAMP))`,
  } satisfies SqlDialect),
  mysql: Object.freeze({
    ...standard,
    quoteIdentifier: (value: string) => "`" + value.replaceAll("`", "``") + "`",
    parameter: () => "?",
    contains: (field, parameter) =>
      `LOCATE(CAST(${parameter} AS BINARY), CAST(${field} AS BINARY)) > 0`,
    timeBucket: mysqlBucket,
    float: (expression: string) => `(${expression} + 0e0)`,
    order: (expression, direction, nulls) =>
      nulls
        ? `(${expression} IS NULL) ${nulls === "first" ? "DESC" : "ASC"}, ${order(expression, direction)}`
        : order(expression, direction),
    page: limitPage(false),
    projection: "when-null-sorted",
  } satisfies SqlDialect),
  starrocks: Object.freeze({
    ...standard,
    quoteIdentifier: (value: string) => "`" + value.replaceAll("`", "``") + "`",
    parameter: () => "?",
    contains: (field, parameter) => `instr(${field}, ${parameter}) > 0`,
    timeBucket: (field: string, grain: TimeGrain) =>
      `date_trunc('${grain}', ${field})`,
    page: limitPage(false),
    projection: "always",
  } satisfies SqlDialect),
  doris: Object.freeze({
    ...standard,
    quoteIdentifier: (value: string) => "`" + value.replaceAll("`", "``") + "`",
    parameter: () => "?",
    contains: (field, parameter) => `instr(${field}, ${parameter}) > 0`,
    timeBucket: (field: string, grain: TimeGrain) =>
      `date_trunc(${field}, '${grain}')`,
    page: limitPage(false),
    projection: "always",
  } satisfies SqlDialect),
  sqlite: Object.freeze({
    ...standard,
    timeRangeBounds: (field, type, start, end) => {
      const convert = type === "date" ? "date" : "julianday";
      return `(${convert}(${field}) >= ${convert}(${start}) AND ${convert}(${field}) < ${convert}(${end}))`;
    },
    timeRange: (field, range, bind) => {
      const convert = range.type === "date" ? "date" : "julianday";
      return `(${convert}(${field}) >= ${convert}(${bind(range.start)}) AND ${convert}(${field}) < ${convert}(${bind(range.end)}))`;
    },
    parameter: () => "?",
    contains: (field, parameter) => `instr(${field}, ${parameter}) > 0`,
    timeBucket: (field: string, grain: TimeGrain) => sqliteBucket(field, grain),
    zonedTimeBucket: (
      field: string,
      grain: TimeGrain,
      timezone: string,
      _bind: BindValue,
      weekStart = 1,
    ) => {
      if (timezone !== "UTC")
        fail(400, "UNSUPPORTED_QUERY", "SQLite reporting timezone must be UTC");
      return sqliteBucket(field, grain, weekStart);
    },
    float: (expression: string) => `CAST(${expression} AS REAL)`,
    page: limitPage(false),
    groupBy: "ordinal",
  } satisfies SqlDialect),
  trino: Object.freeze({
    ...standard,
    parameter: () => "?",
    timeBucket: (field: string, grain: TimeGrain, bind: BindValue) =>
      `date_trunc(${bind(grain)}, CAST(${field} AS TIMESTAMP WITH TIME ZONE) AT TIME ZONE 'UTC')`,
    page: limitPage(false, true),
    groupBy: "ordinal",
  } satisfies SqlDialect),
  clickhouse: Object.freeze({
    ...standard,
    contains: (field, parameter) => `position(${field}, ${parameter}) > 0`,
    quoteIdentifier: (value: string) => quote(value.replaceAll("\\", "\\\\")),
    parameter: (index, value) => {
      const type =
        typeof value === "boolean"
          ? "Bool"
          : typeof value === "number"
            ? Number.isInteger(value)
              ? "Int64"
              : "Float64"
            : "String";
      return `{p${index}:${type}}`;
    },
    timeBucket: (field: string, grain: TimeGrain, bind: BindValue) =>
      `toDateTime64(dateTrunc(${bind(grain)}, ${field}, 'UTC'), 3, 'UTC')`,
    aggregate: (operation, argument) =>
      `${operation === "count_distinct" ? "uniqExact" : operation === "count" ? "count" : operation + "OrNull"}(${argument})`,
    float: (expression: string) => `toFloat64(${expression})`,
    page: limitPage(false),
    sourceAlias: "flashboard_source",
    projection: "always",
  } satisfies SqlDialect),
  mssql: Object.freeze({
    ...standard,
    contains: (field, parameter) =>
      `CHARINDEX(${parameter}, ${field} COLLATE Latin1_General_100_BIN2) > 0`,
    parameter: (index: number) => "@p" + index,
    booleanPredicate: (value: boolean) => (value ? "1=1" : "1=0"),
    timeBucket: (field: string, grain: TimeGrain) =>
      `DATETRUNC(${grain === "week" ? "iso_week" : grain}, CAST(SWITCHOFFSET(CAST(${field} AS datetimeoffset), '+00:00') AS datetime2))`,
    aggregate: (operation, argument) =>
      operation === "count_distinct"
        ? `COUNT_BIG(DISTINCT ${argument})`
        : operation === "count"
          ? `COUNT_BIG(${argument})`
          : operation === "avg"
            ? `AVG(CAST(${argument} AS FLOAT))`
            : `${operation.toUpperCase()}(${argument})`,
    float: (expression: string) => `CAST(${expression} AS FLOAT)`,
    order: (expression, direction, nulls) =>
      nulls
        ? `CASE WHEN ${expression} IS NULL THEN 0 ELSE 1 END ${nulls === "first" ? "ASC" : "DESC"}, ${order(expression, direction)}`
        : order(expression, direction),
    page: (order, limit, offset) =>
      ` ORDER BY ${order.length ? order.join(", ") : "(SELECT NULL)"} OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`,
    projection: "when-null-sorted",
  } satisfies SqlDialect),
});
export type BuiltinSqlDialect = keyof typeof sqlDialects;
