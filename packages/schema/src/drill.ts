import { resolveComparisonSeries } from "./comparison-series.js";
import { resolveQueryComparison } from "./comparison-windows.js";
import { freezeTimeRange } from "./time-range.js";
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
function projectStage(
  base: Query,
  stage: ReturnType<typeof drillStages>[number],
  root: string,
) {
  return {
    ...base,
    dimensions: stage.time ? undefined : [stage.field],
    timeDimensions: stage.time ? [stage.time] : undefined,
    comparison: base.comparison && {
      ...base.comparison,
      timeAlignment: stage.time ? ("position" as const) : undefined,
    },
    orderBy: base.orderBy
      ?.filter(
        (o) =>
          stage.time ||
          !base.comparison?.timeAlignment ||
          o.field !== root + "__previous",
      )
      .map((o) => ({ ...o, field: o.field === root ? stage.output : o.field })),
  };
}

/** Renderer projection only: no calendar resolution or source filtering. */
export function drillDisplayQuery(chart: Chart, selection: ChartDrill): Query {
  const stages = drillStages(chart);
  const stage = stages[Math.min(selection.values.length, stages.length - 1)];
  return querySchema.parse({
    ...projectStage(chart.query, stage, stages[0].output),
    offset:
      selection.values.length || selection.details ? 0 : chart.query.offset,
  });
}
/** Structural validation shared with hosts. The server resolves real calendar
 * buckets with its reporting clock, time zone and semantic view. */
export function validateDrillPath(
  chart: Chart,
  selection: ChartDrill,
  base: Query = chart.query,
  view?: SemanticView,
) {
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
  if (selection.period && (!selection.details || !base.comparison))
    throw new DrillError("Select a comparison period only for source rows");
  const previous = new Set(selection.previousBuckets);
  if (
    previous.size !== (selection.previousBuckets?.length ?? 0) ||
    [...previous].some(
      (i) =>
        !base.comparison || !stages[i]?.time || i >= selection.values.length,
    )
  )
    throw new DrillError(
      "Previous bucket must identify a selected comparison time stage",
    );

  return { definition, stages, fields, stage, previous };
}
/** Resolve a viewer path using saved fields only. Source restrictions are always retained. */
export function resolveChartDrill(
  chart: Chart,
  selection?: ChartDrill,
  base: Query = chart.query,
  view?: SemanticView,
  now = Date.now(),
  preflight = false,
): {
  query: Query;
  details?: SourceDetails;
  onlyPeriod?: "current" | "previous";
} {
  if (
    chart.drilldown &&
    (base.timeRanges?.length ?? 0) +
      (base.timeRange ? 1 : 0) +
      (chart.drilldown.time
        ? chart.drilldown.time.grains.length + 1
        : base.comparison && chart.drilldown.details
          ? 1
          : 0) >
      10
  )
    throw new DrillError(
      "Time drill and saved controls exceed the ten-range query limit",
    );
  if (!selection) return { query: base };
  const { definition, stages, fields, stage, previous } = validateDrillPath(
    chart,
    selection,
    base,
    view,
  );
  let onlyPeriod: "current" | "previous" | undefined;
  let comparison = base.comparison;
  if (comparison && view?.time)
    comparison = {
      ...comparison,
      range: {
        ...comparison.range,
        timezone: view.time.timezone,
        weekStart: view.time.weekStart ?? 1,
      },
    };
  const filters = [...(base.filters ?? [])];
  const ranges = [...(base.timeRanges ?? [])];
  for (const [i, value] of selection.values.entries()) {
    const selected = stages[i];
    if (selected.time && comparison) {
      if (preflight) continue;
      try {
        const windows = resolveQueryComparison(comparison, now);
        const series = resolveComparisonSeries(
          { ...base, comparison, timeDimensions: [selected.time] },
          windows,
        )!;
        const side = previous.has(i) ? "previous" : "current";
        const pair = series.find((item) => item[side]?.key === value);
        if (!pair) throw new RangeError();
        const range = comparison.range;
        const bucket = (key: "current" | "previous") => {
          const part = pair[key];
          const window = windows[key];
          if (!part) return undefined;
          return freezeTimeRange(range, {
            ...window,
            start: part.start,
            end: part.end,
          });
        };
        const current = bucket("current"),
          prior = bucket("previous");
        if (current && prior) {
          comparison = {
            range: current,
            baseline: prior.range,
            timeAlignment: "position",
          };
        } else {
          // No partner at this position. Retain the actual slice only.
          if (selection.period && !pair[selection.period])
            throw new DrillError(
              "No bucket exists in the requested comparison period",
            );
          onlyPeriod = current ? "current" : "previous";
          ranges.push((current ?? prior)!);
          comparison = undefined;
        }
      } catch (e) {
        if (e instanceof DrillError) throw e;
        throw new DrillError(
          "Select an existing time bucket in the active comparison",
        );
      }
    } else if (!selected.time || value === null)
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
  if (selection.details && comparison) {
    try {
      const windows = resolveQueryComparison(comparison, now);
      ranges.push(
        freezeTimeRange(
          comparison.range,
          windows[selection.period ?? "current"],
        ),
      );
    } catch {
      throw new DrillError("Cannot resolve the selected comparison period");
    }
    comparison = undefined;
  }
  const projected = projectStage({ ...base, comparison }, stage, fields[0]);
  if (base.comparison && !comparison)
    projected.orderBy = projected.orderBy?.filter(
      (o) => o.field === stage.output,
    );
  return {
    query: querySchema.parse({
      ...projected,
      filters,
      ...(ranges.length ? { timeRanges: ranges } : {}),
      offset: selection.values.length || selection.details ? 0 : base.offset,
    }),
    ...(onlyPeriod ? { onlyPeriod } : {}),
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
      undefined,
      true,
    );
    if (view) resolveSemanticQuery(query, view, dataset);
  }
}
