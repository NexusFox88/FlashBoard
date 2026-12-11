import {
  querySchema,
  resolveSemanticQuery,
  type Chart,
  type ChartDrill,
  type Query,
  type Dataset,
  type SemanticView,
  type SourceDetails,
} from "./index.js";

export class DrillError extends Error {}
export function drillFields(chart: Chart): string[] {
  return chart.drilldown
    ? [...(chart.query.dimensions ?? []), ...chart.drilldown.dimensions]
    : [];
}
/** Resolve a viewer path using saved fields only. Source restrictions are always retained. */
export function resolveChartDrill(
  chart: Chart,
  selection?: ChartDrill,
  base: Query = chart.query,
): { query: Query; details?: SourceDetails } {
  if (!selection) return { query: base };
  const definition = chart.drilldown,
    fields = drillFields(chart);
  if (
    !definition ||
    selection.values.length > fields.length ||
    (selection.details
      ? !definition.details
      : selection.values.length >= fields.length)
  )
    throw new DrillError("Drill path is not declared by this chart");
  const currentField =
    fields[Math.min(selection.values.length, fields.length - 1)];
  return {
    query: querySchema.parse({
      ...base,
      dimensions: [currentField],
      filters: [
        ...(base.filters ?? []),
        ...selection.values.map((value, i) => ({
          field: fields[i],
          op: "eq" as const,
          value,
        })),
      ],
      orderBy: base.orderBy?.map((o) => ({
        ...o,
        field: o.field === fields[0] ? currentField : o.field,
      })),
      offset: selection.values.length || selection.details ? 0 : base.offset,
    }),
    ...(selection.details ? { details: definition.details! } : {}),
  };
}

/** Called only after semantic resolution so view conditions cannot disappear with metrics. */
export function sourceDetailQuery(query: Query, details: SourceDetails): Query {
  return querySchema.parse({
    datasetId: query.datasetId,
    dimensions: details.columns,
    filters: query.filters,
    where: query.where,
    parameters: query.parameters,
    timeRange: query.timeRange,
    timeRanges: query.timeRanges,
    orderBy: details.orderBy,
    limit: details.limit ?? 100,
    offset: query.offset ?? 0,
  });
}

/** Validate every declared future grouping and column, not only the initial chart. */
export function validateChartDrill(
  chart: Chart,
  dataset: Dataset,
  view?: SemanticView,
) {
  if (!chart.drilldown) return;
  const fields = drillFields(chart);
  const required = [...fields, ...(chart.drilldown.details?.columns ?? [])];
  if (required.some((field) => !dataset.columns.includes(field)))
    throw new DrillError(
      "A drill field is unavailable in the registered dataset",
    );
  if (
    view &&
    (fields.some(
      (field) =>
        !view.dimensions.some((d) => d.field === field && d.filterable),
    ) ||
      (chart.drilldown.details && view.grain.kind !== "rows"))
  )
    throw new DrillError(
      "Semantic drill dimensions must be filterable; source details require a row-grain view",
    );
  for (let depth = 0; depth < fields.length; depth++) {
    const { query } = resolveChartDrill(chart, {
      values: Array(depth).fill(null),
    });
    if (view) resolveSemanticQuery(query, view, dataset);
  }
}
