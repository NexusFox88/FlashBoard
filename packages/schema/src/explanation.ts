import type { ChartDrill, Filter } from "./index.js";

/** Public chart metadata; never contains SQL, credentials or signed policy values. */
export type ChartExplanation = {
  lineage?: PointLineage;
  source: {
    dataset: { id: string; name: string; version: number };
    kind: "table" | "joined" | "sql";
    semanticView?: { id: string; name: string; version: number };
    related?: {
      relationshipId: string;
      dataset: { id: string; name: string; version: number };
      semanticView: { id: string; name: string; version: number };
      columns: { field: string; as: string }[];
    }[];
    lineage: "registered-dataset";
  };
  metrics: {
    id: string;
    label: string;
    description?: string;
    formula: string;
    selected: boolean;
    conditional: boolean;
    dependencies: string[];
  }[];
  selection: {
    filters: Filter[];
    drill?: ChartDrill;
    fixedConditions: boolean;
  };
  output: "aggregate" | "source_rows";
  execution: {
    requestId: string;
    startedAt: string;
    completedAt: string;
    durationMs: number;
    dataUpdatedAt: null;
    replay?: "available" | "unavailable" | "exact";
  };
  page: { offset: number; limit: number; returned: number; truncated: boolean };
};

export type PointLineage = {
  nodes: { key: string; version: number }[];
  edges: { from: string; to: string }[];
};

/** Model-level author template. Excludes SQL, bound values, source paths and result rows. */
export type ChartTrace = {
  requestId: string;
  dashboardId: string;
  dashboardVersion: number;
  chartId: string;
  connectionId: string;
  source: ChartExplanation["source"];
  release: { id: string; operation: "publish" | "rollback" } | null;
  template: {
    metrics: Pick<
      ChartExplanation["metrics"][number],
      "id" | "formula" | "conditional" | "dependencies" | "selected"
    >[];
    dimensions: string[];
    comparison: boolean;
    statements: { fingerprint: string; parameterCount: number }[];
  };
  execution: NonNullable<import("./index.js").QueryResult["execution"]>;
};
