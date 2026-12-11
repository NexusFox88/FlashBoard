import { drillTimeRange } from "./drill-time.js";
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
export function drillStages(chart: Chart, view?: SemanticView) {
  if (!chart.drilldown) return [];
  const root = chart.query.timeDimensions?.[0];
  const time =
    chart.drilldown.time && root
      ? [root.grain, ...chart.drilldown.time.grains].map((grain) => ({
          field: root.field,
          output: root.as,
          label: `${root.field} (${grain})`,
          time: {
            ...root,
            grain,
            timezone: root.timezone ?? view?.time?.timezone,
            weekStart:
              grain === "week"
                ? (root.weekStart ?? view?.time?.weekStart)
                : undefined,
          },
        }))
      : [];
  return [
    ...time,
    ...[...(chart.query.dimensions ?? []), ...chart.drilldown.dimensions].map(
      (field) => ({ field, output: field, label: field, time: undefined }),
    ),
  ];
}
export function drillFields(chart: Chart): string[] {
  return drillStages(chart).map((s) => s.field);
}
/** Renderer projection only: no calendar resolution or source filtering. */
export function drillDisplayQuery(chart: Chart, selection: ChartDrill): Query {
  const stages = drillStages(chart);
  const stage = stages[Math.min(selection.values.length, stages.length - 1)];
  return querySchema.parse({
    ...chart.query,
    dimensions: stage.time ? undefined : [stage.field],
    timeDimensions: stage.time ? [stage.time] : undefined,
    orderBy: chart.query.orderBy?.map((o) => ({
      ...o,
      field: o.field === stages[0].output ? stage.output : o.field,
    })),
    offset:
      selection.values.length || selection.details ? 0 : chart.query.offset,
  });
}
/** Resolve a viewer path using saved fields only. Source restrictions are always retained. */
export function resolveChartDrill(
  chart: Chart,
  selection?: ChartDrill,
  base: Query = chart.query,
  view?: SemanticView,
): { query: Query; details?: SourceDetails } {
  if (
    chart.drilldown?.time &&
    (base.timeRanges?.length ?? 0) +
      (base.timeRange ? 1 : 0) +
      chart.drilldown.time.grains.length +
      1 >
      10
  )
    throw new DrillError(
      "Time drill and saved controls exceed the ten-range query limit",
    );
  if (!selection) return { query: base };
  const definition = chart.drilldown,
    stages = drillStages(chart, view),
    fields = stages.map((s) => s.output);
  if (
    !definition ||
    selection.values.length > fields.length ||
    (selection.details
      ? !definition.details
      : selection.values.length >= fields.length)
  )
    throw new DrillError("Drill path is not declared by this chart");
  const stage = stages[Math.min(selection.values.length, stages.length - 1)];
  const filters = [...(base.filters ?? [])];
  const ranges = [...(base.timeRanges ?? [])];
  for (const [i, value] of selection.values.entries()) {
    const selected = stages[i];
    if (!selected.time || value === null)
      filters.push({ field: selected.field, op: "eq", value });
    else {
      try {
        if (typeof value !== "string") throw new Error();
        ranges.push(
          drillTimeRange(selected.time, definition.time!.type, value),
        );
      } catch {
        throw new DrillError(
          "Time selection must match a declared calendar bucket",
        );
      }
    }
  }
  return {
    query: querySchema.parse({
      ...base,
      dimensions: stage.time ? undefined : [stage.field],
      timeDimensions: stage.time ? [stage.time] : undefined,
      filters,
      ...(ranges.length ? { timeRanges: ranges } : {}),
      orderBy: base.orderBy?.map((o) => ({
        ...o,
        field: o.field === fields[0] ? stage.output : o.field,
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
  if (
    chart.drilldown.time?.type === "date" &&
    (chart.query.timeDimensions?.[0]?.timezone ??
      view?.time?.timezone ??
      "UTC") !== "UTC"
  )
    throw new DrillError(
      "Date drill requires a UTC calendar; use a timestamp field for timezone conversion",
    );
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
  if (
    chart.drilldown.time &&
    view &&
    view.dimensions.find((d) => d.field === fields[0])?.type !==
      chart.drilldown.time.type
  )
    throw new DrillError("Time drill type must match the semantic dimension");
  for (let depth = 0; depth < fields.length; depth++) {
    const { query } = resolveChartDrill(
      chart,
      {
        values: Array(depth).fill(null),
      },
      chart.query,
      view,
    );
    if (view) resolveSemanticQuery(query, view, dataset);
  }
}
