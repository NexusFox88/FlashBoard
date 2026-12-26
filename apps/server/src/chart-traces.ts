import { createHmac, randomBytes } from "node:crypto";
import type { ChartTrace, QueryResult, AssetKind } from "@flash_board/schema";
import { revisionOf } from "./asset-audit.js";
import { pointLineage } from "./chart-explanation.js";
import { snapshot } from "./release-protection.js";
import type { State } from "./metadata.js";
import { fail } from "./errors.js";
import { authorTrace, type AuthorTrace } from "./data/author-diagnostics.js";

type Entry = {
  expires: number;
  owner: string;
  selection: string;
  result?: string;
  image?: string;
  trace: ChartTrace;
};
function image(credential: string) {
  try {
    return snapshot(credential);
  } catch {
    return undefined;
  }
}
function current(state: State, trace: ChartTrace) {
  const { dataset, semanticView: view, related = [] } = trace.source;
  const same = (kind: AssetKind, id: string, version: number) => {
    const rev = revisionOf(state, kind, id);
    return !rev.deleted && rev.version === version;
  };
  return (
    same("dashboard", trace.dashboardId, trace.dashboardVersion) &&
    same("dataset", dataset.id, dataset.version) &&
    (!view || same("semanticView", view.id, view.version)) &&
    related.every(
      (r) =>
        same("dataset", r.dataset.id, r.dataset.version) &&
        same("semanticView", r.semanticView.id, r.semanticView.version),
    )
  );
}

/** Per-process, bounded. Never retain inputs, result rows, tokens or SQL text.
 * Only the original caller can supply the inputs again, through chart authorization. */
export class ChartTraces {
  private entries = new Map<string, Entry>();
  private key = randomBytes(32);
  private hash(value: unknown) {
    return createHmac("sha256", this.key)
      .update(JSON.stringify(value))
      .digest("hex");
  }
  private get(id: string) {
    const entry = this.entries.get(id);
    if (!entry || entry.expires <= Date.now()) {
      this.entries.delete(id);
      return fail(
        404,
        "TRACE_EXPIRED",
        "Chart reference unavailable. Refresh the chart.",
      );
    }
    return entry;
  }
  read(id: string, authorize: (connectionId: string) => unknown) {
    const { trace } = this.get(id);
    authorize(trace.connectionId);
    return trace;
  }
  async run(
    ctx: {
      state: () => State;
      dashboardId: string;
      chartId: string;
      dimensions: string[];
      owner: string;
      connectionId: string;
      credential: () => string;
      selection: unknown;
      replayOf?: string;
      preview: boolean;
    },
    execute: () => Promise<QueryResult>,
  ) {
    const { dashboardId, chartId, owner, connectionId, replayOf } = ctx;
    const state = ctx.state();
    const dashboardVersion = revisionOf(
      state,
      "dashboard",
      dashboardId,
    ).version;
    const prior = replayOf ? this.get(replayOf) : undefined;
    const selection = this.hash(ctx.selection);
    if (prior) {
      if (
        prior.owner !== owner ||
        prior.trace.dashboardId !== dashboardId ||
        prior.trace.chartId !== chartId
      )
        return fail(
          403,
          "FORBIDDEN",
          "This reference is outside the current session.",
        );
      if (
        !current(state, prior.trace) ||
        prior.trace.connectionId !== connectionId
      )
        return fail(
          409,
          "DEFINITION_CHANGED",
          "Original definition is no longer active.",
        );
      if (selection !== prior.selection)
        return fail(409, "SELECTION_CHANGED", "Use the original selection.");
    }
    const before = ctx.preview ? undefined : image(ctx.credential());
    if (prior) {
      if (!before || !prior.image)
        return fail(
          409,
          "SNAPSHOT_UNAVAILABLE",
          "No verifiable source snapshot.",
        );
      if (before !== prior.image)
        return fail(409, "SNAPSHOT_CHANGED", "Source snapshot changed.");
    }
    const statements: ChartTrace["template"]["statements"] = [];
    const capture: AuthorTrace = {
      statements: [],
      fingerprintOnly: (text, parameterCount) => {
        if (statements.length < 8)
          statements.push({ fingerprint: this.hash(text), parameterCount });
      },
    };
    const data = await authorTrace.run(capture, execute);
    const info = data.explanation;
    if (!info || !data.execution) return data;
    const { source, metrics, execution } = info;
    info.lineage = pointLineage(
      source,
      metrics,
      dashboardVersion,
      (data.windowMetrics ?? []).map((w) => w.as),
    );
    execution.replay = "unavailable";
    if (ctx.preview) return data;
    const model = source.semanticView ?? source.dataset;
    const kind = source.semanticView ? "semanticView" : "dataset";
    const release = state.releases
      ?.slice()
      .reverse()
      .find(
        (r) =>
          r.after.some(
            (a) =>
              a.kind === kind &&
              a.id === model.id &&
              a.version === model.version,
          ) &&
          !r.before.some(
            (a) =>
              a.kind === kind &&
              a.id === model.id &&
              a.version === model.version,
          ),
      );
    const trace: ChartTrace = {
      requestId: execution.requestId,
      dashboardId,
      dashboardVersion,
      chartId,
      connectionId,
      source,
      release: release
        ? { id: release.id, operation: release.operation }
        : null,
      template: {
        dimensions: ctx.dimensions,
        comparison: !!data.comparison,
        metrics: metrics.map(
          ({ id, formula, dependencies, conditional, selected }) => ({
            id,
            formula,
            dependencies,
            conditional,
            selected,
          }),
        ),
        statements,
      },
      execution: data.execution,
    };
    const stable =
      before &&
      before === image(ctx.credential()) &&
      current(ctx.state(), trace);
    const result = stable
      ? this.hash([
          data.columns,
          data.rows,
          data.truncated,
          data.timeRange,
          data.timeRanges,
          data.comparison,
        ])
      : undefined;
    if (prior && (!stable || result !== prior.result))
      return fail(409, "REPLAY_MISMATCH", "Result or resolved period changed.");
    if (Buffer.byteLength(JSON.stringify(trace)) <= 32768) {
      if (this.entries.size >= 256)
        this.entries.delete(this.entries.keys().next().value!);
      this.entries.set(trace.requestId, {
        owner,
        trace,
        selection,
        result,
        image: stable ? before : undefined,
        expires: Date.now() + 900000,
      });
      if (stable) execution.replay = prior ? "exact" : "available";
    }
    return data;
  }
}
