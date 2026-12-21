import type { QueryRun, QueryRunPage } from "@flash_board/schema";
import { ApiError } from "./errors.js";
import type { ServerConfig } from "./config.js";

export interface RunEntry {
  record: QueryRun;
  owner: string;
  quota: string;
  controller: AbortController;
  admitted: boolean;
  terminal: boolean;
  start: number;
  phaseStart: number;
  phase?: "queued" | "running";
}
type Bucket = { active: number; queued: number; count: number; since: number };
type Waiter = {
  entry: RunEntry;
  grant: () => void;
  deadline: number;
  expire: () => void;
};
const cancelled = () =>
  new ApiError(
    409,
    "QUERY_CANCELLED",
    "Query was cancelled; no result was delivered",
  );

/** One process, bounded queues, no second scheduler or metadata store. */
export class QueryRuntime {
  private records = new Map<string, RunEntry>();
  private buckets = new Map<string, Bucket>();
  private queue: Waiter[] = [];
  private active = 0;
  private readonly totals = {
    completed: 0,
    failed: 0,
    rejected: 0,
    cancelled: 0,
    queueFull: 0,
    queueTimeout: 0,
    rateLimited: 0,
    manual: 0,
    disconnect: 0,
  };
  readonly retentionLimit = 1000;
  constructor(private config: ServerConfig) {}
  begin(
    requestId: string,
    owner: string,
    quota: string,
    actor: QueryRun["actor"],
    controller: AbortController,
  ) {
    const now = performance.now();
    const entry: RunEntry = {
      record: {
        requestId,
        actor,
        status: "accepted",
        receivedAt: new Date().toISOString(),
        queueMs: 0,
        executionMs: 0,
        totalMs: 0,
      },
      owner,
      quota,
      controller,
      admitted: false,
      terminal: false,
      start: now,
      phaseStart: now,
    };
    this.records.set(requestId, entry);
    this.trim();
    return entry;
  }
  private trim() {
    for (const [id, entry] of this.records) {
      if (this.records.size <= this.retentionLimit) break;
      if (entry.terminal) this.records.delete(id);
    }
  }
  private phase(entry: RunEntry, phase?: RunEntry["phase"]) {
    const now = performance.now();
    if (entry.phase === "queued")
      entry.record.queueMs += now - entry.phaseStart;
    if (entry.phase === "running")
      entry.record.executionMs += now - entry.phaseStart;
    entry.phase = phase;
    entry.phaseStart = now;
  }
  snapshot(entry: RunEntry): QueryRun {
    const now = performance.now();
    return {
      ...entry.record,
      queueMs: Math.round(
        entry.record.queueMs +
          (entry.phase === "queued" ? now - entry.phaseStart : 0),
      ),
      executionMs: Math.round(
        entry.record.executionMs +
          (entry.phase === "running" ? now - entry.phaseStart : 0),
      ),
      totalMs: entry.terminal
        ? entry.record.totalMs
        : Math.round(now - entry.start),
    };
  }
  list(owner?: string): QueryRunPage {
    return {
      ...(owner === undefined
        ? {
            summary: {
              ...this.totals,
              active: this.active,
              queued: this.queue.length,
            },
          }
        : {}),
      runs: [...this.records.values()]
        .filter((e) => owner === undefined || e.owner === owner)
        .slice(-100)
        .reverse()
        .map((e) => this.snapshot(e)),
      retentionLimit: this.retentionLimit,
      storage: "process-memory",
    };
  }
  get(id: string, owner?: string) {
    const entry = this.records.get(id);
    if (!entry || (owner !== undefined && entry.owner !== owner))
      throw new ApiError(
        404,
        "NOT_FOUND",
        "Query run not found or no longer retained",
      );
    return entry;
  }
  cancel(entry: RunEntry, reason: "manual" | "disconnect" = "manual") {
    if (!entry.terminal && !entry.controller.signal.aborted) {
      entry.record.cancellationReason = reason;
      entry.record.cancelRequestedAt = new Date().toISOString();
      entry.record.status = "cancelling";
      entry.controller.abort();
    }
    return this.snapshot(entry);
  }
  finish(entry: RunEntry, errorCode?: string) {
    if (entry.terminal) return;
    this.phase(entry);
    entry.terminal = true;
    const wasCancelled = entry.controller.signal.aborted;
    entry.record.status = wasCancelled
      ? "cancelled"
      : errorCode
        ? entry.record.status === "rejected"
          ? "rejected"
          : "failed"
        : "completed";
    entry.record.errorCode = wasCancelled ? "QUERY_CANCELLED" : errorCode;
    this.totals[entry.record.status]++;
    if (wasCancelled && entry.record.cancellationReason)
      this.totals[entry.record.cancellationReason]++;
    else if (entry.record.status === "rejected") {
      if (errorCode === "QUERY_QUEUE_FULL") this.totals.queueFull++;
      if (errorCode === "QUERY_QUEUE_TIMEOUT") this.totals.queueTimeout++;
      if (errorCode === "IDENTITY_QUOTA_EXCEEDED") this.totals.rateLimited++;
    }
    entry.record.completedAt = new Date().toISOString();
    entry.record.totalMs = Math.round(performance.now() - entry.start);
    // Keep a freshly completed long request discoverable by its caller, even
    // when more than a retention window of short requests ran in the meantime.
    this.records.delete(entry.record.requestId);
    this.records.set(entry.record.requestId, entry);
    this.trim();
  }
  private bucket(entry: RunEntry) {
    const now = Date.now();
    if (!this.buckets.has(entry.quota)) {
      if (this.buckets.size >= 10000) {
        for (const [key, b] of this.buckets)
          if (!b.active && !b.queued && now - b.since >= 60000)
            this.buckets.delete(key);
        if (this.buckets.size >= 10000)
          throw new ApiError(
            429,
            "IDENTITY_CAPACITY",
            "Identity capacity is busy; retry later",
          );
      }
      this.buckets.set(entry.quota, {
        active: 0,
        queued: 0,
        count: 0,
        since: now,
      });
    }
    const bucket = this.buckets.get(entry.quota)!;
    if (now - bucket.since >= 60000) {
      bucket.count = 0;
      bucket.since = now;
    }
    return bucket;
  }
  async acquire(entry: RunEntry): Promise<() => void> {
    if (entry.controller.signal.aborted) throw cancelled();
    let bucket: Bucket;
    try {
      bucket = this.bucket(entry);
    } catch (error) {
      entry.record.status = "rejected";
      throw error;
    }
    if (!entry.admitted) {
      if (bucket.count >= this.config.queryRequestsPerMinute) {
        entry.record.status = "rejected";
        throw new ApiError(
          429,
          "IDENTITY_QUOTA_EXCEEDED",
          "Query request quota exhausted; retry after the current minute window",
        );
      }
      bucket.count++;
      entry.admitted = true;
    }
    // A busy event loop may deliver timer callbacks after a release or a
    // new arrival. Reclaim expired queue positions before testing capacity.
    if (this.queue.length) this.pump();
    const available = () =>
      this.active < this.config.queryConcurrency &&
      bucket.active < this.config.queryIdentityConcurrency;
    if (!available()) {
      if (
        this.queue.length >= this.config.queryQueueLimit ||
        bucket.queued >= this.config.queryIdentityQueueLimit
      ) {
        entry.record.status = "rejected";
        throw new ApiError(
          429,
          "QUERY_QUEUE_FULL",
          "Query queue is full; retry later",
        );
      }
      entry.record.status = "queued";
      this.phase(entry, "queued");
      bucket.queued++;
      const deadline = entry.phaseStart + this.config.queryQueueTimeoutMs;
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout>;
        const done = (error?: ApiError) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          entry.controller.signal.removeEventListener("abort", abort);
          this.queue = this.queue.filter((w) => w !== waiter);
          bucket.queued--;
          this.phase(entry);
          error ? reject(error) : resolve();
        };
        const waiter: Waiter = {
          entry,
          grant: () => {
            this.active++;
            bucket.active++;
            done();
          },
          deadline,
          expire: () => {
            entry.record.status = "rejected";
            done(
              new ApiError(
                429,
                "QUERY_QUEUE_TIMEOUT",
                "Query expired while waiting for capacity",
              ),
            );
          },
        };
        const abort = () => {
          done(cancelled());
          this.pump();
        };
        const wake = () => {
          if (settled) return;
          const remaining = deadline - performance.now();
          if (remaining > 0) timer = setTimeout(wake, Math.ceil(remaining));
          else this.pump();
        };
        timer = setTimeout(wake, this.config.queryQueueTimeoutMs);
        this.queue.push(waiter);
        entry.controller.signal.addEventListener("abort", abort, {
          once: true,
        });
        if (entry.controller.signal.aborted) abort();
      });
    } else {
      this.active++;
      bucket.active++;
    }
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.phase(entry);
      this.active--;
      bucket.active--;
      this.pump();
    };
    // A queued grant reserves capacity before its awaiting caller resumes.
    if (entry.controller.signal.aborted) {
      release();
      throw cancelled();
    }
    entry.record.status = "running";
    entry.record.startedAt ??= new Date().toISOString();
    this.phase(entry, "running");
    return release;
  }
  private pump() {
    // done() replaces the array. Walk the original FIFO, including expired
    // waiters behind identities that cannot currently acquire a slot.
    for (const waiter of this.queue) {
      if (performance.now() >= waiter.deadline) {
        waiter.expire();
        continue;
      }
      if (this.active >= this.config.queryConcurrency) continue;
      const b = this.buckets.get(waiter.entry.quota)!;
      if (b.active < this.config.queryIdentityConcurrency) waiter.grant();
    }
  }
}
