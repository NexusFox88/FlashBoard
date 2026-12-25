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
  cancellationReason?: "manual" | "disconnect";
  actor: "administrator" | "service" | "embed";
}
/** Process lifetime counters, with current slot and queue gauges. Admin only. */
export interface QueryRunSummary {
  active: number;
  queued: number;
  completed: number;
  cancelled: number;
  rejected: number;
  failed: number;
  queueFull: number;
  queueTimeout: number;
  rateLimited: number;
  manual: number;
  disconnect: number;
}
export interface QueryRunPage {
  summary?: QueryRunSummary;
  runs: QueryRun[];
  retentionLimit: number;
  storage: "process-memory";
}
