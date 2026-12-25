import type { DashboardInput, Filter } from "./index.js";

export class DimensionFilterError extends Error {}

/** Resolve only author-declared bindings; omitted targets retain legacy all-chart behavior. */
export function dashboardFilterBindings(
  dashboard: DashboardInput,
  chartId: string,
) {
  return (dashboard.filters ?? []).flatMap((control) => {
    const field = control.targets
      ? control.targets.find((target) => target.chartId === chartId)?.field
      : control.field;
    return field === undefined ? [] : [{ control, field }];
  });
}

/** Viewer selections use logical control keys. Signed restrictions must bypass this mapping. */
export function mapDashboardFilters(
  dashboard: DashboardInput,
  chartId: string,
  selections: Filter[] = [],
): Filter[] {
  const bindings = dashboardFilterBindings(dashboard, chartId);
  return selections.flatMap((selection) => {
    if (
      !dashboard.filters?.some((control) => control.field === selection.field)
    )
      throw new DimensionFilterError(
        "User filter field is not exposed by this dashboard",
      );
    const binding = bindings.find(
      ({ control }) => control.field === selection.field,
    );
    return binding ? [{ ...selection, field: binding.field }] : [];
  });
}

/** Only exposed equality/substring dimensions select controls; metric and bucket aliases are not bindings. */
export function dashboardClickFilter(
  dashboard: DashboardInput,
  chartId: string,
  field: string,
) {
  const chart = dashboard.charts.find((item) => item.id === chartId);
  if (
    !chart ||
    ((chart.query.metrics?.length || chart.query.semantic) &&
      !chart.query.dimensions?.includes(field)) ||
    chart.query.timeDimensions?.some((time) => time.as === field) ||
    chart.query.metrics?.some((metric) => metric.as === field) ||
    chart.query.semantic?.metrics.includes(field) ||
    chart.query.ratios?.some((metric) => metric.as === field) ||
    chart.query.calculations?.some((metric) => metric.as === field) ||
    chart.query.windowMetrics?.some((metric) => metric.as === field)
  )
    return undefined;
  return dashboardFilterBindings(dashboard, chartId).find(
    (binding) =>
      binding.field === field &&
      ["eq", "contains"].includes(binding.control.op ?? "eq"),
  )?.control;
}
