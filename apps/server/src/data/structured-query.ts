import {
  sqlDialects,
  type BuiltinSqlDialect,
  type SqlDialect,
} from "./dialects.js";
import {
  querySchema,
  filterSchema,
  queryOutputFields,
  type Query,
  type Dataset,
  type Filter,
  type FilterExpression,
} from "@flashboard/schema";
import { fail } from "../errors.js";
/** Compile only structured, validated queries; every identifier is checked and quoted. */
export function compileQuery(
  query: Query,
  dataset: Dataset,
  extraFilters: Filter[] = [],
  dialect: BuiltinSqlDialect | SqlDialect = "postgres",
) {
  const syntax: SqlDialect | undefined =
    typeof dialect === "string"
      ? Object.hasOwn(sqlDialects, dialect)
        ? sqlDialects[dialect]
        : undefined
      : dialect;
  if (!syntax) throw new Error("Unknown SQL dialect");
  const quote = syntax.quoteIdentifier;
  const allowed = new Set(dataset.columns);
  const column = (name: string) => {
    if (!allowed.has(name))
      fail(400, "INVALID_COLUMN", `Column is not registered: ${name}`);
    return syntax.sourceAlias
      ? `${quote(syntax.sourceAlias)}.${quote(name)}`
      : quote(name);
  };
  query = querySchema.parse(query);
  const dims = query.dimensions ?? [],
    times = query.timeDimensions ?? [],
    metrics = query.metrics ?? [],
    filters = [
      ...(query.filters ?? []),
      ...extraFilters.map((f) => filterSchema.parse(f)),
    ];
  const values: unknown[] = [];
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
    ...times.map((t) => syntax.timeBucket(column(t.field), t.grain, bind)),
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
  const select = `SELECT ${selected.join(", ")} FROM ${quote(dataset.schema)}.${quote(dataset.table)}${syntax.sourceAlias ? " AS " + quote(syntax.sourceAlias) : ""}${where.length ? " WHERE " + where.join(" AND ") : ""}${metrics.length && groups.length ? " GROUP BY " + (syntax.groupBy === "ordinal" ? groups.map((_, i) => i + 1) : groups).join(", ") : ""}`;
  const float = (alias: string) => syntax.float(quote(alias));
  // Derive ratios after aggregation, then filter/order/page the resulting outputs.
  // Scale is a bounded finite number validated by querySchema, never user SQL.
  const ratios = (query.ratios ?? []).map(
    (r) =>
      `(${float(r.numerator)} / NULLIF(${float(r.denominator)}, 0)) * ${String(r.scale ?? 1)} AS ${quote(r.as)}`,
  );
  const projected = ratios.length
    ? `SELECT *, ${ratios.join(", ")} FROM (${select}) AS ${quote("flashboard_aggregates")}`
    : select;
  // Some dialects require sorting projected aliases in a separate query scope.
  const statement =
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
