import { createHash, randomUUID } from "node:crypto";
import jsonpatch from "fast-json-patch";
import {
  datasetInputSchema,
  calculationReferences,
  type AssetKind,
  type DraftInput,
  type ReleaseDraft,
  type ReleaseSnapshot,
  type AssetRelease,
  type Dataset,
  type DraftCheck,
  type ServiceScope,
} from "@flash_board/schema";
import type { State } from "./metadata.js";
import { advanceAssetRevisions, revisionOf } from "./asset-audit.js";
import { ApiError, fail } from "./errors.js";
import {
  visibleConnection,
  type StoredServiceCredential,
} from "./service-credentials.js";

export const keyOf = (a: { kind: AssetKind; id: string }) =>
  a.kind + ":" + a.id;
export function asset(state: State, kind: AssetKind, id: string) {
  return (
    kind === "dataset"
      ? state.datasets
      : kind === "semanticView"
        ? (state.semanticViews ?? [])
        : state.dashboards
  ).find((a) => a.id === id);
}
export function snapshot(
  state: State,
  kind: AssetKind,
  id: string,
): ReleaseSnapshot {
  const definition = asset(state, kind, id);
  const version = definition
    ? revisionOf(state, kind, id).version
    : (state.assetRevisions?.find((a) => a.kind === kind && a.id === id)
        ?.version ?? 0);
  return {
    kind,
    id,
    version,
    definition: definition ? structuredClone(definition) : null,
  } as ReleaseSnapshot;
}
export function put(
  state: State,
  value: { kind: AssetKind; id: string; definition: unknown },
) {
  const field =
    value.kind === "dataset"
      ? "datasets"
      : value.kind === "semanticView"
        ? "semanticViews"
        : "dashboards";
  const items = (state[field] ?? []).filter((a) => a.id !== value.id);
  if (value.definition) items.push(structuredClone(value.definition) as never);
  // All callers parse their discriminated resource definitions before this internal graph operation.
  (state[field] as unknown) = items;
}
export function assertVersion(
  state: State,
  ref: { kind: AssetKind; id: string; version: number },
) {
  const current = snapshot(state, ref.kind, ref.id);
  if (current.version !== ref.version)
    throw new ApiError(
      412,
      "REVISION_CONFLICT",
      "An asset or dependency changed. Review changes and create a new preview.",
      { resource: keyOf(ref) },
    );
}
function records(state: State) {
  return [
    ...state.datasets.map((d) => ({
      kind: "dataset" as const,
      id: d.id,
      definition: d,
    })),
    ...(state.semanticViews ?? []).map((v) => ({
      kind: "semanticView" as const,
      id: v.id,
      definition: v,
    })),
    ...state.dashboards.map((d) => ({
      kind: "dashboard" as const,
      id: d.id,
      definition: d,
    })),
  ];
}
function edges(state: State) {
  const links: [string, string][] = [];
  for (const v of state.semanticViews ?? []) {
    links.push(["semanticView:" + v.id, "dataset:" + v.datasetId]);
    for (const r of v.relationships ?? [])
      links.push(["semanticView:" + v.id, "semanticView:" + r.targetViewId]);
  }
  for (const d of state.dashboards)
    for (const c of d.charts) {
      links.push(["dashboard:" + d.id, "dataset:" + c.query.datasetId]);
      if (c.query.semantic)
        links.push([
          "dashboard:" + d.id,
          "semanticView:" + c.query.semantic.viewId,
        ]);
    }
  return links;
}
/** Include dependency and dependent definitions, not just the submitted edits. */
export function component(
  before: State,
  after: State,
  seeds: { kind: AssetKind; id: string }[],
) {
  const keys = new Set(seeds.map(keyOf)),
    links = [...edges(before), ...edges(after)];
  let changed = true;
  while (changed) {
    changed = false;
    for (const [a, b] of links)
      if (keys.has(a) || keys.has(b))
        for (const key of [a, b])
          if (!keys.has(key)) {
            keys.add(key);
            changed = true;
          }
  }
  if (keys.size > 100)
    fail(
      413,
      "RELEASE_GRAPH_TOO_LARGE",
      "Release dependency component exceeds 100 assets",
    );
  const all = new Map(
    [...records(before), ...records(after), ...seeds].map((a) => [
      keyOf(a),
      { kind: a.kind, id: a.id },
    ]),
  );
  if ([...keys].some((k) => !all.has(k)))
    fail(
      400,
      "RELEASE_DEPENDENCY_MISSING",
      "A draft dependency is not present in the bundle or current assets",
    );
  return [...keys].sort().map((k) => all.get(k)!);
}
export function draftOverlay(state: State, input: DraftInput) {
  const next = structuredClone(state),
    now = new Date().toISOString();
  for (const a of input.assets) {
    const existing = asset(state, a.kind, a.id);
    put(next, {
      ...a,
      definition: {
        ...a.definition,
        id: a.id,
        ...(a.kind === "dashboard"
          ? {
              createdAt: (existing as { createdAt?: string })?.createdAt ?? now,
              updatedAt: now,
            }
          : {}),
      },
    });
  }
  return next;
}
export function connectionsFor(
  state: State,
  refs: { kind: AssetKind; id: string }[],
) {
  return [
    ...new Set(
      refs
        .filter((a) => a.kind === "dataset")
        .map((a) => state.datasets.find((d) => d.id === a.id)?.connectionId)
        .filter((id): id is string => !!id),
    ),
  ].sort();
}
export function requireConnections(
  service: StoredServiceCredential | undefined,
  ids: string[],
) {
  if (ids.some((id) => !visibleConnection(service, id)))
    fail(
      403,
      "RESOURCE_FORBIDDEN",
      "Release dependency graph is outside this credential's connection scope",
    );
}
export function requireScopes(
  service: StoredServiceCredential | undefined,
  scopes: ServiceScope[],
) {
  if (service && scopes.some((s) => !service.scopes.includes(s)))
    fail(
      403,
      "INSUFFICIENT_SCOPE",
      "Service credential does not permit this release operation",
    );
}
function connectionDigest(state: State, id: string) {
  const c =
    state.connections.find((c) => c.id === id) ??
    fail(404, "NOT_FOUND", "Release source connection no longer exists");
  return createHash("sha256").update(c.secret).digest("hex");
}
export function makeDraft(
  state: State,
  input: DraftInput,
  service?: StoredServiceCredential,
  prior?: ReleaseDraft,
): ReleaseDraft {
  for (const a of input.assets) {
    assertVersion(state, { ...a, version: a.expectedVersion });
    if (!asset(state, a.kind, a.id) && snapshot(state, a.kind, a.id).version)
      fail(
        409,
        "ASSET_DELETED",
        "Use a new ID for a new asset; drafts do not resurrect deleted IDs",
      );
  }
  const next = draftOverlay(state, input),
    refs = component(state, next, input.assets),
    ids = [
      ...new Set([
        ...connectionsFor(state, refs),
        ...connectionsFor(next, refs),
      ]),
    ];
  requireConnections(service, ids);
  for (const id of ids) connectionDigest(state, id);
  const now = new Date().toISOString();
  return {
    id: prior?.id ?? randomUUID(),
    version: (prior?.version ?? 0) + 1,
    input: structuredClone(input) as ReleaseDraft["input"],
    base: refs.map((a) => {
      const s = snapshot(state, a.kind, a.id);
      return { kind: s.kind, id: s.id, version: s.version };
    }),
    connectionPins: ids.map((id) => ({
      id,
      digest: connectionDigest(state, id),
    })),
    status: "draft",
    createdAt: prior?.createdAt ?? now,
    updatedAt: now,
  };
}
export function assertDraft(
  state: State,
  draft: ReleaseDraft,
  expectedVersion: number,
  service?: StoredServiceCredential,
) {
  if (draft.version !== expectedVersion)
    fail(412, "REVISION_CONFLICT", "Draft changed; reload and compare it");
  if (draft.status !== "draft")
    fail(
      409,
      "DRAFT_PUBLISHED",
      "Published drafts are immutable; create a new draft",
    );
  requireConnections(
    service,
    draft.connectionPins.map((p) => p.id),
  );
  for (const p of draft.connectionPins)
    if (connectionDigest(state, p.id) !== p.digest)
      throw new ApiError(
        409,
        "CONNECTION_CHANGED",
        "Release connection changed. Review the connection and generate a new preview before applying.",
        { resource: "connection:" + p.id },
      );
  for (const pin of draft.base) assertVersion(state, pin);
  // Also check current definitions when source associations changed.
  requireConnections(service, connectionsFor(state, draft.base));
}
export function graphFingerprint(state: State) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        state.connections,
        state.datasets,
        state.semanticViews ?? [],
        state.dashboards,
        state.assetRevisions ?? [],
      ]),
    )
    .digest("hex");
}
export function releaseDiff(
  before: State,
  next: State,
  refs: { kind: AssetKind; id: string }[],
): DraftCheck["assets"] {
  const result = refs.map((ref) => ({
    ...ref,
    operations: jsonpatch.compare(
      asset(before, ref.kind, ref.id) ?? {},
      asset(next, ref.kind, ref.id) ?? {},
    ),
  }));
  if (
    Buffer.byteLength(JSON.stringify(result)) > 1024 * 1024 ||
    result.reduce((n, a) => n + a.operations.length, 0) > 5000
  )
    fail(
      413,
      "DIFF_TOO_LARGE",
      "Narrow the change set or inspect individual definitions",
    );
  return result;
}
export function invalidateDashboards(
  before: State,
  next: State,
  refs: { kind: AssetKind; id: string }[],
) {
  for (const ref of refs)
    if (ref.kind === "dashboard") {
      const d = next.dashboards.find((d) => d.id === ref.id),
        old = before.dashboards.find((d) => d.id === ref.id);
      if (d)
        d.updatedAt = new Date(
          Math.max(Date.now(), old ? Date.parse(old.updatedAt) + 1 : 0),
        ).toISOString();
    }
}
export function makeRelease(
  before: State,
  next: State,
  refs: { kind: AssetKind; id: string }[],
  name: string,
  origin: { draftId: string } | { rollbackOf: string },
): AssetRelease {
  invalidateDashboards(before, next, refs);
  // Reuse the ordinary revision implementation, including tombstones. The request
  // transaction repeats it from the same baseline and captures history/audit once.
  advanceAssetRevisions(before, next);
  return {
    id: randomUUID(),
    name,
    version: 1,
    status: "applied",
    operation: "draftId" in origin ? "publish" : "rollback",
    ...origin,
    before: refs.map((a) => snapshot(before, a.kind, a.id)),
    after: refs.map((a) => snapshot(next, a.kind, a.id)),
    connectionIds: [
      ...new Set([
        ...connectionsFor(before, refs),
        ...connectionsFor(next, refs),
      ]),
    ],
    createdAt: new Date().toISOString(),
  };
}
export function rollbackOverlay(
  state: State,
  release: AssetRelease,
  expectedVersion: number,
  service?: StoredServiceCredential,
) {
  requireConnections(service, [
    ...release.connectionIds,
    ...connectionsFor(state, release.after),
  ]);
  if (release.version !== expectedVersion)
    fail(
      412,
      "REVISION_CONFLICT",
      "Release changed; inspect its current state",
    );
  if (release.status !== "applied")
    fail(
      409,
      "RELEASE_ROLLED_BACK",
      "This release has already been rolled back",
    );
  for (const a of release.after) {
    assertVersion(state, a);
    if (
      JSON.stringify(asset(state, a.kind, a.id) ?? null) !==
      JSON.stringify(a.definition)
    )
      fail(
        412,
        "REVISION_CONFLICT",
        "A released definition changed; rollback cannot overwrite it",
      );
  }
  const next = structuredClone(state);
  for (const a of release.before) put(next, a);
  const refs = component(state, next, release.before);
  if (refs.some((a) => !release.before.some((b) => keyOf(a) === keyOf(b))))
    fail(
      409,
      "RELEASE_DEPENDENCY_CHANGED",
      "New dependents were added after publication; migrate them before rollback",
    );
  return next;
}
export function datasetDefinition(ds: Dataset) {
  const { id: _, fields: __, ...input } = ds;
  return datasetInputSchema.parse(input);
}

// Narrower than the release component: changing one measure does not affect
// every chart on the same dataset. Follow derived metrics on both revisions.
export function metricImpact(
  before: State,
  after: State,
  draft: ReleaseDraft,
): DraftCheck["metricImpact"] {
  const hits = new Map<string, DraftCheck["metricImpact"][number]>();
  for (const edit of draft.input.assets) {
    if (edit.kind !== "semanticView") continue;
    const viewId = edit.id;
    const versions = [before, after].map(
      (s) => s.semanticViews?.find((v) => v.id === viewId)?.metrics ?? [],
    );
    const changed = new Set(
      versions
        .flat()
        .map((m) => m.id)
        .filter(
          (id) =>
            JSON.stringify(versions[0].find((m) => m.id === id)) !==
            JSON.stringify(versions[1].find((m) => m.id === id)),
        ),
    );
    if (!changed.size) continue;
    for (const [i, state] of [before, after].entries()) {
      const affected = new Set(changed);
      let prior = 0;
      while (prior !== affected.size) {
        prior = affected.size;
        for (const m of versions[i]) {
          const parents =
            m.kind === "ratio"
              ? [m.numerator, m.denominator]
              : m.kind === "calculation"
                ? calculationReferences(m)
                : [];
          if ([...parents].some((id) => affected.has(id))) affected.add(m.id);
        }
      }
      for (const board of state.dashboards)
        for (const chart of board.charts) {
          const ref = chart.query.semantic;
          if (ref?.viewId !== viewId) continue;
          for (const metricId of ref.metrics)
            if (affected.has(metricId)) {
              const hit = {
                viewId,
                metricId,
                dashboardId: board.id,
                chartId: chart.id,
              };
              hits.set(JSON.stringify(hit), hit);
            }
        }
    }
  }
  return [...hits.values()];
}
