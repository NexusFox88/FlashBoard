export type Source = "ai-sdk" | "openai" | "anthropic" | "litellm";
export type Counts = { input: number; output: number };
export declare function normalizeUsage(source: Source, event: unknown): Counts;
interface Storage {
  query(
    sql: string,
    values?: (string | number)[],
  ): Promise<{ rowCount: number | null; rows: unknown[] }>;
}
export declare function createUsageTracker(options: { storage: Storage }): {
  init(): Promise<void>;
  record(event: {
    workspaceId: string;
    requestId: string;
    model: string;
    source?: Source;
    usage: unknown;
  }): Promise<Counts & { inserted: boolean }>;
  rows(
    workspaceId: string,
  ): Promise<(Counts & { id: string; model: string; day: string })[]>;
};
