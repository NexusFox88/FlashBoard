import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { State } from "./metadata.js";
import { ApiError, fail } from "./errors.js";
import type {
  AssetKind,
  AssetRevision,
  AuditAction,
  AuditActor,
  AuditEvent,
  AuditPage,
} from "@flash_board/schema";
export const AUDIT_RETENTION = 1000;
export interface AuditContext {
  requestId: string;
  actor: AuditActor;
}
export function newAuditContext(): AuditContext {
  return { requestId: randomUUID(), actor: { kind: "unknown" } };
}
export function revisionOf(
  state: State,
  kind: AssetKind,
  id: string,
): AssetRevision {
  const revision = state.assetRevisions?.find(
    (r) => r.kind === kind && r.id === id,
  );
  if (revision) return revision;
  const entity = (
    kind === "semanticView"
      ? (state.semanticViews ?? [])
      : kind === "dataset"
        ? state.datasets
        : state.dashboards
  ).find((e) => e.id === id);
  if (!entity) return fail(404, "NOT_FOUND", "Asset not found");
  // Imported assets have a baseline version; no invented creation timestamp.
  return { kind, id, version: 1, deleted: false };
}
export function assertAssetVersion(
  state: State,
  kind: AssetKind,
  id: string,
  header: string | string[] | undefined,
) {
  if (header === undefined)
    fail(
      428,
      "PRECONDITION_REQUIRED",
      "Read the asset version and supply If-Match before updating; never retry a conflict unconditionally",
    );
  if (typeof header !== "string" || !/^"v[1-9][0-9]*"$/.test(header))
    fail(
      400,
      "INVALID_REVISION",
      "Use the quoted asset ETag returned by the asset endpoint",
    );
  const current = revisionOf(state, kind, id);
  if (header !== `"v${current.version}"`)
    throw new ApiError(
      412,
      "REVISION_CONFLICT",
      "Asset changed; reload and merge changes before retrying",
      { currentVersion: current.version },
    );
}
export function advanceAssetRevisions(
  before: State,
  next: State,
): NonNullable<AuditEvent["changes"]> {
  const changes: NonNullable<AuditEvent["changes"]> = [];
  const at = new Date().toISOString();
  for (const kind of ["dataset", "dashboard", "semanticView"] as const) {
    const old =
      kind === "semanticView"
        ? (before.semanticViews ?? [])
        : kind === "dataset"
          ? before.datasets
          : before.dashboards;
    const updated =
      kind === "semanticView"
        ? (next.semanticViews ?? [])
        : kind === "dataset"
          ? next.datasets
          : next.dashboards;
    const oldMap = new Map(old.map((x) => [x.id, x]));
    const newMap = new Map(updated.map((x) => [x.id, x]));
    for (const id of new Set([...oldMap.keys(), ...newMap.keys()])) {
      if (JSON.stringify(oldMap.get(id)) === JSON.stringify(newMap.get(id)))
        continue;
      const prior = before.assetRevisions?.find(
        (r) => r.kind === kind && r.id === id,
      );
      const version = (prior?.version ?? (oldMap.has(id) ? 1 : 0)) + 1;
      if (!Number.isSafeInteger(version))
        fail(409, "REVISION_LIMIT", "Asset revision limit reached");
      const revision = {
        kind,
        id,
        version,
        updatedAt: at,
        deleted: !newMap.has(id),
      };
      const list = (next.assetRevisions ??= []);
      const index = list.findIndex((r) => r.kind === kind && r.id === id);
      if (index < 0) list.push(revision);
      else list[index] = revision;
      changes.push({
        kind,
        ...(z.string().uuid().safeParse(id).success ? { id } : {}),
        version,
        deleted: revision.deleted,
      });
    }
  }
  return changes;
}
export function appendAudit(
  state: State,
  context: AuditContext,
  action: AuditAction,
  outcome: AuditEvent["outcome"],
  changes?: AuditEvent["changes"],
  target?: AuditEvent["target"],
) {
  const journal = (state.audit ??= { nextSequence: 1, events: [] });
  if (journal.nextSequence >= Number.MAX_SAFE_INTEGER)
    fail(503, "AUDIT_UNAVAILABLE", "Audit sequence exhausted");
  journal.events.push({
    sequence: journal.nextSequence++,
    requestId: context.requestId,
    actor: context.actor,
    at: new Date().toISOString(),
    action,
    outcome,
    ...(changes?.length ? { changes } : {}),
    ...(target && z.string().uuid().safeParse(target.id).success
      ? { target }
      : {}),
  });
  if (journal.events.length > AUDIT_RETENTION)
    journal.events.splice(0, journal.events.length - AUDIT_RETENTION);
}

export function mutationTarget(
  before: State,
  next: State,
  action: AuditAction,
): AuditEvent["target"] {
  const kind = action.split(".")[0];
  if (kind === "draft" || kind === "release") {
    const previous =
      kind === "draft" ? (before.drafts ?? []) : (before.releases ?? []);
    const current =
      kind === "draft" ? (next.drafts ?? []) : (next.releases ?? []);
    const changed =
      current.find(
        (x) =>
          !previous.some(
            (y) => y.id === x.id && JSON.stringify(y) === JSON.stringify(x),
          ),
      ) ?? previous.find((x) => !current.some((y) => y.id === x.id));
    return changed ? { kind, id: changed.id } : undefined;
  }
  const field =
    kind === "semanticView"
      ? "semanticViews"
      : kind === "connection"
        ? "connections"
        : kind === "dataset"
          ? "datasets"
          : kind === "credential"
            ? "serviceCredentials"
            : "dashboards";
  const previous = new Map((before[field] ?? []).map((x) => [x.id, x]));
  const current = new Map((next[field] ?? []).map((x) => [x.id, x]));
  const id = [...new Set([...previous.keys(), ...current.keys()])].find(
    (id) =>
      JSON.stringify(previous.get(id)) !== JSON.stringify(current.get(id)),
  );
  return id && z.string().uuid().safeParse(id).success
    ? {
        kind:
          kind === "credential"
            ? "serviceCredential"
            : kind === "embed"
              ? "dashboard"
              : (kind as
                  | "connection"
                  | "dataset"
                  | "dashboard"
                  | "semanticView"),
        id,
      }
    : undefined;
}
export function auditPage(
  state: State,
  after: number,
  limit: number,
): AuditPage {
  const journal = state.audit ?? { nextSequence: 1, events: [] };
  const oldestSequence = journal.events[0]?.sequence ?? journal.nextSequence;
  const events = journal.events
    .filter((e) => e.sequence > after)
    .slice(0, limit);
  return {
    events,
    nextCursor: events.at(-1)?.sequence ?? after,
    oldestSequence,
    historyTruncated: after < oldestSequence - 1,
    retentionLimit: AUDIT_RETENTION,
  };
}
export function mutationAction(method: string, path: string): AuditAction {
  if (method === "POST" && /^\/api\/drafts\/[^/]+\/publish$/.test(path))
    return "release.publish";
  if (method === "POST" && /^\/api\/releases\/[^/]+\/rollback$/.test(path))
    return "release.rollback";
  if (/^\/api\/drafts(?:\/[^/]+)?$/.test(path))
    return method === "POST"
      ? "draft.create"
      : method === "PUT"
        ? "draft.update"
        : "draft.delete";
  if (/^\/api\/service-credentials(?:\/[^/]+)?$/.test(path))
    return method === "POST" ? "credential.create" : "credential.revoke";
  if (/^\/api\/dashboards\/[^/]+\/embed\/revoke$/.test(path))
    return "embed.revoke";
  const match =
    /^\/api\/(connections|datasets|dashboards|semantic-views)(?:\/[^/]+)?$/.exec(
      path,
    );
  if (!match || !["POST", "PUT", "DELETE"].includes(method))
    return fail(
      500,
      "AUDIT_UNAVAILABLE",
      "Mutation has no audit classification",
    );
  const kind = {
    "semantic-views": "semanticView",
    connections: "connection",
    datasets: "dataset",
    dashboards: "dashboard",
  }[match[1]!]!;
  return `${kind}.${method === "POST" ? "create" : method === "PUT" ? "update" : "delete"}` as AuditAction;
}
