import {
  querySchema,
  type DashboardInput,
  type Chart,
  type DateFilterValues,
  type Query,
} from "./index.js";

/** Apply only declared chart bindings. Fixed query ranges remain separate ANDs. */
export function applyDateFilters(
  dashboard: DashboardInput,
  chart: Chart,
  values: DateFilterValues = {},
  validateAll = false,
): Query {
  if (
    Object.keys(values).some(
      (id) => !dashboard.dateFilters?.some((f) => f.id === id),
    )
  )
    throw new Error("Unknown date filter");
  const ranges = (dashboard.dateFilters ?? []).flatMap((control) => {
    const target = control.targets.find((t) => t.chartId === chart.id);
    if (!target) return [];
    const range = validateAll
      ? (control.defaultRange ?? {
          kind: "absolute" as const,
          start: "2000-01-01",
          end: "2000-01-02",
        })
      : Object.hasOwn(values, control.id)
        ? values[control.id]
        : control.defaultRange;
    if (!range) return [];
    const { chartId: _, ...binding } = target;
    return [{ ...binding, range }];
  });
  return querySchema.parse({
    ...chart.query,
    ...(ranges.length
      ? { timeRanges: [...(chart.query.timeRanges ?? []), ...ranges] }
      : {}),
  });
}
