export * from "./runtime.js";
export {
  validationIssues,
  validationIssueSchema,
  validationIssuesSchema,
  type ValidationIssue,
} from "./validation.js";
import { z } from "zod";
export * from "./service-credentials.js";
export * from "./audit.js";
export * from "./dimension-filters.js";
export * from "./drill.js";
export * from "./explanation.js";
export * from "./sql.js";
import {
  sqlValidateInputSchema,
  sqlPreviewInputSchema,
  sqlDefinitionSchema,
  sqlValuesSchema,
} from "./sql.js";
import { serviceCredentialInputSchema } from "./service-credentials.js";
const identifier = z.string().min(1).max(128);
const scalar = z.union([
  z.string().max(4096),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);
export const filterSchema = z
  .object({
    field: identifier,
    op: z.enum([
      "eq",
      "neq",
      "gt",
      "gte",
      "lt",
      "lte",
      "in",
      "not_in",
      "contains",
    ]),
    value: z.union([scalar, z.array(scalar).max(100)]),
  })
  .strict()
  .superRefine((f, ctx) => {
    if (
      f.op === "contains" &&
      (typeof f.value !== "string" || f.value.includes("\0"))
    )
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: "contains requires a string without NUL characters",
      });
    if (["in", "not_in"].includes(f.op) !== Array.isArray(f.value))
      ctx.addIssue({
        code: "custom",
        message:
          "in and not_in require an array; other operators require a scalar",
        path: ["value"],
      });
  });
export type FilterExpression =
  | z.infer<typeof filterSchema>
  | { all: FilterExpression[] }
  | { any: FilterExpression[] };
function expressionSchema(depth: number): z.ZodType<FilterExpression> {
  if (!depth) return filterSchema;
  const child = expressionSchema(depth - 1);
  return z.union([
    filterSchema,
    z.object({ all: z.array(child).min(1).max(10) }).strict(),
    z.object({ any: z.array(child).min(1).max(10) }).strict(),
  ]);
}
/** Finite schema, so over-depth untrusted JSON cannot recurse indefinitely. */
export const filterExpressionSchema = expressionSchema(4);
export function expressionFilters(
  expression?: FilterExpression,
): z.infer<typeof filterSchema>[] {
  if (!expression) return [];
  if ("field" in expression) return [expression];
  return ("all" in expression ? expression.all : expression.any).flatMap(
    expressionFilters,
  );
}
export const metricSchema = z
  .object({
    field: identifier.optional(),
    op: z.enum(["count", "count_distinct", "sum", "avg", "min", "max"]),
    as: identifier,
    filters: z.array(filterSchema).max(10).optional(),
    where: filterExpressionSchema.optional(),
  })
  .strict()
  .refine((m) => m.op === "count" || !!m.field, {
    message: "Aggregation requires a field",
    path: ["field"],
  });
export const ratioMetricSchema = z
  .object({
    numerator: identifier,
    denominator: identifier,
    as: identifier,
    scale: z.number().finite().min(0).max(1000000).optional(),
  })
  .strict();
export const calculationOperandSchema = z.union([
  z.object({ metric: identifier }).strict(),
  z.object({ value: z.number().finite().min(-1e12).max(1e12) }).strict(),
]);
export const calculationSchema = z
  .object({
    as: identifier,
    op: z.enum(["add", "subtract", "multiply", "divide"]),
    left: calculationOperandSchema,
    right: calculationOperandSchema,
    scale: ratioMetricSchema.shape.scale,
  })
  .strict();
export function calculationReferences(calculation: {
  left: z.infer<typeof calculationOperandSchema>;
  right: z.infer<typeof calculationOperandSchema>;
}): string[] {
  return [calculation.left, calculation.right].flatMap((operand) =>
    "metric" in operand ? [operand.metric] : [],
  );
}
export const reportingTimezoneSchema = z
  .string()
  .min(1)
  .max(100)
  .refine((value) => {
    if (value !== "UTC" && !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)+$/.test(value))
      return false;
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "Use a supported IANA timezone or UTC");
export const timeDimensionSchema = z
  .object({
    field: identifier,
    grain: z.enum(["hour", "day", "week", "month", "quarter", "year"]),
    as: identifier,
    timezone: reportingTimezoneSchema.optional(),
    weekStart: z.number().int().min(1).max(7).optional(),
  })
  .strict()
  .refine(
    (t) => t.weekStart === undefined || t.grain === "week",
    "weekStart only applies to weekly grouping",
  );
export const timeRangeSchema = z
  .object({
    field: identifier,
    type: z.enum(["date", "timestamp"]),
    timezone: reportingTimezoneSchema.optional(),
    weekStart: z.number().int().min(1).max(7).optional(),
    range: z.discriminatedUnion("kind", [
      z
        .object({
          kind: z.literal("absolute"),
          start: z.iso.date(),
          end: z.iso.date(),
        })
        .strict()
        .refine(
          (r) => r.start < r.end && r.start >= "0100-01-01",
          "Use an increasing date interval starting in year 0100 or later",
        ),
      z
        .object({
          kind: z.literal("relative"),
          unit: z.enum(["day", "week", "month", "quarter", "year"]),
          count: z.number().int().min(1).max(1000),
        })
        .strict(),
      z
        .object({
          kind: z.literal("current"),
          unit: z.enum(["day", "week", "month", "quarter", "year"]),
        })
        .strict(),
      z
        .object({
          kind: z.literal("rolling"),
          unit: z.literal("hour"),
          count: z.number().int().min(1).max(8784),
        })
        .strict(),
      z
        .object({
          kind: z.literal("instant"),
          start: z.iso.datetime().regex(/T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/),
          end: z.iso.datetime().regex(/T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/),
        })
        .strict()
        .refine(
          (r) =>
            r.start >= "0100-01-01" && Date.parse(r.start) <= Date.parse(r.end),
          "Use ordered UTC instants with millisecond precision, starting in year 0100 or later",
        ),
    ]),
  })
  .strict();
export const dateRangeSpecSchema = timeRangeSchema.shape.range;
export type DateRangeSpec = z.infer<typeof dateRangeSpecSchema>;
export const comparisonModeSchema = z.enum([
  "previous_period",
  "previous_year",
]);
export type ComparisonMode = z.infer<typeof comparisonModeSchema>;
export const comparisonBaselineSchema = z.union([
  comparisonModeSchema,
  dateRangeSpecSchema,
]);
export type ComparisonBaseline = z.infer<typeof comparisonBaselineSchema>;
export const comparisonSelectionSchema = z
  .object({
    kind: z.literal("comparison"),
    range: dateRangeSpecSchema,
    baseline: comparisonBaselineSchema,
  })
  .strict();
export const dateFilterValueSchema = z
  .union([dateRangeSpecSchema, comparisonSelectionSchema])
  .nullable();
export type DateFilterValue = z.infer<typeof dateFilterValueSchema>;
export const dateFilterValuesSchema = z
  .record(identifier, dateFilterValueSchema)
  .refine(
    (v) => Object.keys(v).length <= 5,
    "At most five date filter selections",
  );
export type DateFilterValues = z.infer<typeof dateFilterValuesSchema>;
export {
  applyDateFilters,
  defaultDateFilterValue,
  DateFilterError,
} from "./date-filters.js";
export type TimeRange = z.infer<typeof timeRangeSchema>;
export const queryComparisonSchema = z
  .object({
    range: timeRangeSchema,
    baseline: comparisonBaselineSchema,
    timeAlignment: z.literal("position").optional(),
  })
  .strict();
export type QueryComparison = z.infer<typeof queryComparisonSchema>;
export {
  resolveQueryComparison,
  type ResolvedQueryComparison,
} from "./comparison-windows.js";
export {
  resolveComparisonWindows,
  type ComparisonWindows,
} from "./comparison-windows.js";
export {
  resolveTimeRange,
  freezeTimeRange,
  type ResolvedTimeRange,
} from "./time-range.js";
export const semanticLookupSelectionsSchema = z
  .array(
    z
      .object({ relationshipId: identifier, field: identifier, as: identifier })
      .strict(),
  )
  .min(1)
  .max(30);
export type SemanticLookupSelection = z.infer<
  typeof semanticLookupSelectionsSchema
>[number];
export const semanticReferenceSchema = z
  .object({
    viewId: identifier,
    metrics: z.array(identifier).min(1).max(20),
    relatedDimensions: semanticLookupSelectionsSchema.optional(),
  })
  .strict();
export const metricFormatSchema = z
  .object({
    style: z.enum(["number", "currency", "percent"]).default("number"),
    precision: z.number().int().min(0).max(12).optional(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
  })
  .strict()
  .refine(
    (f) => f.style !== "currency" || !!f.currency,
    "Currency format requires a currency code",
  );
export type MetricFormat = z.infer<typeof metricFormatSchema>;
const semanticMetricCommon = {
  id: identifier,
  label: z.string().min(1).max(200),
  description: z.string().max(4000).optional(),
  format: metricFormatSchema.optional(),
};
export const semanticMetricSchema = z.union([
  calculationSchema
    .omit({ as: true })
    .extend({ ...semanticMetricCommon, kind: z.literal("calculation") }),
  z
    .object({
      ...semanticMetricCommon,
      kind: z.literal("aggregate"),
      op: metricSchema.shape.op,
      field: identifier.optional(),
      filters: metricSchema.shape.filters,
      where: metricSchema.shape.where,
      additiveOver: z.array(identifier).max(30).optional(),
    })
    .strict()
    .refine(
      (m) => m.op === "count" || !!m.field,
      "Aggregation requires a field",
    ),
  z
    .object({
      ...semanticMetricCommon,
      kind: z.literal("ratio"),
      numerator: identifier,
      denominator: identifier,
      scale: ratioMetricSchema.shape.scale,
    })
    .strict(),
]);
export const semanticViewInputSchema = z
  .object({
    name: z.string().min(1).max(200),
    description: z.string().max(4000).optional(),
    datasetId: identifier,
    grain: z
      .object({
        kind: z.enum(["rows", "aggregate"]),
        keys: z.array(identifier).min(1).max(30),
        enforce: z.boolean().optional(),
      })
      .strict(),
    dimensions: z
      .array(
        z
          .object({
            field: identifier,
            type: z.enum(["string", "number", "boolean", "date", "timestamp"]),
            label: z.string().min(1).max(200),
            description: z.string().max(4000).optional(),
            filterable: z.boolean().default(true),
          })
          .strict(),
      )
      .max(30),
    metrics: z.array(semanticMetricSchema).min(1).max(100),
    relationships: z
      .array(
        z
          .object({
            id: identifier,
            targetViewId: identifier,
            description: z.string().max(4000).optional(),
            cardinality: z.enum([
              "one_to_one",
              "many_to_one",
              "one_to_many",
              "many_to_many",
            ]),
            on: z
              .array(
                z.object({ source: identifier, target: identifier }).strict(),
              )
              .min(1)
              .max(30),
          })
          .strict(),
      )
      .max(30)
      .optional(),
    where: filterExpressionSchema.optional(),
    time: z
      .object({
        field: identifier,
        timezone: reportingTimezoneSchema,
        weekStart: z.number().int().min(1).max(7).optional(),
        grains: z.array(timeDimensionSchema.shape.grain).min(1).max(6),
      })
      .strict()
      .optional(),
  })
  .strict();
export const semanticViewRecordSchema = semanticViewInputSchema.extend({
  id: identifier,
});
export type SemanticViewInput = z.input<typeof semanticViewInputSchema>;
export type SemanticView = z.infer<typeof semanticViewRecordSchema>;
export type SemanticMetric = z.infer<typeof semanticMetricSchema>;
export const metricSearchSchema = z
  .object({
    search: z.string().max(200).default(""),
    viewId: identifier.optional(),
    limit: z.number().int().min(1).max(100).default(50),
    offset: z.number().int().min(0).max(1000000).default(0),
  })
  .strict();
export type MetricSearch = z.input<typeof metricSearchSchema>;
export type MetricSummary = Pick<
  SemanticMetric,
  "id" | "label" | "description" | "kind" | "format"
> & {
  viewId: string;
  viewName: string;
  datasetId: string;
  viewVersion: number;
};
export type MetricSearchResult = {
  items: MetricSummary[];
  nextOffset: number | null;
};
export type MetricDetail = MetricSummary & {
  definition: SemanticMetric;
  datasetVersion: number;
  grain: SemanticView["grain"];
  dimensions: SemanticView["dimensions"];
  time?: SemanticView["time"];
  fixedWhere?: SemanticView["where"];
  dependencies: { direct: string[]; transitive: string[] };
  dependents: string[];
  sourceFields: string[];
  lineage: "declared-dataset-fields";
  usages: {
    dashboardId: string;
    chartId: string;
    selectedMetricIds: string[];
    direct: boolean;
  }[];
};
export {
  resolveSemanticQuery,
  validateSemanticView,
  validateSemanticRelationships,
  SemanticError,
} from "./semantic.js";

export const windowMetricSchema = z.discriminatedUnion("op", [
  z
    .object({ op: z.literal("running_sum"), field: identifier, as: identifier })
    .strict(),
  z
    .object({
      op: z.literal("moving_average"),
      field: identifier,
      as: identifier,
      periods: z.number().int().min(1).max(1000),
      minPeriods: z.number().int().min(1).max(1000).optional(),
    })
    .strict(),
]);

export const querySchema = z
  .object({
    datasetId: identifier,
    semantic: semanticReferenceSchema.optional(),
    parameters: sqlValuesSchema.optional(),
    dimensions: z.array(identifier).max(30).optional(),
    timeDimensions: z.array(timeDimensionSchema).max(5).optional(),
    timeRange: timeRangeSchema.optional(),
    comparison: queryComparisonSchema.optional(),
    timeSeries: z
      .object({ fill: z.literal("calendar") })
      .strict()
      .optional(),
    timeRanges: z.array(timeRangeSchema).max(10).optional(),
    metrics: z.array(metricSchema).max(20).optional(),
    ratios: z.array(ratioMetricSchema).max(20).optional(),
    calculations: z.array(calculationSchema).max(40).optional(),
    windowMetrics: z.array(windowMetricSchema).min(1).max(10).optional(),
    filters: z.array(filterSchema).max(30).optional(),
    where: filterExpressionSchema.optional(),
    aggregateWhere: filterExpressionSchema.optional(),
    aggregateFilters: z.array(filterSchema).max(30).optional(),
    orderBy: z
      .array(
        z
          .object({
            field: identifier,
            direction: z.enum(["asc", "desc"]),
            nulls: z.enum(["first", "last"]).optional(),
          })
          .strict(),
      )
      .max(10)
      .optional(),
    limit: z.number().int().min(1).max(1000).optional(),
    offset: z.number().int().min(0).max(100000).optional(),
  })
  .strict()
  .superRefine((query, context) => {
    for (const range of [
      ...(query.timeRange ? [query.timeRange] : []),
      ...(query.timeRanges ?? []),
      ...(query.comparison
        ? [
            query.comparison.range,
            ...(typeof query.comparison.baseline === "object"
              ? [
                  {
                    ...query.comparison.range,
                    range: query.comparison.baseline,
                  },
                ]
              : []),
          ]
        : []),
    ])
      if (
        range.type === "date" &&
        ["rolling", "instant"].includes(range.range.kind)
      )
        context.addIssue({
          code: "custom",
          path: ["timeRange"],
          message: "Rolling and instant ranges require a timestamp field",
        });
    if ((query.timeRanges?.length ?? 0) + (query.timeRange ? 1 : 0) > 10)
      context.addIssue({
        code: "custom",
        path: ["timeRanges"],
        message: "At most ten date ranges per query",
      });
    if (
      query.semantic &&
      (query.metrics !== undefined ||
        query.ratios !== undefined ||
        query.calculations !== undefined)
    )
      context.addIssue({
        code: "custom",
        path: ["semantic"],
        message:
          "Semantic queries reference metric IDs; inline metric definitions are not allowed",
      });
    if (
      query.semantic &&
      new Set(query.semantic.metrics).size !== query.semantic.metrics.length
    )
      context.addIssue({
        code: "custom",
        path: ["semantic", "metrics"],
        message: "Metric references must be unique",
      });
    const expressionLeaves = [
      ...expressionFilters(query.where),
      ...expressionFilters(query.aggregateWhere),
      ...(query.metrics ?? []).flatMap((m) => expressionFilters(m.where)),
    ];
    if (expressionLeaves.length > 100)
      context.addIssue({
        code: "custom",
        path: ["where"],
        message:
          "A query supports at most 100 expression predicates across all scopes",
      });
    if ((query.offset ?? 0) > 0 && !query.orderBy?.length)
      context.addIssue({
        code: "custom",
        path: ["orderBy"],
        message: "Pagination requires explicit ordering",
      });
    const aliases = new Set(
      query.semantic?.metrics ??
        (query.metrics ?? []).map((metric) => metric.as),
    );
    for (const [index, ratio] of (query.ratios ?? []).entries()) {
      for (const field of ["numerator", "denominator"] as const) {
        if (!aliases.has(ratio[field]))
          context.addIssue({
            code: "custom",
            path: ["ratios", index, field],
            message: "Ratio operands must reference base metric aliases",
          });
      }
    }
    for (const ratio of query.ratios ?? []) aliases.add(ratio.as);
    if (query.calculations?.length && !query.metrics?.length)
      context.addIssue({
        code: "custom",
        path: ["calculations"],
        message: "Calculations require base aggregate metrics",
      });
    for (const [index, calculation] of (query.calculations ?? []).entries()) {
      if (calculationReferences(calculation).some((id) => !aliases.has(id)))
        context.addIssue({
          code: "custom",
          path: ["calculations", index],
          message:
            "Calculation operands must reference base metrics, ratios or earlier calculations",
        });
      if (aliases.has(calculation.as))
        context.addIssue({
          code: "custom",
          path: ["calculations", index, "as"],
          message: "Calculation aliases must be unique",
        });
      aliases.add(calculation.as);
    }
    if (query.windowMetrics?.length) {
      if (!query.timeSeries)
        context.addIssue({
          code: "custom",
          path: ["windowMetrics"],
          message:
            "Window metrics require calendar fill and a bounded reporting window",
        });
      const inputs = new Set(aliases);
      for (const [index, metric] of query.windowMetrics.entries()) {
        if (!inputs.has(metric.field) || aliases.has(metric.as))
          context.addIssue({
            code: "custom",
            path: ["windowMetrics", index],
            message:
              "Window metrics require an existing metric input and a unique output alias; nested windows are not supported",
          });
        if (
          metric.op === "running_sum" &&
          !query.semantic &&
          !query.metrics?.some(
            (m) => m.as === metric.field && ["sum", "count"].includes(m.op),
          )
        )
          context.addIssue({
            code: "custom",
            path: ["windowMetrics", index, "field"],
            message:
              "Running sums require additive SUM or COUNT metrics; averages, ratios and distinct counts cannot be summed",
          });
        if (
          metric.op === "moving_average" &&
          (metric.minPeriods ?? 1) > metric.periods
        )
          context.addIssue({
            code: "custom",
            path: ["windowMetrics", index, "minPeriods"],
            message: "Minimum observations cannot exceed the moving window",
          });
        aliases.add(metric.as);
      }
    }
    if (query.timeSeries) {
      const time = query.timeDimensions?.[0],
        range = query.comparison?.range ?? query.timeRange;
      if (
        (!query.metrics?.length && !query.semantic) ||
        !time ||
        query.timeDimensions!.length !== 1 ||
        !range ||
        time.field !== range.field ||
        (range.type === "date" && time.grain === "hour") ||
        (time.timezone !== undefined &&
          range.timezone !== undefined &&
          time.timezone !== range.timezone) ||
        (time.weekStart !== undefined &&
          range.weekStart !== undefined &&
          time.weekStart !== range.weekStart)
      )
        context.addIssue({
          code: "custom",
          path: ["timeSeries"],
          message:
            "Calendar fill requires aggregates, one matching time dimension and an explicit time range or comparison",
        });
      const output = queryOutputFields(query, []);
      if (
        new Set(output).size !== output.length ||
        output.some((name) => name.length > 128)
      )
        context.addIssue({
          code: "custom",
          path: ["timeSeries"],
          message:
            "Calendar output fields must be unique and at most 128 characters",
        });
    }
    if (query.comparison) {
      if (!query.metrics?.length && !query.semantic)
        context.addIssue({
          code: "custom",
          path: ["comparison"],
          message: "Comparison requires aggregate metrics",
        });
      const time = query.timeDimensions?.[0];
      const range = query.comparison.range;
      if (
        time
          ? query.timeDimensions!.length !== 1 ||
            query.comparison.timeAlignment !== "position" ||
            time.field !== range.field ||
            (range.type === "date" && time.grain === "hour") ||
            (time.timezone !== undefined &&
              range.timezone !== undefined &&
              time.timezone !== range.timezone) ||
            (time.weekStart !== undefined &&
              range.weekStart !== undefined &&
              time.weekStart !== range.weekStart)
          : query.comparison.timeAlignment !== undefined
      )
        context.addIssue({
          code: "custom",
          path: ["comparison", "timeAlignment"],
          message:
            "Position alignment requires one time dimension matching the comparison field and calendar",
        });
      const output = queryOutputFields(query, []);
      if (
        new Set(output).size !== output.length ||
        output.some((field) => field.length > 128)
      )
        context.addIssue({
          code: "custom",
          path: ["comparison"],
          message:
            "Comparison output aliases must be unique and at most 128 characters",
        });
      for (const names of Object.values(comparisonFields(query)))
        for (const name of Object.values(names)) aliases.add(name);
    }
    for (const field of calendarMissingFields(query)) aliases.add(field);
    const checkAggregateExpression = (
      expression: FilterExpression,
      path: (string | number)[],
    ) => {
      if (!("field" in expression)) {
        const key = "all" in expression ? "all" : "any";
        const children = "all" in expression ? expression.all : expression.any;
        children.forEach((child, index) =>
          checkAggregateExpression(child, [...path, key, index]),
        );
        return;
      }
      const filter = expression;
      if (!aliases.has(filter.field))
        context.addIssue({
          code: "custom",
          path: [...path, "field"],
          message:
            "Aggregate expressions must reference metric or ratio output aliases",
        });
    };
    if (query.aggregateWhere)
      checkAggregateExpression(query.aggregateWhere, ["aggregateWhere"]);
    for (const [index, filter] of (query.aggregateFilters ?? []).entries()) {
      if (!aliases.has(filter.field))
        context.addIssue({
          code: "custom",
          path: ["aggregateFilters", index, "field"],
          message: "Aggregate filters must reference a metric output alias",
        });
    }
  });
export const queryExecutionInputSchema = querySchema.safeExtend({
  identity: sqlValuesSchema.optional(),
});
export type QueryExecutionInput = z.infer<typeof queryExecutionInputSchema>;
export const chartDrillInputSchema = z
  .object({
    values: z.array(scalar).max(11),
    details: z.boolean().optional(),
    period: z.enum(["current", "previous"]).optional(),
    previousBuckets: z.array(z.number().int().min(0).max(5)).max(6).optional(),
  })
  .strict();
export type ChartDrill = z.infer<typeof chartDrillInputSchema>;
export type ViewerState = {
  version: 1;
  filters: Record<string, string | number | null>;
  dates: DateFilterValues;
  drills: Record<string, ChartDrill | null>;
};
export const viewerBookmarkSchema = z
  .object({
    version: z.literal(1),
    dashboardId: identifier,
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    state: z
      .object({
        version: z.literal(1),
        filters: z.record(
          identifier,
          z.union([z.string().max(4096), z.number().finite(), z.null()]),
        ),
        dates: dateFilterValuesSchema,
        drills: z.record(identifier, chartDrillInputSchema.nullable()),
      })
      .strict(),
  })
  .strict();
export type ViewerBookmark = z.infer<typeof viewerBookmarkSchema>;
export const chartDrilldownSchema = z
  .object({
    dimensions: z.array(identifier).max(5),
    time: z
      .object({
        type: z.enum(["date", "timestamp"]),
        grains: z.array(timeDimensionSchema.shape.grain).max(5),
      })
      .strict()
      .optional(),
    details: z
      .object({
        columns: z.array(identifier).min(1).max(30),
        orderBy: z
          .array(
            z
              .object({ field: identifier, direction: z.enum(["asc", "desc"]) })
              .strict(),
          )
          .min(1)
          .max(10),
        limit: z.number().int().min(1).max(1000).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type SourceDetails = NonNullable<
  z.infer<typeof chartDrilldownSchema>["details"]
>;
export const chartQueryInputSchema = z
  .object({
    dateFilters: dateFilterValuesSchema.optional(),
    drill: chartDrillInputSchema.optional(),
    explain: z.boolean().optional(),
    filters: z.array(filterSchema).max(30).optional(),
    page: z.number().int().min(0).max(100000).optional(),
    parameters: sqlValuesSchema.optional(),
  })
  .strict();
export const chartSeriesSchema = z
  .object({
    field: identifier,
    label: z.string().trim().min(1).max(100).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit hex color")
      .optional(),
  })
  .strict();
export const chartLayoutSchema = z
  .object({
    span: z.number().int().min(3).max(12).optional(),
    newRow: z.boolean().optional(),
  })
  .strict();
export const chartActionSchema = z
  .object({ name: z.literal("openOrder"), field: identifier })
  .strict();
export type ViewerAction = { name: "openOrder"; payload: { orderId: string } };
export const chartSchema = z
  .object({
    id: identifier,
    title: z.string().min(1).max(200),
    type: z.enum(["bar", "line", "table", "metric"]),
    query: querySchema,
    x: identifier.optional(),
    y: identifier.optional(),
    series: z.array(chartSeriesSchema).min(1).max(8).optional(),
    layout: chartLayoutSchema.optional(),
    drilldown: chartDrilldownSchema.optional(),
    action: chartActionSchema.optional(),
    showExplanation: z.boolean().optional(),
  })
  .strict()
  .superRefine((chart, context) => {
    if (chart.action) {
      const columns =
        chart.type === "table" &&
        !chart.query.metrics?.length &&
        !chart.query.semantic
          ? chart.query.dimensions
          : chart.drilldown?.details?.columns;
      if (!columns?.includes(chart.action.field))
        context.addIssue({
          code: "custom",
          path: ["action", "field"],
          message:
            "Select a visible identifier column from a source table or drill detail.",
        });
    }
    if (chart.drilldown) {
      const query = chart.query,
        drill = chart.drilldown;
      const rootTime = query.timeDimensions?.[0];
      const fields = [...(query.dimensions ?? []), ...drill.dimensions];
      const grains = rootTime
        ? [rootTime.grain, ...(drill.time?.grains ?? [])]
        : [];
      const rank = ["year", "quarter", "month", "week", "day", "hour"];
      const validTime =
        !!drill.time &&
        query.timeDimensions?.length === 1 &&
        !query.dimensions?.length &&
        grains.every(
          (g, i) => i === 0 || rank.indexOf(g) > rank.indexOf(grains[i - 1]),
        ) &&
        !(drill.time.type === "date" && grains.includes("hour")) &&
        !drill.dimensions.includes(rootTime!.as);
      if (
        chart.type === "metric" ||
        (drill.time
          ? !validTime
          : query.dimensions?.length !== 1 || !!query.timeDimensions?.length) ||
        !(query.metrics?.length || query.semantic) ||
        (query.comparison &&
          drill.time &&
          drill.time.type !== query.comparison.range.type) ||
        query.timeSeries ||
        query.windowMetrics?.length ||
        query.aggregateFilters?.length ||
        query.aggregateWhere ||
        (chart.x &&
          chart.x !== (drill.time ? rootTime?.as : query.dimensions?.[0])) ||
        new Set(fields).size !== fields.length ||
        (!drill.dimensions.length &&
          !drill.time?.grains.length &&
          !drill.details)
      )
        context.addIssue({
          code: "custom",
          path: ["drilldown"],
          message:
            "Drilling requires one category or time axis, aggregate metrics and ordered unique stages; comparison calendars must match and windows or aggregate-result filters cannot be combined",
        });
      if (
        drill.details &&
        (new Set(drill.details.columns).size !== drill.details.columns.length ||
          drill.details.orderBy.some(
            (o) => !drill.details!.columns.includes(o.field),
          ))
      )
        context.addIssue({
          code: "custom",
          path: ["drilldown", "details"],
          message:
            "Source detail columns must be unique and include every ordering field",
        });
    }
    if (!chart.series) return;
    if (chart.type !== "bar" && chart.type !== "line")
      context.addIssue({
        code: "custom",
        path: ["series"],
        message: "Series are supported only by bar and line charts",
      });
    if (chart.y !== undefined)
      context.addIssue({
        code: "custom",
        path: ["y"],
        message: "Choose y or series, not both",
      });
    if (!chart.x)
      context.addIssue({
        code: "custom",
        path: ["x"],
        message: "Multi-series charts require an explicit x field",
      });
    const seen = new Set<string>();
    chart.series.forEach((series, index) => {
      if (seen.has(series.field))
        context.addIssue({
          code: "custom",
          path: ["series", index, "field"],
          message: "Series fields must be unique",
        });
      seen.add(series.field);
    });
  });
export const dateFilterSchema = z
  .object({
    id: identifier,
    label: z.string().min(1).max(100),
    targets: z
      .array(
        timeRangeSchema.omit({ range: true }).extend({ chartId: identifier }),
      )
      .min(1)
      .max(20),
    defaultRange: dateRangeSpecSchema.optional(),
    comparison: z
      .object({ baseline: comparisonBaselineSchema })
      .strict()
      .optional(),
    presets: z
      .array(
        z
          .object({
            id: identifier,
            label: z.string().min(1).max(80),
            range: dateRangeSpecSchema,
          })
          .strict(),
      )
      .max(12)
      .optional(),
  })
  .strict();
export type DateFilter = z.infer<typeof dateFilterSchema>;
// Only the dashboard author and session issuer can name the model.
const scopeFields = z.array(identifier).max(30);
export const analyticsScopeSchema = z
  .object({
    viewId: identifier,
    metrics: z.array(identifier).min(1).max(20),
    dimensions: scopeFields,
    filters: scopeFields,
    grains: z.array(timeDimensionSchema.shape.grain).max(6),
  })
  .strict();
export type AnalyticsScope = z.infer<typeof analyticsScopeSchema>;
export const analyticsQuerySchema = z
  .object({
    viewId: identifier,
    metrics: analyticsScopeSchema.shape.metrics,
    dimensions: scopeFields.optional(),
    filters: querySchema.shape.filters,
    grain: timeDimensionSchema.shape.grain.optional(),
    range: dateRangeSpecSchema.optional(),
    baseline: comparisonBaselineSchema.optional(),
    orderBy: querySchema.shape.orderBy,
    limit: querySchema.shape.limit,
    explain: z.boolean().optional(),
  })
  .strict()
  .refine(
    (q) => !q.baseline || q.range !== undefined,
    "A comparison requires a range",
  );
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
export type AnalyticsCatalog = {
  viewId: string;
  metrics: Pick<SemanticMetric, "id" | "kind" | "label" | "format">[];
  dimensions: string[];
  filters: string[];
  grains: AnalyticsScope["grains"];
};
export type AnalyticsResult = QueryResult & {
  definition?: Omit<AnalyticsCatalog, "metrics"> & {
    datasetId: string;
    metrics: (AnalyticsCatalog["metrics"][number] & {
      operation: string;
      dependencies: string[];
    })[];
  };
};
/** A supplied policy grants only explicitly named operations. */
export const viewerPermissionsSchema = z
  .object({
    analytics: analyticsScopeSchema.optional(),
    filters: z.boolean().optional(),
    comparison: z.boolean().optional(),
    drill: z.boolean().optional(),
    details: z.boolean().optional(),
    explain: z.boolean().optional(),
    exportCsv: z.boolean().optional(),
    stateControls: z.array(identifier).max(25).optional(),
    statePaths: z.boolean().optional(),
    actions: z.array(z.literal("openOrder")).max(1).optional(),
  })
  .strict();
export type ViewerPermissions = z.infer<typeof viewerPermissionsSchema>;
export const dashboardInputSchema = z
  .object({
    title: z.string().min(1).max(200),
    description: z.string().max(2000).optional(),
    permissions: viewerPermissionsSchema.optional(),
    charts: z.array(chartSchema).min(1).max(20),
    dateFilters: z.array(dateFilterSchema).max(5).optional(),
    filters: z
      .array(
        z
          .object({
            field: identifier,
            label: z.string().min(1).max(100),
            type: z.enum(["text", "number"]),
            targets: z
              .array(
                z.object({ chartId: identifier, field: identifier }).strict(),
              )
              .min(1)
              .max(20)
              .optional(),
            op: z.enum(["eq", "gte", "lte", "contains"]).optional(),
          })
          .strict()
          .refine(
            (filter) => filter.op !== "contains" || filter.type === "text",
            {
              path: ["op"],
              message: "contains requires a text filter control",
            },
          ),
      )
      .max(20)
      .optional(),
  })
  .strict()
  .superRefine((d, c) => {
    const seen = new Set<string>();
    d.charts.forEach((chart, index) => {
      if (seen.has(chart.id))
        c.addIssue({
          code: "custom",
          message: "Chart IDs must be unique",
          path: ["charts", index, "id"],
        });
      seen.add(chart.id);
    });
    const filterKeys = new Set<string>();
    const clickBindings = new Set<string>();
    d.filters?.forEach((filter, index) => {
      const targets =
        filter.targets ??
        d.charts.map((chart) => ({ chartId: chart.id, field: filter.field }));
      if (
        filterKeys.has(filter.field) ||
        new Set(targets.map((t) => t.chartId)).size !== targets.length ||
        targets.some((t) => !seen.has(t.chartId))
      )
        c.addIssue({
          code: "custom",
          path: ["filters", index],
          message:
            "Filter keys and chart targets must be unique and reference existing charts",
        });
      filterKeys.add(filter.field);
      if (["eq", "contains"].includes(filter.op ?? "eq"))
        for (const target of targets) {
          const key = JSON.stringify([target.chartId, target.field]);
          if (clickBindings.has(key))
            c.addIssue({
              code: "custom",
              path: ["filters", index],
              message:
                "A chart dimension can select only one click-selectable control",
            });
          clickBindings.add(key);
        }
    });
    const controls = new Set<string>();
    const comparedCharts = new Set<string>();
    d.dateFilters?.forEach((f, i) => {
      if (f.comparison) {
        if (!f.defaultRange)
          c.addIssue({
            code: "custom",
            path: ["dateFilters", i, "defaultRange"],
            message: "Comparison controls require a default reporting range",
          });
        for (const target of f.targets) {
          const comparison = d.charts.find(
            (chart) => chart.id === target.chartId,
          )?.query.comparison;
          if (
            !comparison ||
            comparedCharts.has(target.chartId) ||
            target.field !== comparison.range.field ||
            target.type !== comparison.range.type ||
            (target.timezone !== undefined &&
              target.timezone !== (comparison.range.timezone ?? "UTC")) ||
            (target.weekStart !== undefined &&
              target.weekStart !== (comparison.range.weekStart ?? 1))
          )
            c.addIssue({
              code: "custom",
              path: ["dateFilters", i, "targets"],
              message:
                "Each comparison chart requires one matching control with the same field, type and calendar",
            });
          comparedCharts.add(target.chartId);
        }
        if (
          f.targets.some((t) => t.type === "date") &&
          typeof f.comparison.baseline === "object" &&
          ["rolling", "instant"].includes(f.comparison.baseline.kind)
        )
          c.addIssue({
            code: "custom",
            path: ["dateFilters", i, "comparison"],
            message: "Elapsed baseline windows require timestamp targets",
          });
      }

      if (
        f.targets.some((t) => t.type === "date") &&
        [f.defaultRange, ...(f.presets ?? []).map((p) => p.range)].some(
          (r) => r && ["rolling", "instant"].includes(r.kind),
        )
      )
        c.addIssue({
          code: "custom",
          path: ["dateFilters", i],
          message:
            "Rolling and instant presets require all targets to be timestamps",
        });
      if (
        controls.has(f.id) ||
        new Set(f.targets.map((t) => t.chartId)).size !== f.targets.length ||
        f.targets.some((t) => !seen.has(t.chartId)) ||
        new Set(f.presets?.map((p) => p.id)).size !== (f.presets?.length ?? 0)
      )
        c.addIssue({
          code: "custom",
          path: ["dateFilters", i],
          message:
            "Date filter IDs, presets and chart targets must be unique and reference existing charts",
        });
      controls.add(f.id);
    });
  });
const embedOrigin = z
  .string()
  .url()
  .refine((v) => {
    try {
      const u = new URL(v);
      return ["http:", "https:"].includes(u.protocol) && u.origin === v;
    } catch {
      return false;
    }
  }, "Use an exact HTTP(S) origin without path");
const themeColor = z.string().regex(/^#[0-9a-f]{6}$/i);
export const embedThemeSchema = z
  .object({
    mode: z.enum(["light", "dark"]).optional(),
    controls: z.enum(["expanded", "collapsed"]).optional(),
    accent: themeColor.optional(),
    surface: themeColor.optional(),
    foreground: themeColor.optional(),
    font: z.enum(["system", "serif", "mono"]).optional(),
    radius: z.number().int().min(0).max(32).optional(),
    spacing: z.number().int().min(4).max(36).optional(),
    palette: z.array(themeColor).min(1).max(8).optional(),
  })
  .strict();
export type EmbedTheme = z.infer<typeof embedThemeSchema>;
export const embedInputSchema = z
  .object({
    permissions: viewerPermissionsSchema.optional(),
    accessKey: z.string().min(1).max(128).optional(),
    quotaKey: z.string().min(1).max(128).optional(),
    expiresIn: z.number().int().min(1).max(3600).optional(),
    theme: embedThemeSchema.optional(),
    controlOrigin: embedOrigin.optional(),
    allowedOrigins: z.array(embedOrigin).min(1).max(20),
    rowFilters: z.array(filterSchema).max(30).optional(),
    identity: z
      .record(identifier, sqlValuesSchema)
      .refine((v) => Object.keys(v).length <= 50)
      .optional(),
  })
  .strict();
export type Filter = z.infer<typeof filterSchema>;
export type Metric = z.infer<typeof metricSchema>;
export type Query = z.infer<typeof querySchema>;
export type Chart = z.infer<typeof chartSchema>;
export type DashboardInput = z.infer<typeof dashboardInputSchema>;
export type Dashboard = DashboardInput & {
  theme?: EmbedTheme;
  bookmarkFingerprint?: string;
  viewerScope?: string;
  controlOrigin?: string;
  preview?: {
    draftId: string;
    draftVersion: number;
    /** Draft-local equality markers for operator-managed isolation tests only. */
    tenantScope?: { dimension: string; member: string };
  };
  id: string;
  createdAt: string;
  updatedAt: string;
};
export type QueryResult = {
  exportCsv?: false;
  onlyPeriod?: "current" | "previous";
  execution?: import("./runtime.js").QueryExecution;
  explanation?: import("./explanation.js").ChartExplanation;
  windowMetrics?: NonNullable<Query["windowMetrics"]>;
  timeSeries?: {
    fill: "calendar";
    grain: NonNullable<Query["timeDimensions"]>[number]["grain"];
    field: string;
    missingField: string;
    previousMissingField?: string;
  };
  comparison?: import("./comparison-windows.js").ResolvedQueryComparison & {
    fields: ReturnType<typeof comparisonFields>;
    series?: {
      alignment: "position";
      field: string;
      previousField: string;
      grain: NonNullable<Query["timeDimensions"]>[number]["grain"];
    };
  };
  timeRanges?: import("./time-range.js").ResolvedTimeRange[];
  timeRange?: import("./time-range.js").ResolvedTimeRange;
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
  /** Display-only annotations for selected semantic outputs; rows retain raw values. */
  formats?: Record<string, MetricFormat>;
  timezones?: Record<string, string>;
};
export type Connection = { id: string; name: string };
export type Dataset = z.infer<typeof datasetRecordSchema>;
export type DatasetInput = z.input<typeof datasetInputSchema>;
export type Catalog = {
  tables: {
    schema: string;
    name: string;
    columns: { name: string; type: string }[];
  }[];
};
export type EmbedInput = z.infer<typeof embedInputSchema>;
export const embedSessionRevokeSchema = z.union([
  z.object({ sessionId: z.string().uuid() }).strict(),
  z.object({ accessKey: z.string().min(1).max(128) }).strict(),
]);
export type EmbedSessionRevoke = z.infer<typeof embedSessionRevokeSchema>;
export type EmbedSession = {
  sessionId?: string;
  token: string;
  expiresAt: string;
  url: string;
};

/** Public output names shared by API validation and execution adapters. */
export function queryOutputFields(
  query: Query,
  datasetColumns: string[],
): string[] {
  const dimensions = [
    ...(query.dimensions ?? []),
    ...(query.timeDimensions ?? []).flatMap((t) =>
      query.comparison?.timeAlignment ? [t.as, `${t.as}__previous`] : [t.as],
    ),
  ];
  const columns = query.semantic
    ? [...dimensions, ...query.semantic.metrics]
    : query.metrics?.length
      ? [
          ...dimensions,
          ...query.metrics.map((m) => m.as),
          ...(query.ratios ?? []).map((r) => r.as),
          ...(query.calculations ?? []).map((c) => c.as),
        ]
      : dimensions.length
        ? dimensions
        : datasetColumns;
  return [
    ...columns,
    ...(query.windowMetrics ?? []).map((m) => m.as),
    ...Object.values(comparisonFields(query)).flatMap((names) =>
      Object.values(names),
    ),
    ...calendarMissingFields(query),
  ];
}

export function calendarMissingFields(query: Query): string[] {
  const time = query.timeDimensions?.[0];
  return query.timeSeries && time
    ? [
        `${time.as}__missing`,
        ...(query.comparison ? [`${time.as}__previous_missing`] : []),
      ]
    : [];
}

export function comparisonFields(
  query: Query,
): Record<string, { previous: string; change: string; changeRate: string }> {
  if (!query.comparison) return {};
  const names = [
    ...(query.semantic?.metrics ?? [
      ...(query.metrics ?? []).map((m) => m.as),
      ...(query.ratios ?? []).map((m) => m.as),
      ...(query.calculations ?? []).map((m) => m.as),
    ]),
    ...(query.windowMetrics ?? []).map((m) => m.as),
  ];
  return Object.fromEntries(
    names.map((name) => [
      name,
      {
        previous: `${name}__previous`,
        change: `${name}__change`,
        changeRate: `${name}__change_rate`,
      },
    ]),
  );
}

/** Declared adapter features, not a claim that every source column supports every operation. */
export const connectorCapabilitiesSchema = z
  .object({
    aggregates: z.array(metricSchema.shape.op),
    timeGrains: z.array(timeDimensionSchema.shape.grain),
    reportingTimezones: z.boolean().optional(),
    configurableWeekStart: z.boolean().optional(),
    dateRanges: z.boolean().optional(),
    periodComparisons: z.boolean().optional(),
    periodComparisonSeries: z.boolean().optional(),
    calendarFill: z.boolean().optional(),
    windowMetrics: z.boolean().optional(),
    filterOperators: z.array(filterSchema.shape.op),
    maxRows: z.number().int().min(1).max(1000),
    conditionalAggregates: z.boolean().optional(),
    filterExpressions: z.boolean().optional(),
    ratioMetrics: z.boolean().optional(),
    calculatedMetrics: z.boolean().optional(),
    pagination: z.boolean().optional(),
    nullOrdering: z.boolean().optional(),
    aggregateFiltering: z.boolean().optional(),
    joins: z.boolean().optional(),
    semanticGrainGuard: z.boolean().optional(),
    semanticLookups: z.boolean().optional(),
  })
  .strict();
export type ConnectorCapabilities = z.infer<typeof connectorCapabilitiesSchema>;
export interface ConnectorDescriptor {
  sql?: { dialect: string; preview: true };
  upstream?: {
    engine: string;
    drivers: string[];
    implementations: string[];
    extractionGaps?: string[];
    routes?: {
      scheme: string;
      driver: string;
      implementation: string;
      extractionGaps: string[];
    }[];
    verification: "not-certified";
  };
  id: string;
  schemes: string[];
  capabilities: ConnectorCapabilities | null;
}

export const connectionInputSchema = z
  .object({
    name: z.string().min(1).max(200),
    connectionString: z.string().min(1).max(8192),
  })
  .strict();
const joinIdentifier = identifier.refine(
  (value) => !value.includes("\0"),
  "Identifiers must not contain NUL",
);
export const datasetJoinsSchema = z
  .array(
    z
      .object({
        type: z.enum(["left", "inner"]),
        schema: joinIdentifier,
        table: joinIdentifier,
        on: z
          .array(
            z.object({ base: joinIdentifier, joined: joinIdentifier }).strict(),
          )
          .min(1)
          .max(5),
        columns: z
          .array(
            z.object({ field: joinIdentifier, as: joinIdentifier }).strict(),
          )
          .min(1)
          .max(200),
      })
      .strict(),
  )
  .max(3);
const tableDatasetSchema = z
  .object({
    name: z.string().min(1).max(200),
    connectionId: identifier,
    schema: identifier,
    table: identifier,
    columns: z.array(identifier).min(1).max(200),
    joins: datasetJoinsSchema.optional(),
    sql: z.never().optional(),
    fields: z.never().optional(),
  })
  .strict()
  .superRefine((dataset, ctx) => {
    const aliases = new Set<string>();
    dataset.joins?.forEach((join, i) =>
      join.columns.forEach((column, j) => {
        if (!dataset.columns.includes(column.as) || aliases.has(column.as))
          ctx.addIssue({
            code: "custom",
            path: ["joins", i, "columns", j, "as"],
            message: "Joined fields must have unique registered aliases",
          });
        aliases.add(column.as);
      }),
    );
  });
export const sqlDatasetValidationSchema = z
  .object({
    values: sqlValuesSchema.default({}),
    identity: sqlValuesSchema.default({}),
  })
  .strict();
export type SemanticCheckInput = z.input<typeof sqlDatasetValidationSchema>;
export const assetRestoreOptionsSchema = z
  .object({
    expectedVersion: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    validation: sqlDatasetValidationSchema.optional(),
  })
  .strict();
export type AssetRestoreOptions = z.input<typeof assetRestoreOptionsSchema>;
export interface SemanticGrainCheck {
  viewId: string;
  datasetId: string;
  viewVersion: number;
  datasetVersion: number;
  status: "valid" | "invalid" | "empty";
  grain: SemanticView["grain"];
  sourceRows: string;
  nullKeyRows: string;
  duplicateKeyFound: boolean;
  checkedAt: string;
  consistency: "single-statement" | "separate-read-queries";
  persisted: false;
  context: {
    mode: "author-simulation";
    userParameterNames: string[];
    identityParameterNames: string[];
    fixedViewFilter: boolean;
  };
}
export const connectionUpdateInputSchema = connectionInputSchema
  .partial()
  .extend({
    sqlValidation: z.record(identifier, sqlDatasetValidationSchema).optional(),
  })
  .refine(
    (input) => input.name !== undefined || input.connectionString !== undefined,
    "Provide name or connectionString",
  )
  .refine(
    (input) =>
      input.sqlValidation === undefined || input.connectionString !== undefined,
    "SQL validation requires a replacement connectionString",
  );
export type ConnectionUpdateInput = z.input<typeof connectionUpdateInputSchema>;
export const sqlOutputFieldSchema = z
  .object({
    name: identifier,
    databaseType: z.string().min(1).max(1024).nullable(),
    nullable: z.boolean().nullable(),
  })
  .strict();
export type SqlOutputField = z.infer<typeof sqlOutputFieldSchema>;
const sqlDatasetSchema = z
  .object({
    name: z.string().min(1).max(200),
    connectionId: identifier,
    columns: z.array(identifier).min(1).max(200),
    sql: sqlDefinitionSchema,
    schema: z.never().optional(),
    table: z.never().optional(),
    joins: z.never().optional(),
  })
  .strict();
export const datasetInputSchema = z.union([
  tableDatasetSchema,
  sqlDatasetSchema.extend({
    validation: sqlDatasetValidationSchema.optional(),
  }),
]);
export const datasetRecordSchema = z.union([
  tableDatasetSchema.safeExtend({ id: identifier }),
  sqlDatasetSchema.extend({
    id: identifier,
    fields: z.array(sqlOutputFieldSchema).min(1).max(200),
  }),
]);
export const inputSchemaNameSchema = z.enum([
  "query",
  "queryExecution",
  "chartQuery",
  "dashboard",
  "connection",
  "connectionUpdate",
  "dataset",
  "embed",
  "serviceCredential",
  "sqlValidate",
  "sqlPreview",
  "semanticView",
  "semanticCheck",
  "metricSearch",
  "assetRestore",
  "releaseDraft",
  "releaseOptions",
  "draftPreview",
  "draftEmbed",
]);
export type InputSchemaName = z.infer<typeof inputSchemaNameSchema>;
export interface InputSchemaDocument {
  name: InputSchemaName;
  schema: Record<string, unknown>;
  requiresServerValidation: true;
}
export function describeInputSchema(
  name: InputSchemaName,
): InputSchemaDocument {
  const definitions = {
    query: querySchema,
    queryExecution: queryExecutionInputSchema,
    chartQuery: chartQueryInputSchema,
    dashboard: dashboardInputSchema,
    connection: connectionInputSchema,
    connectionUpdate: connectionUpdateInputSchema,
    dataset: datasetInputSchema,
    embed: embedInputSchema,
    serviceCredential: serviceCredentialInputSchema,
    sqlValidate: sqlValidateInputSchema,
    sqlPreview: sqlPreviewInputSchema,
    semanticView: semanticViewInputSchema,
    semanticCheck: sqlDatasetValidationSchema,
    metricSearch: metricSearchSchema,
    assetRestore: assetRestoreOptionsSchema,
    releaseDraft: draftInputSchema,
    releaseOptions: releaseOptionsSchema,
    draftPreview: draftPreviewSchema,
    draftEmbed: draftEmbedSchema,
  };
  return {
    name,
    schema: z.toJSONSchema(definitions[name], { reused: "ref" }),
    requiresServerValidation: true,
  };
}
export interface QueryValidation {
  valid: true;
  datasetId: string;
  outputFields: string[];
  databaseExecuted: false;
}
export interface DashboardValidation {
  valid: true;
  charts: { id: string; datasetId: string; outputFields: string[] }[];
  databaseExecuted: false;
}

export interface DatasetCheck {
  datasetId: string;
  checkedAt: string;
  status: "ok" | "drifted";
  relationAvailable: boolean;
  missingColumns: string[];
  availableColumns: { name: string; type: string }[];
  unregisteredColumns: string[];
  fields?: SqlOutputField[];
  changedFields?: {
    name: string;
    before: SqlOutputField;
    after: SqlOutputField;
  }[];
  relations?: {
    relation: number;
    schema: string;
    table: string;
    relationAvailable: boolean;
    missingColumns: string[];
  }[];
  dependentDashboards: { id: string; title: string; chartIds: string[] }[];
}

/** Safe database diagnostics; driver messages, SQL and identifiers are never included. */
export const databaseFailureSchema = z
  .object({
    reason: z.enum([
      "authentication",
      "permission",
      "connection",
      "tls",
      "source_changed",
      "invalid_query",
      "timeout",
      "cancelled",
      "resource_limit",
      "unavailable",
      "unknown",
    ]),
    retryable: z.boolean(),
  })
  .strict();
export type DatabaseFailure = z.infer<typeof databaseFailureSchema>;

export type EmbedRevocation = {
  dashboardId: string;
  revision: string;
  revoked: true;
};

export {
  resolveComparisonSeries,
  resolveQuerySeries,
  MAX_COMPARISON_BUCKETS,
  type ComparisonBucket,
  type ComparisonSeries,
} from "./comparison-series.js";

// Author change sets reuse existing definitions; validation identities are request-only.
const releaseIdentity = z.string().min(1).max(128);
const releaseVersion = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER);
export const releaseAssetSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("dataset"),
      id: releaseIdentity,
      expectedVersion: releaseVersion,
      definition: datasetInputSchema.refine(
        (value) => !("validation" in value),
        "Supply validation context only to check, preview or publish",
      ),
    })
    .strict(),
  z
    .object({
      kind: z.literal("semanticView"),
      id: releaseIdentity,
      expectedVersion: releaseVersion,
      definition: semanticViewInputSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("dashboard"),
      id: releaseIdentity,
      expectedVersion: releaseVersion,
      definition: dashboardInputSchema,
    })
    .strict(),
]);
export const draftInputSchema = z
  .object({
    name: z.string().min(1).max(200),
    assets: z.array(releaseAssetSchema).min(1).max(50),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.assets.map((a) => a.kind + ":" + a.id)).size ===
      value.assets.length,
    "Asset identities must be unique",
  );
export type DraftInput = z.input<typeof draftInputSchema>;
export const releaseOptionsSchema = z
  .object({
    expectedVersion: releaseVersion.refine((v) => v > 0),
    validation: z
      .record(releaseIdentity, sqlDatasetValidationSchema)
      .optional(),
  })
  .strict();
export type ReleaseOptions = z.input<typeof releaseOptionsSchema>;
export const draftEmbedSchema = releaseOptionsSchema.extend({
  dashboardId: releaseIdentity,
  policy: embedInputSchema.extend({
    expiresIn: z.number().int().min(1).max(300).optional(),
  }),
});
export type DraftEmbedInput = z.input<typeof draftEmbedSchema>;
export type DraftEmbedSession = EmbedSession & {
  sessionId: string;
  draftId: string;
  draftVersion: number;
  published: false;
};
export const draftPreviewSchema = releaseOptionsSchema.extend({
  query: queryExecutionInputSchema,
});
export type DraftPreviewInput = z.input<typeof draftPreviewSchema>;
export const releasePinSchema = z
  .object({
    kind: z.enum(["dataset", "semanticView", "dashboard"]),
    id: releaseIdentity,
    version: releaseVersion,
  })
  .strict();
export const draftRecordSchema = z
  .object({
    id: z.string().uuid(),
    version: releaseVersion.refine((v) => v > 0),
    input: draftInputSchema,
    base: z.array(releasePinSchema).min(1).max(100),
    connectionPins: z
      .array(
        z
          .object({
            id: releaseIdentity,
            digest: z.string().regex(/^[a-f0-9]{64}$/),
          })
          .strict(),
      )
      .max(100),
    status: z.enum(["draft", "published"]),
    releaseId: z.string().uuid().optional(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict()
  .superRefine((d, ctx) => {
    const keys = d.base.map((a) => a.kind + ":" + a.id);
    if (
      new Set(keys).size !== keys.length ||
      new Set(d.connectionPins.map((p) => p.id)).size !==
        d.connectionPins.length ||
      (d.status === "published") !== !!d.releaseId ||
      d.input.assets.some(
        (a) =>
          !d.base.some(
            (p) =>
              p.kind === a.kind &&
              p.id === a.id &&
              p.version === a.expectedVersion,
          ),
      )
    )
      ctx.addIssue({ code: "custom", message: "Invalid draft baseline" });
  });
export type ReleaseDraft = z.infer<typeof draftRecordSchema>;
const releaseDashboardRecord = dashboardInputSchema.safeExtend({
  id: releaseIdentity,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export const releaseSnapshotSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("dataset"),
      id: releaseIdentity,
      version: releaseVersion,
      definition: datasetRecordSchema.nullable(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("semanticView"),
      id: releaseIdentity,
      version: releaseVersion,
      definition: semanticViewRecordSchema.nullable(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("dashboard"),
      id: releaseIdentity,
      version: releaseVersion,
      definition: releaseDashboardRecord.nullable(),
    })
    .strict(),
]);
export type ReleaseSnapshot = z.infer<typeof releaseSnapshotSchema>;
export const releaseRecordSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().min(1).max(200),
    version: releaseVersion.refine((v) => v > 0),
    status: z.enum(["applied", "rolledBack"]),
    operation: z.enum(["publish", "rollback"]),
    draftId: z.string().uuid().optional(),
    rollbackOf: z.string().uuid().optional(),
    before: z.array(releaseSnapshotSchema).min(1).max(100),
    after: z.array(releaseSnapshotSchema).min(1).max(100),
    connectionIds: z.array(releaseIdentity).min(1).max(100),
    createdAt: z.string().datetime(),
    rollbackId: z.string().uuid().optional(),
  })
  .strict()
  .superRefine((r, ctx) => {
    const keys = (items: ReleaseSnapshot[]) =>
      items.map((a) => a.kind + ":" + a.id).sort();
    const sources = [
      ...new Set(
        [...r.before, ...r.after].flatMap((a) =>
          a.kind === "dataset" && a.definition
            ? [a.definition.connectionId]
            : [],
        ),
      ),
    ].sort();
    if (
      JSON.stringify([...r.connectionIds].sort()) !== JSON.stringify(sources) ||
      (r.status === "rolledBack") !== !!r.rollbackId ||
      (r.operation === "publish"
        ? !r.draftId || !!r.rollbackOf
        : !r.rollbackOf || !!r.draftId) ||
      [...r.before, ...r.after].some((a) => !!a.definition && a.version === 0)
    )
      ctx.addIssue({ code: "custom", message: "Invalid release provenance" });
    if (
      JSON.stringify(keys(r.before)) !== JSON.stringify(keys(r.after)) ||
      new Set(keys(r.before)).size !== r.before.length ||
      [...r.before, ...r.after].some(
        (a) => a.definition && a.definition.id !== a.id,
      )
    )
      ctx.addIssue({ code: "custom", message: "Invalid release manifest" });
  });
export type AssetRelease = z.infer<typeof releaseRecordSchema>;
export interface DraftCheck {
  valid: true;
  draftId: string;
  draftVersion: number;
  assets: {
    kind: "dataset" | "semanticView" | "dashboard";
    id: string;
    operations: { op: string; path: string; value?: unknown }[];
  }[];
  databaseExecuted: true;
  published: false;
}
export interface DraftPreview {
  mode: "author-preview";
  draftId: string;
  draftVersion: number;
  published: false;
  result: QueryResult;
}

/** Author-only response. SQL can contain model literals; never send this to viewers. */
export type AuthorDiagnostic = {
  requestId: string;
  outcome: "completed" | "failed";
  phase: "validation" | "execution" | "unknown";
  statementCapture: "available" | "unavailable";
  source: {
    datasetId: string;
    connectionId: string;
    version: number;
    kind: "sql" | "table";
  };
  statements: {
    sql: string;
    truncated: boolean;
    parameters: string[];
    parameterCount: number;
  }[];
  driver?: { engine: string; code: string; position?: number };
  execution: import("./runtime.js").QueryRun;
  result?: { columns: string[]; rowCount: number; truncated: boolean };
  error?: {
    code: string;
    message: string;
    reason?: string;
    nextAction: string;
  };
};
