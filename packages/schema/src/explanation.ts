import type { ChartDrill, Filter } from "./index.js";

/** Public chart metadata; never contains SQL, credentials or signed policy values. */
export type ChartExplanation = {
  source: {
    dataset: { id: string; name: string; version: number };
    kind: "table" | "joined" | "sql";
    semanticView?: { id: string; name: string; version: number };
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
  };
  page: { offset: number; limit: number; returned: number; truncated: boolean };
};
