import jsonpatch from "fast-json-patch";
import type {
  AssetKind,
  AssetSnapshot,
  AssetHistory,
  AssetDifference,
} from "@flash_board/schema";
import type { State } from "./metadata.js";
import { revisionOf } from "./asset-audit.js";
import { semanticQueryDatasetIds } from "./data/semantic-lookups.js";
import { fail } from "./errors.js";

export const HISTORY_RETENTION = {
  versionsPerAsset: 20,
  totalEntries: 1000,
  totalBytes: 4 * 1024 * 1024,
} as const;
export type StoredAssetSnapshot = AssetSnapshot & { connectionIds: string[] };

function entity(state: State, kind: AssetKind, id: string) {
  return (
    kind === "dataset"
      ? state.datasets
      : kind === "semanticView"
        ? (state.semanticViews ?? [])
        : state.dashboards
  ).find((item) => item.id === id);
}
function connections(state: State, kind: AssetKind, id: string): string[] {
  const item = entity(state, kind, id);
  if (!item) return [];
  const ids =
    kind === "dataset"
      ? [id]
      : kind === "semanticView"
        ? [(item as import("@flash_board/schema").SemanticView).datasetId]
        : (item as import("@flash_board/schema").Dashboard).charts.flatMap(
            (c) => semanticQueryDatasetIds(c.query, state.semanticViews ?? []),
          );
  return [
    ...new Set(
      ids
        .map((id) => state.datasets.find((d) => d.id === id)?.connectionId)
        .filter((id): id is string => !!id),
    ),
  ].sort();
}

/** Definitions are captured in the metadata transaction, never by an asynchronous event consumer. */
export function captureAssetHistory(before: State, next: State): void {
  let history: StoredAssetSnapshot[] = [...(next.assetHistory ?? [])];
  const at = new Date().toISOString();
  const append = (snapshot: StoredAssetSnapshot) => {
    if (
      !history.some(
        (h) =>
          h.kind === snapshot.kind &&
          h.id === snapshot.id &&
          h.version === snapshot.version,
      )
    )
      history.push(snapshot);
  };
  for (const revision of next.assetRevisions ?? []) {
    const previous = before.assetRevisions?.find(
      (r) => r.kind === revision.kind && r.id === revision.id,
    );
    if (previous?.version === revision.version) continue;
    const old = entity(before, revision.kind, revision.id);
    const current = entity(next, revision.kind, revision.id);
    if (JSON.stringify(old) === JSON.stringify(current)) continue;
    if (old)
      append({
        kind: revision.kind,
        id: revision.id,
        version: previous?.version ?? 1,
        capturedAt: at,
        deleted: false,
        definition: structuredClone(old),
        connectionIds: connections(before, revision.kind, revision.id),
      } as StoredAssetSnapshot);
    append({
      kind: revision.kind,
      id: revision.id,
      version: revision.version,
      capturedAt: at,
      deleted: !current,
      ...(current ? { definition: structuredClone(current) } : {}),
      connectionIds: connections(
        current ? next : before,
        revision.kind,
        revision.id,
      ),
    } as StoredAssetSnapshot);
  }
  const counts = new Map<string, number>();
  let bytes = 2;
  // Retain newest captures deterministically. Oversized entries are omitted,
  // never partially stored; reads explicitly report missing history.
  history = history
    .reverse()
    .filter((item) => {
      const key = item.kind + ":" + item.id;
      const count = counts.get(key) ?? 0;
      const size = Buffer.byteLength(JSON.stringify(item)) + 1;
      if (
        count >= HISTORY_RETENTION.versionsPerAsset ||
        bytes + size > HISTORY_RETENTION.totalBytes
      )
        return false;
      counts.set(key, count + 1);
      bytes += size;
      return true;
    })
    .slice(0, HISTORY_RETENTION.totalEntries)
    .reverse();
  if (history.length || next.assetHistory) next.assetHistory = history;
}

/** Current definitions are readable even when the bounded historical journal is empty. */
export function currentAssetSnapshot(
  state: State,
  kind: AssetKind,
  id: string,
): StoredAssetSnapshot | undefined {
  const revision = revisionOf(state, kind, id);
  const retained = state.assetHistory?.find(
    (h) => h.kind === kind && h.id === id && h.version === revision.version,
  );
  const definition = entity(state, kind, id);
  if (!definition) return retained;
  const currentConnections = connections(state, kind, id);
  // A referenced dataset can move connections without changing this model's
  // definition version. Current reads follow its current scope, not a cached
  // authorization decision from when the definition was captured.
  if (
    retained &&
    JSON.stringify(retained.connectionIds) ===
      JSON.stringify(currentConnections)
  )
    return retained;
  return definition
    ? ({
        kind,
        id,
        version: revision.version,
        deleted: false,
        definition,
        connectionIds: currentConnections,
      } as StoredAssetSnapshot)
    : undefined;
}

function canRead(
  snapshot: StoredAssetSnapshot,
  allowed: (id: string) => boolean,
) {
  return (
    snapshot.connectionIds.length > 0 && snapshot.connectionIds.every(allowed)
  );
}
function requireCurrentScope(
  state: State,
  kind: AssetKind,
  id: string,
  allowed?: (id: string) => boolean,
) {
  const current = currentAssetSnapshot(state, kind, id);
  if (allowed && (!current || !canRead(current, allowed)))
    fail(
      403,
      "RESOURCE_FORBIDDEN",
      "Service credential does not permit this asset history",
    );
  return current;
}
export function assetHistory(
  state: State,
  kind: AssetKind,
  id: string,
  allowed?: (id: string) => boolean,
): AssetHistory {
  const current = requireCurrentScope(state, kind, id, allowed);
  const revision = revisionOf(state, kind, id);
  const retained = (state.assetHistory ?? []).filter(
    (h) => h.kind === kind && h.id === id && (!allowed || canRead(h, allowed)),
  );
  if (current && !retained.some((h) => h.version === current.version))
    retained.push(current);
  return {
    kind,
    id,
    currentVersion: revision.version,
    entries: retained
      .sort((a, b) => b.version - a.version)
      .map(({ definition: _, connectionIds: __, ...summary }) => summary),
    historyTruncated: retained.length !== revision.version,
    retention: HISTORY_RETENTION,
  };
}
export function assetSnapshot(
  state: State,
  kind: AssetKind,
  id: string,
  version: number,
  allowed?: (id: string) => boolean,
): AssetSnapshot {
  const current = requireCurrentScope(state, kind, id, allowed);
  const selected =
    (current?.version === version
      ? current
      : state.assetHistory?.find(
          (h) => h.kind === kind && h.id === id && h.version === version,
        )) ??
    fail(
      404,
      "VERSION_NOT_RETAINED",
      "This asset version is unavailable or outside the permitted history",
    );
  if (allowed && !canRead(selected, allowed))
    fail(
      404,
      "VERSION_NOT_RETAINED",
      "This asset version is unavailable or outside the permitted history",
    );
  const { connectionIds: _, ...snapshot } = selected;
  return structuredClone(snapshot);
}
export function assetDifference(
  state: State,
  kind: AssetKind,
  id: string,
  from: number,
  to: number,
  allowed?: (id: string) => boolean,
): AssetDifference {
  const left = assetSnapshot(state, kind, id, from, allowed),
    right = assetSnapshot(state, kind, id, to, allowed);
  // Deleted assets compare as empty definitions; patches are review output,
  // never accepted as commands or applied to stored metadata.
  const operations = jsonpatch.compare(
    left.definition ?? {},
    right.definition ?? {},
  );
  if (
    operations.length > 2000 ||
    Buffer.byteLength(JSON.stringify(operations)) > 1024 * 1024
  )
    fail(
      413,
      "DIFF_TOO_LARGE",
      "Read individual retained definitions to review this change",
    );
  return {
    kind,
    id,
    from,
    to,
    operations: operations as AssetDifference["operations"],
  };
}
