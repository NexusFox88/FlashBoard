import {
  calculationReferences,
  querySchema,
  type AnalyticsScope,
  type AnalyticsCatalog,
  type AnalyticsQuery,
  type DashboardInput,
  type ViewerPermissions,
  type SemanticView,
  type Query,
} from "@flash_board/schema";
import { fail } from "./errors.js";

const denied = (): never =>
  fail(
    403,
    "ANALYTICS_DENIED",
    "The requested analytics operation is outside this session.",
  );
export function intersectAnalytics(
  cap: AnalyticsScope | undefined,
  grant: AnalyticsScope | undefined,
  allowFilters: boolean,
): AnalyticsScope | undefined {
  if (!cap || !grant) return;
  if (cap.viewId !== grant.viewId) return denied();
  const keep = <T>(asked: T[], allowed: T[]) => [
    ...new Set(asked.filter((key) => allowed.includes(key))),
  ];
  const metrics = keep(grant.metrics, cap.metrics);
  if (!metrics.length) return denied();
  return {
    viewId: cap.viewId,
    metrics,
    dimensions: keep(grant.dimensions, cap.dimensions),
    filters: allowFilters ? keep(grant.filters, cap.filters) : [],
    grains: keep(grant.grains, cap.grains),
  };
}

export function validateScope(
  dashboard: DashboardInput,
  views: SemanticView[],
) {
  const scope = dashboard.permissions?.analytics;
  if (!scope) return;
  const view = views.find((v) => v.id === scope.viewId);
  if (
    !view ||
    !dashboard.charts.some(
      (c) =>
        c.query.semantic?.viewId === scope.viewId &&
        c.query.datasetId === view.datasetId,
    ) ||
    scope.metrics.some((key) => !view.metrics.some((m) => m.id === key)) ||
    scope.dimensions.some(
      (key) => !view.dimensions.some((d) => d.field === key),
    ) ||
    scope.filters.some(
      (key) => !view.dimensions.some((d) => d.field === key && d.filterable),
    ) ||
    scope.grains.some((grain) => !view.time?.grains.includes(grain))
  )
    fail(
      400,
      "INVALID_ANALYTICS_SCOPE",
      "Choose a view used by this dashboard and check its metrics, dimensions, filters and calendar.",
    );
}

export function publicCatalog(
  view: SemanticView,
  scope: AnalyticsScope,
): AnalyticsCatalog {
  const { viewId, dimensions, filters, grains } = scope;
  return {
    viewId,
    dimensions,
    filters,
    grains,
    metrics: view.metrics
      .filter((m) => scope.metrics.includes(m.id))
      .map(({ id, kind, label, format }) => ({ id, kind, label, format })),
  };
}

export function describeAnalytics(
  view: SemanticView,
  scope: AnalyticsScope,
  selected: string[],
) {
  const catalog = publicCatalog(view, { ...scope, metrics: selected });
  return {
    ...catalog,
    datasetId: view.datasetId,
    metrics: catalog.metrics.map((m) => {
      const metric = view.metrics.find((x) => x.id === m.id)!;
      const refs =
        metric.kind === "calculation"
          ? calculationReferences(metric)
          : metric.kind === "ratio"
            ? [metric.numerator, metric.denominator]
            : [];
      return {
        ...m,
        operation: metric.kind === "ratio" ? "ratio" : metric.op,
        dependencies: refs.filter((key) => scope.metrics.includes(key)),
      };
    }),
  };
}

// This surface always starts from the authorized semantic model. No caller-supplied
// dataset ID, parameters, raw columns, relationship traversal or SQL.
export function planAnalytics(
  input: AnalyticsQuery,
  p: ViewerPermissions,
  view: SemanticView,
): Query {
  const scope = p.analytics ?? denied();
  const {
    metrics,
    dimensions = [],
    filters = [],
    orderBy,
    limit,
    grain,
    range,
    baseline,
  } = input;
  const outputs = [...metrics, ...dimensions, ...(grain ? ["period"] : [])];
  if (
    input.viewId !== scope.viewId ||
    view.id !== scope.viewId ||
    metrics.some((id) => !scope.metrics.includes(id)) ||
    dimensions.some((field) => !scope.dimensions.includes(field)) ||
    filters.some((f) => !scope.filters.includes(f.field)) ||
    orderBy?.some((o) => !outputs.includes(o.field)) ||
    outputs.length !== new Set(outputs).size ||
    (grain && !scope.grains.includes(grain)) ||
    (range &&
      (!view.time || !scope.filters.includes(view.time.field) || !p.filters)) ||
    (baseline && !p.comparison) ||
    (input.explain && !p.explain)
  )
    return denied();
  const time = view.time;
  const dim = view.dimensions.find((d) => d.field === time?.field);
  if (
    (range || grain) &&
    (!time || !dim || !["date", "timestamp"].includes(dim.type))
  )
    return denied();
  const window =
    range && time && dim
      ? { field: time.field, type: dim.type, range }
      : undefined;
  const parsed = querySchema.safeParse({
    datasetId: view.datasetId,
    semantic: { viewId: view.id, metrics },
    dimensions,
    filters,
    orderBy,
    limit,
    ...(time && grain
      ? { timeDimensions: [{ field: time.field, grain, as: "period" }] }
      : {}),
    ...(baseline
      ? {
          comparison: {
            range: window,
            baseline,
            ...(grain ? { timeAlignment: "position" } : {}),
          },
        }
      : { timeRange: window }),
  });
  if (!parsed.success)
    return fail(
      400,
      "INVALID_ANALYTICS_QUERY",
      "Check the selection, grouping and reporting period.",
    );
  return parsed.data;
}
