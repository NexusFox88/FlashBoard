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

/** Edges point from an output to its declared inputs. Chart expressions
 * (including windows) follow the dashboard revision, saved metrics the view. */
export function pointLineage(
  source: ChartExplanation["source"],
  metrics: ChartExplanation["metrics"],
  dashboardVersion: number,
  windows: string[],
): import("@flash_board/schema").PointLineage {
  const nodes = new Map<string, number>();
  const edges: { from: string; to: string }[] = [];
  const add = (key: string, version: number) => {
    nodes.set(key, version);
    return key;
  };
  const link = (from: string, to: string) => edges.push({ from, to });
  const dataset = add("dataset:" + source.dataset.id, source.dataset.version);
  const view = source.semanticView;
  const root = view ? add("view:" + view.id, view.version) : dataset;
  if (view) link(root, dataset);
  for (const related of source.related ?? []) {
    const target = add(
      "view:" + related.semanticView.id,
      related.semanticView.version,
    );
    link(root, target);
    link(target, add("dataset:" + related.dataset.id, related.dataset.version));
  }
  for (const m of metrics) {
    const key = add(
      "metric:" + m.id,
      windows.includes(m.id)
        ? dashboardVersion
        : (view?.version ?? dashboardVersion),
    );
    if (!m.dependencies.length) link(key, root);
    for (const dep of new Set(m.dependencies)) link(key, "metric:" + dep);
  }
  return {
    nodes: Array.from(nodes, ([key, version]) => ({ key, version })),
    edges,
  };
}
