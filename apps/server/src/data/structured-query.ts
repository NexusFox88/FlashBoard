import {
  sqlDialects,
  type BuiltinSqlDialect,
  type SqlDialect,
} from "./dialects.js";
import {
  querySchema,
  resolveTimeRange,
  filterSchema,
  queryOutputFields,
  type Query,
  type Filter,
  type FilterExpression,
} from "@flash_board/schema";
import { fail } from "../errors.js";
import { compileRelations, type RelationalDataset } from "./relations.js";
/** Compile only structured, validated queries; every identifier is checked and quoted. */
export function compileQuery(
  query: Query,
  dataset: RelationalDataset,
  extraFilters: Filter[] = [],
  dialect: BuiltinSqlDialect | SqlDialect = "postgres",
  source?: { text: string; values: unknown[] },
) {
  if (query.semantic)
    fail(
      400,
      "SEMANTIC_CONTEXT_REQUIRED",
      "Resolve semantic references before compiling a query",
    );
  const syntax: SqlDialect | undefined =
    typeof dialect === "string"
      ? Object.hasOwn(sqlDialects, dialect)
        ? sqlDialects[dialect]
        : undefined
      : dialect;
  if (!syntax) throw new Error("Unknown SQL dialect");
  const quote = syntax.quoteIdentifier;
  if (dataset.sql && !source)
    fail(
      400,
      "SQL_SOURCE_REQUIRED",
      "SQL datasets require the authorized SQL execution path",
    );
  if (query.parameters)
    fail(
      400,
      "SQL_PARAMETER_SOURCE",
      "Parameters require a SQL dataset execution context",
    );
  const relation = compileRelations(dataset, syntax, source?.text);
  const column = relation.column;
  query = querySchema.parse(query);
  const dims = query.dimensions ?? [],
    times = query.timeDimensions ?? [],
    metrics = query.metrics ?? [],
    filters = [
      ...(query.filters ?? []),
      ...extraFilters.map((f) => filterSchema.parse(f)),
    ];
  const values: unknown[] = [...(source?.values ?? [])];
  const bind = (value: unknown) => {
    values.push(value);
    return syntax.parameter(values.length, value);
  };
  const compileFilters = (
    items: Filter[],
    resolve: (field: string) => string,
  ) =>
    items.map((f) => {
      const name = resolve(f.field);
      if (f.op === "contains") {
        const contains =
          syntax.contains ??
          fail(
            400,
            "UNSUPPORTED_QUERY",
            "This SQL dialect does not implement literal text search",
          );
        // Empty-needle functions differ across engines (notably SQL Server).
        // Preserve one public non-NULL contract without invoking those functions.
        if (f.value === "") return `${name} IS NOT NULL`;
        return contains(name, bind(f.value));
      }
      if (f.op === "in" || f.op === "not_in") {
        const items = f.value as (string | number | boolean | null)[];
        if (!items.length) return syntax.booleanPredicate(f.op === "not_in");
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
  const compileExpression = (
    expression: FilterExpression,
    resolve: (field: string) => string,
  ): string => {
    if ("field" in expression) return compileFilters([expression], resolve)[0];
    const items = "all" in expression ? expression.all : expression.any;
    return (
      "(" +
      items
        .map((item) => compileExpression(item, resolve))
        .join("all" in expression ? " AND " : " OR ") +
      ")"
    );
  };
  const groups = [
    ...dims.map(column),
    ...times.map((t) =>
      (t.timezone && t.timezone !== "UTC") || (t.weekStart ?? 1) !== 1
        ? (
            syntax.zonedTimeBucket ??
            fail(
              400,
              "UNSUPPORTED_QUERY",
              "This SQL dialect does not implement the requested reporting calendar",
            )
          )(column(t.field), t.grain, t.timezone ?? "UTC", bind, t.weekStart)
        : syntax.timeBucket(column(t.field), t.grain, bind),
    ),
  ];
  const names = [...dims, ...times.map((t) => t.as)];
  const output = queryOutputFields(query, dataset.columns);
  if (new Set(output).size !== output.length)
    fail(400, "INVALID_QUERY", "Output columns must be unique");
  const dimensionSelections = [
    ...dims.map(relation.select),
    ...times.map((t, i) => `${groups[dims.length + i]} AS ${quote(t.as)}`),
  ];
  const selected = [
    ...(names.length
      ? dimensionSelections
      : metrics.length
        ? []
        : dataset.columns.map(relation.select)),
    ...metrics.map((m) => {
      const conditions = compileFilters(m.filters ?? [], column);
      if (m.where) conditions.push(compileExpression(m.where, column));
      const value = m.field ? column(m.field) : conditions.length ? "1" : "*";
      const argument = conditions.length
        ? `CASE WHEN ${conditions.join(" AND ")} THEN ${value} ELSE NULL END`
        : value;
      const aggregate = syntax.aggregate(m.op, argument);
      return `${aggregate} AS ${quote(m.as)}`;
    }),
  ];
  const where = compileFilters(filters, column);
  for (const input of [
    ...(query.timeRange ? [query.timeRange] : []),
    ...(query.timeRanges ?? []),
  ]) {
    const range = (() => {
      try {
        return resolveTimeRange(input);
      } catch {
        return fail(
          400,
          "INVALID_TIME_RANGE",
          "Date range cannot be resolved in this calendar",
        );
      }
    })();
    where.push(
      (
        syntax.timeRange ??
        fail(
          400,
          "UNSUPPORTED_QUERY",
          "This SQL dialect does not implement date ranges",
        )
      )(column(range.field), range, bind),
    );
  }
  if (query.where) where.push(compileExpression(query.where, column));
  const aggregateWhere = compileFilters(query.aggregateFilters ?? [], quote);
  if (query.aggregateWhere)
    aggregateWhere.push(compileExpression(query.aggregateWhere, quote));
  const order = (query.orderBy ?? []).map((o) => {
    if (!output.includes(o.field))
      fail(
        400,
        "INVALID_COLUMN",
        `Order field must be an output column: ${o.field}`,
      );
    return syntax.order(quote(o.field), o.direction, o.nulls);
  });
  const limit = query.limit ?? 1000;
  const select = `SELECT ${selected.join(", ")} FROM ${relation.from}${where.length ? " WHERE " + where.join(" AND ") : ""}${metrics.length && groups.length ? " GROUP BY " + (syntax.groupBy === "ordinal" ? groups.map((_, i) => i + 1) : groups).join(", ") : ""}`;
  const float = (alias: string) => syntax.float(quote(alias));
  // Derive ratios after aggregation, then filter/order/page the resulting outputs.
  // Scale is a bounded finite number validated by querySchema, never user SQL.
  const ratios = (query.ratios ?? []).map(
    (r) =>
      `(${float(r.numerator)} / NULLIF(${float(r.denominator)}, 0)) * ${String(r.scale ?? 1)} AS ${quote(r.as)}`,
  );
  let projected = ratios.length
    ? `SELECT *, ${ratios.join(", ")} FROM (${select}) AS ${quote("flashboard_aggregates")}`
    : select;
  for (const [index, calculation] of (query.calculations ?? []).entries()) {
    const operand = (value: typeof calculation.left) =>
      "metric" in value ? quote(value.metric) : String(value.value);
    const left = operand(calculation.left),
      right = operand(calculation.right);
    const expression =
      calculation.op === "divide"
        ? `(${syntax.float(left)} / NULLIF(${syntax.float(right)}, 0))`
        : `(${left} ${{ add: "+", subtract: "-", multiply: "*" }[calculation.op]} ${right})`;
    projected = `SELECT *, ${expression} * ${String(calculation.scale ?? 1)} AS ${quote(calculation.as)} FROM (${projected}) AS ${quote(`flashboard_calculation_${index}`)}`;
  }
  // Some dialects require sorting projected aliases in a separate query scope.
  const statement =
    relation.joined ||
    syntax.projection === "always" ||
    aggregateWhere.length ||
    (syntax.projection === "when-null-sorted" &&
      query.orderBy?.some((o) => o.nulls))
      ? `SELECT * FROM (${projected}) AS ${quote("flashboard_result")}${aggregateWhere.length ? " WHERE " + aggregateWhere.join(" AND ") : ""}`
      : projected;
  return {
    text: statement + syntax.page(order, limit + 1, query.offset ?? 0, bind),
    values,
    limit,
  };
}
