import {
  sqlDialects,
  type BuiltinSqlDialect,
  type SqlDialect,
} from "./dialects.js";
import {
  querySchema,
  resolveTimeRange,
  resolveQueryComparison,
  resolveQuerySeries,
  calendarMissingFields,
  comparisonFields,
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
  query = querySchema.parse(query);
  let syntax: SqlDialect | undefined =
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
  if (query.comparison?.timeAlignment || query.timeSeries)
    syntax = { ...syntax, sourceAlias: "flashboard_source" };
  const seriesSource =
    (query.comparison?.timeAlignment || query.timeSeries) && source;
  const relation = compileRelations(
    dataset,
    syntax,
    seriesSource
      ? `SELECT * FROM ${quote("flashboard_comparison_input")}`
      : source?.text,
  );
  let column = relation.column;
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
  const comparison = query.comparison
    ? (() => {
        try {
          return resolveQueryComparison(query.comparison);
        } catch {
          return fail(
            400,
            "INVALID_COMPARISON_RANGE",
            "Comparison windows cannot be resolved in this calendar",
          );
        }
      })()
    : undefined;
  const comparisonColumns = comparisonFields(query);
  const rangePredicate = (
    range: import("@flash_board/schema").ResolvedTimeRange,
  ) =>
    (
      syntax.timeRange ??
      fail(
        400,
        "UNSUPPORTED_QUERY",
        "This SQL dialect does not implement date ranges",
      )
    )(column(range.field), range, bind);
  const series = (() => {
    try {
      return resolveQuerySeries(query);
    } catch {
      return fail(
        400,
        "INVALID_COMPARISON_RANGE",
        "Comparison needs one matching calendar and at most 1000 buckets per period",
      );
    }
  })();
  const filled = !!query.timeSeries;
  const calendarRange =
    comparison?.current ??
    (query.timeRange ? resolveTimeRange(query.timeRange) : undefined);
  const rowAlias = "flashboard_calendar_rows",
    scopedName = "flashboard_calendar_source",
    domainName = "flashboard_calendar_domain";
  let scopedCte = "";
  if (filled) {
    const restrictions = compileFilters(filters, column);
    for (const input of [
      ...(query.timeRange ? [query.timeRange] : []),
      ...(query.timeRanges ?? []),
    ])
      restrictions.push(rangePredicate(resolveTimeRange(input)));
    if (comparison)
      restrictions.push(
        `(${rangePredicate(comparison.current)} OR ${rangePredicate(comparison.previous)})`,
      );
    if (query.where) restrictions.push(compileExpression(query.where, column));
    scopedCte = `${quote(scopedName)} AS (SELECT ${dataset.columns.map((name) => `${column(name)} AS ${quote(name)}`).join(", ")} FROM ${relation.from}${restrictions.length ? " WHERE " + restrictions.join(" AND ") : ""})`;
    column = (name) => {
      relation.column(name);
      return `${quote(rowAlias)}.${quote(name)}`;
    };
  }
  const dimensionColumn = (name: string) =>
    filled ? `${quote(domainName)}.${quote(name)}` : column(name);
  const bucketName = "flashboard_comparison_buckets";
  const bucketColumn = (name: string) => `${quote(bucketName)}.${quote(name)}`;
  let prefix = "",
    sourceFrom = relation.from;
  let periodPredicate: ((side: "current" | "previous") => string) | undefined;
  if (series) {
    const fields = [
      "current_key",
      "current_start",
      "current_end",
      "previous_key",
      "previous_start",
      "previous_end",
    ];
    const rows = (
      series.length ? series : [{ current: null, previous: null }]
    ).map(
      (pair) =>
        "(" +
        [pair.current, pair.previous]
          .flatMap((part) => [
            part?.key ?? null,
            part?.start ?? null,
            part?.end ?? null,
          ])
          .map((value) => `CAST(${bind(value)} AS TEXT)`)
          .join(", ") +
        ")",
    );
    const ctes = [
      ...(seriesSource
        ? [`${quote("flashboard_comparison_input")} AS (${seriesSource.text})`]
        : []),
      ...(filled ? [scopedCte] : []),
      `${quote(bucketName)} (${fields.map(quote).join(", ")}) AS (VALUES ${rows.join(", ")})`,
      ...(filled && dims.length
        ? [
            `${quote(domainName)} AS (SELECT DISTINCT ${dims.map(quote).join(", ")} FROM ${quote(scopedName)})`,
          ]
        : []),
    ];
    prefix = `WITH ${ctes.join(", ")} `;
    const bounds =
      syntax.timeRangeBounds ??
      fail(
        400,
        "UNSUPPORTED_QUERY",
        "This SQL dialect does not implement comparison bucket ranges",
      );
    periodPredicate = (side) =>
      bounds(
        column(calendarRange!.field),
        calendarRange!.type,
        bucketColumn(`${side}_start`),
        bucketColumn(`${side}_end`),
      );
  }
  if (series) {
    const interval = comparison
      ? `(${periodPredicate!("current")} OR ${periodPredicate!("previous")})`
      : periodPredicate!("current");
    const matches = dims.map(
      (name) =>
        `(${column(name)} = ${dimensionColumn(name)} OR (${column(name)} IS NULL AND ${dimensionColumn(name)} IS NULL))`,
    );
    sourceFrom = filled
      ? `${quote(bucketName)}${dims.length ? " CROSS JOIN " + quote(domainName) : ""} LEFT JOIN ${quote(scopedName)} AS ${quote(rowAlias)} ON ${[interval, ...matches].join(" AND ")}`
      : `${relation.from} CROSS JOIN ${quote(bucketName)}`;
  }
  const groups = [
    ...dims.map(dimensionColumn),
    ...(series
      ? [
          bucketColumn("current_key"),
          ...(comparison ? [bucketColumn("previous_key")] : []),
        ]
      : times.map((t) =>
          (t.timezone && t.timezone !== "UTC") || (t.weekStart ?? 1) !== 1
            ? (
                syntax.zonedTimeBucket ??
                fail(
                  400,
                  "UNSUPPORTED_QUERY",
                  "This SQL dialect does not implement the requested reporting calendar",
                )
              )(
                column(t.field),
                t.grain,
                t.timezone ?? "UTC",
                bind,
                t.weekStart,
              )
            : syntax.timeBucket(column(t.field), t.grain, bind),
        )),
  ];
  const names = [...dims, ...times.map((t) => t.as)];
  const output = queryOutputFields(query, dataset.columns);
  if (new Set(output).size !== output.length)
    fail(400, "INVALID_QUERY", "Output columns must be unique");
  const dimensionSelections = [
    ...dims.map((name) =>
      filled
        ? `${dimensionColumn(name)} AS ${quote(name)}`
        : relation.select(name),
    ),
    ...(series
      ? [
          `${bucketColumn("current_key")} AS ${quote(times[0].as)}`,
          ...(comparison
            ? [
                `${bucketColumn("previous_key")} AS ${quote(times[0].as + "__previous")}`,
              ]
            : []),
        ]
      : times.map((t, i) => `${groups[dims.length + i]} AS ${quote(t.as)}`)),
  ];
  const selected = [
    ...(names.length
      ? dimensionSelections
      : metrics.length
        ? []
        : dataset.columns.map(relation.select)),
    ...metrics.flatMap((m) => {
      const metric = (
        alias: string,
        range?: import("@flash_board/schema").ResolvedTimeRange,
      ) => {
        const conditions = compileFilters(m.filters ?? [], column);
        if (m.where) conditions.push(compileExpression(m.where, column));
        if (range)
          conditions.push(
            periodPredicate
              ? periodPredicate(
                  range === comparison!.current ? "current" : "previous",
                )
              : rangePredicate(range),
          );
        if (filled && !range) conditions.push(periodPredicate!("current"));
        const value = m.field ? column(m.field) : conditions.length ? "1" : "*";
        const argument = conditions.length
          ? `CASE WHEN ${conditions.join(" AND ")} THEN ${value} ELSE NULL END`
          : value;
        return `${syntax.aggregate(m.op, argument)} AS ${quote(alias)}`;
      };
      return comparison
        ? [
            metric(m.as, comparison.current),
            metric(comparisonColumns[m.as].previous, comparison.previous),
          ]
        : [metric(m.as)];
    }),
  ];
  selected.push(
    ...calendarMissingFields(query).map(
      (name, index) =>
        `(${syntax.aggregate("count", `CASE WHEN ${periodPredicate!(index === 0 ? "current" : "previous")} THEN ${column(calendarRange!.field)} ELSE NULL END`)} = 0) AS ${quote(name)}`,
    ),
  );
  let where: string[] = [];
  if (filled)
    where.push(
      `(${bucketColumn("current_key")} IS NOT NULL${comparison ? " OR " + bucketColumn("previous_key") + " IS NOT NULL" : ""})`,
    );
  else {
    where = compileFilters(filters, column);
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
    if (comparison)
      where.push(
        `(${periodPredicate ? periodPredicate("current") : rangePredicate(comparison.current)} OR ${periodPredicate ? periodPredicate("previous") : rangePredicate(comparison.previous)})`,
      );
    if (query.where) where.push(compileExpression(query.where, column));
  }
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
  const select = `SELECT ${selected.join(", ")} FROM ${sourceFrom}${where.length ? " WHERE " + where.join(" AND ") : ""}${metrics.length && groups.length ? " GROUP BY " + (syntax.groupBy === "ordinal" ? groups.map((_, i) => i + 1) : groups).join(", ") : ""}`;
  const float = (alias: string) => syntax.float(quote(alias));
  // Derive ratios after aggregation, then filter/order/page the resulting outputs.
  // Scale is a bounded finite number validated by querySchema, never user SQL.
  const ratios = (query.ratios ?? []).flatMap((r) => {
    const emit = (previous: boolean) => {
      const alias = (name: string) =>
        previous ? comparisonColumns[name].previous : name;
      return `(${float(alias(r.numerator))} / NULLIF(${float(alias(r.denominator))}, 0)) * ${String(r.scale ?? 1)} AS ${quote(alias(r.as))}`;
    };
    return comparison ? [emit(false), emit(true)] : [emit(false)];
  });
  let projected = ratios.length
    ? `SELECT *, ${ratios.join(", ")} FROM (${select}) AS ${quote("flashboard_aggregates")}`
    : select;
  for (const [index, calculation] of (query.calculations ?? []).entries()) {
    const emit = (previous: boolean) => {
      const alias = (name: string) =>
        previous ? comparisonColumns[name].previous : name;
      const operand = (value: typeof calculation.left) =>
        "metric" in value ? quote(alias(value.metric)) : String(value.value);
      const left = operand(calculation.left),
        right = operand(calculation.right);
      const expression =
        calculation.op === "divide"
          ? `(${syntax.float(left)} / NULLIF(${syntax.float(right)}, 0))`
          : `(${left} ${{ add: "+", subtract: "-", multiply: "*" }[calculation.op]} ${right})`;
      return `${expression} * ${String(calculation.scale ?? 1)} AS ${quote(alias(calculation.as))}`;
    };
    projected = `SELECT *, ${[emit(false), ...(comparison ? [emit(true)] : [])].join(", ")} FROM (${projected}) AS ${quote(`flashboard_calculation_${index}`)}`;
  }
  if (query.windowMetrics?.length) {
    const windowColumns = query.windowMetrics.flatMap((metric) => {
      const emit = (previous: boolean) => {
        const date = quote(times[0].as + (previous ? "__previous" : ""));
        const field = quote(
          previous ? comparisonColumns[metric.field].previous : metric.field,
        );
        const frame =
          metric.op === "running_sum"
            ? "UNBOUNDED PRECEDING"
            : `${metric.periods - 1} PRECEDING`;
        const over = `OVER (${dims.length ? "PARTITION BY " + dims.map(quote).join(", ") + " " : ""}ORDER BY CASE WHEN ${date} IS NULL THEN 1 ELSE 0 END, ${date} ASC ROWS BETWEEN ${frame} AND CURRENT ROW)`;
        const aggregate = `${syntax.aggregate(metric.op === "running_sum" ? "sum" : "avg", field)} ${over}`;
        const minimum =
          metric.op === "moving_average"
            ? ` AND COUNT(${field}) ${over} >= ${metric.minPeriods ?? 1}`
            : "";
        const name = previous
          ? comparisonColumns[metric.as].previous
          : metric.as;
        return `CASE WHEN ${date} IS NOT NULL${minimum} THEN ${aggregate} ELSE NULL END AS ${quote(name)}`;
      };
      return [emit(false), ...(comparison ? [emit(true)] : [])];
    });
    projected = `SELECT *, ${windowColumns.join(", ")} FROM (${projected}) AS ${quote("flashboard_window_input")}`;
  }
  if (comparison) {
    const changes = Object.entries(comparisonColumns).flatMap(
      ([name, fields]) => {
        const difference = `(${quote(name)} - ${quote(fields.previous)})`;
        return [
          `${difference} AS ${quote(fields.change)}`,
          `(${syntax.float(difference)} / NULLIF(ABS(${float(fields.previous)}), 0)) AS ${quote(fields.changeRate)}`,
        ];
      },
    );
    projected = `SELECT *, ${changes.join(", ")} FROM (${projected}) AS ${quote("flashboard_comparison")}`;
  }
  // Some dialects require sorting projected aliases in a separate query scope.
  const statement =
    comparison ||
    filled ||
    relation.joined ||
    syntax.projection === "always" ||
    aggregateWhere.length ||
    (syntax.projection === "when-null-sorted" &&
      query.orderBy?.some((o) => o.nulls))
      ? `SELECT ${comparison || filled ? output.map(quote).join(", ") : "*"} FROM (${projected}) AS ${quote("flashboard_result")}${aggregateWhere.length ? " WHERE " + aggregateWhere.join(" AND ") : ""}`
      : projected;
  return {
    text:
      prefix +
      statement +
      syntax.page(order, limit + 1, query.offset ?? 0, bind),
    values,
    limit,
  };
}
