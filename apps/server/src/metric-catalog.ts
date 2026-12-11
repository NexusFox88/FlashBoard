import {
  calculationReferences,
  expressionFilters,
  type SemanticMetric,
  type SemanticView,
  type MetricSummary,
} from "@flash_board/schema";
import { fail } from "./errors.js";

const references = (metric: SemanticMetric): string[] => [
  ...new Set(
    metric.kind === "ratio"
      ? [metric.numerator, metric.denominator]
      : metric.kind === "calculation"
        ? calculationReferences(metric)
        : [],
  ),
];

/** Read the same bounded graph used by the semantic compiler; never inspect SQL text. */
export function metricGraph(view: SemanticView) {
  const definitions = new Map(
    view.metrics.map((metric) => [metric.id, metric]),
  );
  const cached = new Map<string, string[]>();
  const active = new Set<string>();
  const definition = (id: string) =>
    definitions.get(id) ??
    fail(404, "NOT_FOUND", "Metric not found in this semantic view");
  const closure = (id: string): string[] => {
    if (cached.has(id)) return cached.get(id)!;
    if (active.has(id))
      fail(409, "SEMANTIC_METRIC_CYCLE", "Metric references contain a cycle");
    active.add(id);
    const dependencies = references(definition(id));
    const result = [
      ...new Set(
        dependencies.flatMap((dependency) => [
          dependency,
          ...closure(dependency),
        ]),
      ),
    ].sort();
    active.delete(id);
    cached.set(id, result);
    return result;
  };
  return {
    definition,
    closure,
    dependencies: (id: string) => ({
      direct: references(definition(id)).sort(),
      transitive: closure(id),
    }),
    dependents: (id: string) =>
      view.metrics
        .filter((m) => closure(m.id).includes(id))
        .map((m) => m.id)
        .sort(),
    sourceFields: (id: string) =>
      [
        ...new Set([
          ...expressionFilters(view.where).map((f) => f.field),
          ...[id, ...closure(id)].flatMap((key) => {
            const metric = definition(key);
            return metric.kind === "aggregate"
              ? [
                  ...(metric.field ? [metric.field] : []),
                  ...(metric.filters ?? []).map((f) => f.field),
                  ...expressionFilters(metric.where).map((f) => f.field),
                ]
              : [];
          }),
        ]),
      ].sort(),
  };
}

export function metricSummary(
  view: SemanticView,
  metric: SemanticMetric,
  viewVersion: number,
): MetricSummary {
  return {
    id: metric.id,
    label: metric.label,
    kind: metric.kind,
    ...(metric.description === undefined
      ? {}
      : { description: metric.description }),
    ...(metric.format === undefined ? {} : { format: metric.format }),
    viewId: view.id,
    viewName: view.name,
    datasetId: view.datasetId,
    viewVersion,
  };
}
