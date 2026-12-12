/** Bounded, process-local diagnostics. Contains no query text, values or credentials. */
export interface QueryExecution {
  requestId: string;
  queueMs: number;
  executionMs: number;
  totalMs: number;
}
export interface QueryRun extends QueryExecution {
  status:
    | "accepted"
    | "queued"
    | "running"
    | "cancelling"
    | "completed"
    | "failed"
    | "cancelled"
    | "rejected";
  receivedAt: string;
  startedAt?: string;
  completedAt?: string;
  errorCode?: string;
  cancelRequestedAt?: string;
  actor: "administrator" | "service" | "embed";
}
export interface QueryRunPage {
  runs: QueryRun[];
  retentionLimit: number;
  storage: "process-memory";
}
