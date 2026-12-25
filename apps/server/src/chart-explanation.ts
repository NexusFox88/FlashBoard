import {
  calculationReferences,
  type ChartExplanation,
  type Dataset,
  type Query,
  type SemanticView,
} from "@flash_board/schema";
import { metricGraph } from "./metric-catalog.js";

/** Explicit public projection of the same graph used by query compilation. */
export function explainMetrics(
  query: Query,
  view?: SemanticView,
): ChartExplanation["metrics"] {
  const definitions = view
    ? view.metrics
    : [
        ...(query.metrics ?? []).map((m) => ({
          ...m,
          id: m.as,
          label: m.as,
          kind: "aggregate" as const,
        })),
        ...(query.ratios ?? []).map((m) => ({
          ...m,
          id: m.as,
          label: m.as,
          kind: "ratio" as const,
        })),
        ...(query.calculations ?? []).map((m) => ({
          ...m,
          id: m.as,
          label: m.as,
          kind: "calculation" as const,
        })),
      ];
  const selected = view
    ? query.semantic!.metrics
    : definitions.map((m) => m.id);
  const graph = view ? metricGraph(view) : undefined;
  const used = view
    ? new Set(selected.flatMap((id) => [id, ...graph!.closure(id)]))
    : new Set(selected);
  const labels = new Map(definitions.map((m) => [m.id, m.label]));
  const operand = (v: { metric: string } | { value: number }) =>
    "metric" in v ? (labels.get(v.metric) ?? v.metric) : String(v.value);
  const result = definitions
    .filter((m) => used.has(m.id))
    .map((m) => {
      const formula =
        m.kind === "aggregate"
          ? `${m.op.toUpperCase()}(${m.field ?? "rows"})`
          : m.kind === "ratio"
            ? `${labels.get(m.numerator) ?? m.numerator} ÷ ${labels.get(m.denominator) ?? m.denominator}${m.scale === undefined || m.scale === 1 ? "" : ` × ${m.scale}`}`
            : `(${operand(m.left)} ${{ add: "+", subtract: "−", multiply: "×", divide: "÷" }[m.op]} ${operand(m.right)})${m.scale === undefined || m.scale === 1 ? "" : ` × ${m.scale}`}`;
      return {
        id: m.id,
        label: m.label,
        ...("description" in m && m.description
          ? { description: m.description }
          : {}),
        formula,
        selected: selected.includes(m.id),
        conditional: m.kind === "aggregate" && !!(m.filters?.length || m.where),
        dependencies:
          m.kind === "aggregate"
            ? []
            : m.kind === "ratio"
              ? [m.numerator, m.denominator]
              : calculationReferences(m),
      };
    });
  for (const window of query.windowMetrics ?? [])
    result.push({
      id: window.as,
      label: window.as,
      formula:
        window.op === "running_sum"
          ? `Running sum of ${labels.get(window.field) ?? window.field}`
          : `Moving average of ${labels.get(window.field) ?? window.field} over ${window.periods} periods (minimum ${window.minPeriods ?? 1} non-NULL periods)`,
      selected: true,
      conditional: false,
      dependencies: [window.field],
    });
  return result;
}

export function explainSource(
  dataset: Dataset,
  datasetVersion: number,
  view?: SemanticView,
  viewVersion?: number,
): ChartExplanation["source"] {
  return {
    dataset: { id: dataset.id, name: dataset.name, version: datasetVersion },
    kind: dataset.sql ? "sql" : dataset.joins?.length ? "joined" : "table",
    ...(view
      ? {
          semanticView: { id: view.id, name: view.name, version: viewVersion! },
        }
      : {}),
    lineage: "registered-dataset",
  };
}
