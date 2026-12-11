import {
  querySchema,
  type DashboardInput,
  type Chart,
  type DateFilter,
  type DateFilterValue,
  type DateFilterValues,
  type Query,
} from "./index.js";

export class DateFilterError extends Error {}
export function defaultDateFilterValue(control: DateFilter): DateFilterValue {
  return control.comparison && control.defaultRange
    ? {
        kind: "comparison",
        range: control.defaultRange,
        baseline: control.comparison.baseline,
      }
    : (control.defaultRange ?? null);
}

/** Only declared comparison controls replace reporting windows. Fixed restrictions remain ANDs. */
export function applyDateFilters(
  dashboard: DashboardInput,
  chart: Chart,
  values: DateFilterValues = {},
  validateAll = false,
): Query {
  for (const [id, value] of Object.entries(values)) {
    const control = dashboard.dateFilters?.find((f) => f.id === id);
    if (!control || !!control.comparison !== (value?.kind === "comparison"))
      throw new DateFilterError(
        "Date selection must match a declared control type",
      );
  }
  let query = chart.query;
  const ranges: NonNullable<Query["timeRanges"]> = [];
  for (const control of dashboard.dateFilters ?? []) {
    const target = control.targets.find((t) => t.chartId === chart.id);
    if (!target) continue;
    const value = validateAll
      ? (defaultDateFilterValue(control) ?? {
          kind: "absolute" as const,
          start: "2000-01-01",
          end: "2000-01-02",
        })
      : Object.hasOwn(values, control.id)
        ? values[control.id]
        : defaultDateFilterValue(control);
    const { chartId: _, ...binding } = target;
    if (control.comparison) {
      if (value?.kind !== "comparison" || !query.comparison)
        throw new DateFilterError(
          "Comparison control requires a saved comparison",
        );
      query = {
        ...query,
        comparison: {
          ...query.comparison,
          range: { ...query.comparison.range, range: value.range },
          baseline: value.baseline,
        },
      };
    } else if (value) {
      if (value.kind === "comparison")
        throw new DateFilterError(
          "Ordinary date controls require a date range",
        );
      ranges.push({ ...binding, range: value });
    }
  }
  return querySchema.parse({
    ...query,
    ...(ranges.length
      ? { timeRanges: [...(query.timeRanges ?? []), ...ranges] }
      : {}),
  });
}
