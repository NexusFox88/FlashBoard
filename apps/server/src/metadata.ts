import { z } from "zod";
import {
  semanticViewRecordSchema,
  validateSemanticView,
  validateSemanticRelationships,
  resolveSemanticQuery,
  applyDateFilters,
  dashboardFilterBindings,
  validateChartDrill,
  dashboardInputSchema,
  datasetRecordSchema,
  sqlParameterAccepts,
  queryOutputFields,
  expressionFilters,
  type Dashboard,
  serviceScopeSchema,
  assetRevisionSchema,
  auditJournalSchema,
  draftRecordSchema,
  releaseRecordSchema,
} from "@flash_board/schema";
import { semanticQueryContext } from "./data/semantic-lookups.js";
import { embedSessionRecordSchema } from "./embed-sessions.js";
export const CURRENT_METADATA_VERSION = 26 as const;
/** Zero identifies the original unversioned JSON format, never an explicit version:0 file. */
export function metadataVersion(
  value: unknown,
):
  | 0
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18
  | 19
  | 20
  | 21
  | 22
  | 23
  | 24
  | 25
  | typeof CURRENT_METADATA_VERSION {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid metadata envelope");
  if (!Object.hasOwn(value, "schemaVersion")) return 0;
  const version = (value as { schemaVersion: unknown }).schemaVersion;
  if (
    version !== 1 &&
    version !== 2 &&
    version !== 3 &&
    version !== 4 &&
    version !== 5 &&
    version !== 6 &&
    version !== 7 &&
    version !== 8 &&
    version !== 9 &&
    version !== 10 &&
    version !== 11 &&
    version !== 12 &&
    version !== 13 &&
    version !== 14 &&
    version !== 15 &&
    version !== 16 &&
    version !== 17 &&
    version !== 18 &&
    version !== 19 &&
    version !== 20 &&
    version !== 21 &&
    version !== 22 &&
    version !== 23 &&
    version !== 24 &&
    version !== 25 &&
    version !== CURRENT_METADATA_VERSION
  )
    throw new Error("Unsupported metadata version");
  return version;
}
const id = z.string().min(1).max(128);
const connection = z
  .object({
    id,
    name: z.string().min(1).max(200),
    secret: z
      .string()
      .regex(/^[A-Za-z0-9+/]+={0,2}$/)
      .refine((v) => Buffer.from(v, "base64").length > 28),
  })
  .strict();
const dataset = datasetRecordSchema;
const storedDashboard = z.unknown().transform((value, ctx) => {
  try {
    const {
      id: dashboardId,
      createdAt,
      updatedAt,
      ...definition
    } = value as Record<string, unknown>;
    const metadata = z
      .object({
        id,
        createdAt: z.string().datetime(),
        updatedAt: z.string().datetime(),
      })
      .parse({ id: dashboardId, createdAt, updatedAt });
    return {
      ...dashboardInputSchema.parse(definition),
      ...metadata,
    } as Dashboard;
  } catch {
    ctx.addIssue({ code: "custom", message: "Invalid stored dashboard" });
    return z.NEVER;
  }
});
const snapshotFields = {
  id,
  version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  capturedAt: z.string().datetime().optional(),
  deleted: z.boolean(),
  connectionIds: z.array(id).min(1).max(100),
};
const snapshotSchema = z
  .discriminatedUnion("kind", [
    z
      .object({
        ...snapshotFields,
        kind: z.literal("dataset"),
        definition: datasetRecordSchema.optional(),
      })
      .strict(),
    z
      .object({
        ...snapshotFields,
        kind: z.literal("semanticView"),
        definition: semanticViewRecordSchema.optional(),
      })
      .strict(),
    z
      .object({
        ...snapshotFields,
        kind: z.literal("dashboard"),
        definition: storedDashboard.optional(),
      })
      .strict(),
  ])
  .superRefine((snapshot, ctx) => {
    if (
      snapshot.deleted === !!snapshot.definition ||
      (snapshot.definition && snapshot.definition.id !== snapshot.id) ||
      new Set(snapshot.connectionIds).size !== snapshot.connectionIds.length ||
      (snapshot.kind === "dataset" &&
        snapshot.definition &&
        (snapshot.connectionIds.length !== 1 ||
          snapshot.connectionIds[0] !== snapshot.definition.connectionId))
    )
      ctx.addIssue({ code: "custom", message: "Invalid asset snapshot" });
  });
const stateSchema = z
  .object({
    schemaVersion: z.literal(CURRENT_METADATA_VERSION),
    embedSessions: z.array(embedSessionRecordSchema).max(10000).optional(),
    connections: z.array(connection),
    datasets: z.array(dataset),
    semanticViews: z.array(semanticViewRecordSchema).max(10000).optional(),
    dashboards: z.array(storedDashboard),
    assetRevisions: z.array(assetRevisionSchema).optional(),
    assetHistory: z.array(snapshotSchema).max(1000).optional(),
    drafts: z.array(draftRecordSchema).max(100).optional(),
    releases: z.array(releaseRecordSchema).max(100).optional(),
    audit: auditJournalSchema.optional(),
    serviceCredentials: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            name: z.string().min(1).max(200),
            scopes: z.array(serviceScopeSchema).min(1).max(11),
            connectionIds: z.union([
              z.literal("*"),
              z.array(id).min(1).max(100),
            ]),
            createdAt: z.string().datetime(),
            expiresAt: z.string().datetime(),
            revokedAt: z.string().datetime().optional(),
            tokenHash: z.string().regex(/^[a-f0-9]{64}$/),
          })
          .strict(),
      )
      .max(1000)
      .optional(),
  })
  .strict();
export type State = Omit<z.infer<typeof stateSchema>, "schemaVersion"> & {
  schemaVersion: typeof CURRENT_METADATA_VERSION;
};
export function parseMetadata(value: unknown): State {
  try {
    const version = metadataVersion(value);
    if (version < 26 && Object.hasOwn(value as object, "embedSessions"))
      throw new Error("Revocable embed sessions require metadata version 26");
    if (
      version < 25 &&
      (Object.hasOwn(value as object, "drafts") ||
        Object.hasOwn(value as object, "releases") ||
        (value as State).serviceCredentials?.some((c) =>
          c.scopes.some((s) => s.startsWith("releases:")),
        ) ||
        (value as State).audit?.events.some(
          (e) =>
            e.action.startsWith("draft.") || e.action.startsWith("release."),
        ))
    )
      throw new Error("Releases require metadata version 25");
    if (version < 24 && Object.hasOwn(value as object, "assetHistory"))
      throw new Error("Asset definition history requires metadata version 24");
    if (
      version < 10 &&
      (value as { dashboards?: Dashboard[] }).dashboards?.some((d) =>
        d.charts?.some((c) => c.query && Object.hasOwn(c.query, "timeRange")),
      )
    )
      throw new Error("Date ranges require metadata version 10");
    if (
      version < 11 &&
      (value as { dashboards?: Dashboard[] }).dashboards?.some(
        (d) =>
          Object.hasOwn(d, "dateFilters") ||
          d.charts?.some(
            (c) => c.query && Object.hasOwn(c.query, "timeRanges"),
          ),
      )
    )
      throw new Error("Date controls require metadata version 11");
    if (
      version < 12 &&
      (value as { dashboards?: Dashboard[] }).dashboards?.some((d) => {
        const ranges = [
          ...(d.charts ?? []).flatMap((c) => [
            c.query?.timeRange?.range,
            ...(c.query?.timeRanges ?? []).map((r) => r.range),
          ]),
          ...(d.dateFilters ?? []).flatMap((f) => [
            f.defaultRange,
            ...(f.presets ?? []).map((p) => p.range),
          ]),
        ];
        return ranges.some(
          (r) => r && !["absolute", "relative"].includes(r.kind),
        );
      })
    )
      throw new Error(
        "Current, rolling and instant ranges require metadata version 12",
      );
    if (
      version < 13 &&
      (value as { dashboards?: Dashboard[] }).dashboards?.some((d) =>
        d.charts?.some((c) => c.query && Object.hasOwn(c.query, "comparison")),
      )
    )
      throw new Error("Period comparisons require metadata version 13");
    if (
      version < 14 &&
      (value as { dashboards?: Dashboard[] }).dashboards?.some((d) =>
        d.charts?.some(
          (c) =>
            c.query?.comparison &&
            Object.hasOwn(c.query.comparison, "timeAlignment"),
        ),
      )
    )
      throw new Error("Comparison series require metadata version 14");
    if (
      version < 15 &&
      (value as { dashboards?: Dashboard[] }).dashboards?.some((d) =>
        d.charts?.some((c) => c.query && Object.hasOwn(c.query, "timeSeries")),
      )
    )
      throw new Error("Calendar fill requires metadata version 15");
    if (
      version < 16 &&
      (value as { dashboards?: Dashboard[] }).dashboards?.some((d) =>
        d.charts?.some(
          (c) => c.query && Object.hasOwn(c.query, "windowMetrics"),
        ),
      )
    )
      throw new Error("Window metrics require metadata version 16");
    if (
      version < 17 &&
      (value as { dashboards?: Dashboard[] }).dashboards?.some((d) =>
        d.dateFilters?.some((f) => Object.hasOwn(f, "comparison")),
      )
    )
      throw new Error("Comparison controls require metadata version 17");
    if (
      version < 18 &&
      (value as { dashboards?: Dashboard[] }).dashboards?.some((d) =>
        d.filters?.some((f) => Object.hasOwn(f, "targets")),
      )
    )
      throw new Error("Dimension mappings require metadata version 18");
    if (
      version < 19 &&
      (value as { dashboards?: Dashboard[] }).dashboards?.some((d) =>
        d.charts?.some((c) => Object.hasOwn(c, "drilldown")),
      )
    )
      throw new Error("Drill definitions require metadata version 19");
    if (
      version < 20 &&
      (value as { dashboards?: Dashboard[] }).dashboards?.some((d) =>
        d.charts?.some((c) => c.drilldown?.time),
      )
    )
      throw new Error("Time drill definitions require metadata version 20");
    if (
      version < 21 &&
      (value as { dashboards?: Dashboard[] }).dashboards?.some((d) =>
        d.charts?.some((c) => Object.hasOwn(c, "showExplanation")),
      )
    )
      throw new Error("Chart explanations require metadata version 21");
    // Older formats never contained joins. Do not reinterpret an unversioned/v1
    // extension as a new relationship; owners must register it explicitly.
    const historical = value as { datasets?: unknown };
    if (
      version < 2 &&
      Array.isArray(historical.datasets) &&
      historical.datasets.some(
        (d) => d && typeof d === "object" && Object.hasOwn(d, "joins"),
      )
    )
      throw new Error("Joins require metadata version 2");
    if (version < 3 && Object.hasOwn(value as object, "serviceCredentials"))
      throw new Error("Service credentials require metadata version 3");
    if (
      version < 4 &&
      (Object.hasOwn(value as object, "assetRevisions") ||
        Object.hasOwn(value as object, "audit"))
    )
      throw new Error("Revisions and audit require metadata version 4");
    if (
      version < 5 &&
      Array.isArray(historical.datasets) &&
      historical.datasets.some(
        (d) => d && typeof d === "object" && Object.hasOwn(d, "sql"),
      )
    )
      throw new Error("SQL datasets require metadata version 5");
    if (
      version < 6 &&
      (Object.hasOwn(value as object, "semanticViews") ||
        (value as { dashboards?: Dashboard[] }).dashboards?.some((d) =>
          d.charts?.some((c) => c.query?.semantic),
        ))
    )
      throw new Error("Semantic views require metadata version 6");
    if (
      version < 6 &&
      ((value as { assetRevisions?: { kind: string }[] }).assetRevisions?.some(
        (r) => r.kind === "semanticView",
      ) ||
        (
          value as {
            audit?: {
              events?: {
                action: string;
                target?: { kind: string };
                changes?: { kind: string }[];
              }[];
            };
          }
        ).audit?.events?.some(
          (e) =>
            e.action?.startsWith("semanticView.") ||
            e.target?.kind === "semanticView" ||
            e.changes?.some((c) => c.kind === "semanticView"),
        ))
    )
      throw new Error("Semantic assets require metadata version 6");
    if (version < 7) {
      const legacy = value as {
        dashboards?: Dashboard[];
        semanticViews?: import("@flash_board/schema").SemanticView[];
      };
      if (
        legacy.dashboards?.some((d) =>
          d.charts?.some(
            (c) => c.query && Object.hasOwn(c.query, "calculations"),
          ),
        ) ||
        legacy.semanticViews?.some((v) =>
          v.metrics?.some(
            (m) =>
              m.kind === "calculation" ||
              (m.kind === "ratio" &&
                [m.numerator, m.denominator].some(
                  (id) =>
                    v.metrics.find((candidate) => candidate.id === id)?.kind !==
                    "aggregate",
                )),
          ),
        )
      )
        throw new Error("Calculated metrics require metadata version 7");
    }
    if (version < 8) {
      const legacy = value as {
        dashboards?: Dashboard[];
        semanticViews?: import("@flash_board/schema").SemanticView[];
      };
      if (
        legacy.dashboards?.some((d) =>
          d.charts?.some((c) =>
            c.query?.timeDimensions?.some((t) => Object.hasOwn(t, "timezone")),
          ),
        ) ||
        legacy.semanticViews?.some((v) => v.time && v.time.timezone !== "UTC")
      )
        throw new Error("Reporting timezones require metadata version 8");
    }
    if (version < 9) {
      const legacy = value as {
        dashboards?: Dashboard[];
        semanticViews?: import("@flash_board/schema").SemanticView[];
      };
      if (
        legacy.dashboards?.some((d) =>
          d.charts?.some((c) =>
            c.query?.timeDimensions?.some((t) => Object.hasOwn(t, "weekStart")),
          ),
        ) ||
        legacy.semanticViews?.some(
          (v) => v.time && Object.hasOwn(v.time, "weekStart"),
        )
      )
        throw new Error("Configurable week starts require metadata version 9");
    }
    if (
      version < 22 &&
      (
        value as {
          semanticViews?: import("@flash_board/schema").SemanticView[];
        }
      ).semanticViews?.some((v) => v.grain && Object.hasOwn(v.grain, "enforce"))
    )
      throw new Error("Runtime grain enforcement requires metadata version 22");
    if (
      version < 23 &&
      (value as { dashboards?: Dashboard[] }).dashboards?.some((d) =>
        d.charts?.some(
          (c) =>
            c.query?.semantic &&
            Object.hasOwn(c.query.semantic, "relatedDimensions"),
        ),
      )
    )
      throw new Error("Semantic lookups require metadata version 23");
    const normalized =
      version === CURRENT_METADATA_VERSION
        ? value
        : { ...(value as object), schemaVersion: CURRENT_METADATA_VERSION };
    const state = stateSchema.parse(normalized);
    if (
      Buffer.byteLength(
        JSON.stringify([state.drafts ?? [], state.releases ?? []]),
      ) >
      16 * 1024 * 1024
    )
      throw new Error("Release storage limit");
    for (const items of [state.drafts ?? [], state.releases ?? []])
      if (new Set(items.map((x) => x.id)).size !== items.length)
        throw new Error("Duplicate release record");
    const revisions = state.assetRevisions ?? [];
    const historyKeys = new Set<string>();
    const historyCounts = new Map<string, number>();
    if (
      Buffer.byteLength(JSON.stringify(state.assetHistory ?? [])) >
      4 * 1024 * 1024
    )
      throw new Error("Asset history exceeds its storage bound");
    for (const snapshot of state.assetHistory ?? []) {
      const identity = snapshot.kind + ":" + snapshot.id,
        key = identity + ":" + snapshot.version;
      const revision = revisions.find(
        (r) => r.kind === snapshot.kind && r.id === snapshot.id,
      );
      const count = (historyCounts.get(identity) ?? 0) + 1;
      if (
        !revision ||
        snapshot.version > revision.version ||
        historyKeys.has(key) ||
        count > 20
      )
        throw new Error();
      historyKeys.add(key);
      historyCounts.set(identity, count);
      if (snapshot.version === revision.version) {
        const current = (
          snapshot.kind === "dataset"
            ? state.datasets
            : snapshot.kind === "semanticView"
              ? (state.semanticViews ?? [])
              : state.dashboards
        ).find((item) => item.id === snapshot.id);
        if (
          snapshot.deleted !== revision.deleted ||
          JSON.stringify(snapshot.definition) !== JSON.stringify(current)
        )
          throw new Error();
      }
    }
    if (
      new Set(revisions.map((r) => `${r.kind}:${r.id}`)).size !==
      revisions.length
    )
      throw new Error();
    for (const r of revisions) {
      const exists = (
        r.kind === "semanticView"
          ? (state.semanticViews ?? [])
          : r.kind === "dataset"
            ? state.datasets
            : state.dashboards
      ).some((item) => item.id === r.id);
      if (r.deleted === exists) throw new Error();
    }
    if (state.audit) {
      const events = state.audit.events;
      if (
        events.some(
          (e, i) =>
            e.sequence !== state.audit!.nextSequence - events.length + i,
        )
      )
        throw new Error();
    }
    for (const items of [
      state.connections,
      state.datasets,
      state.semanticViews ?? [],
      state.dashboards,
      state.serviceCredentials ?? [],
      state.embedSessions ?? [],
    ])
      if (new Set(items.map((x) => x.id)).size !== items.length)
        throw new Error();
    for (const ds of state.datasets) {
      if (
        ds.sql &&
        (ds.fields.length !== ds.columns.length ||
          ds.columns.some((c, i) => ds.fields[i].name !== c))
      )
        throw new Error();
      if (
        !state.connections.some((c) => c.id === ds.connectionId) ||
        new Set(ds.columns).size !== ds.columns.length
      )
        throw new Error();
    }
    for (const view of state.semanticViews ?? []) {
      const dataset = state.datasets.find((d) => d.id === view.datasetId);
      if (!dataset) throw new Error();
      validateSemanticView(view, dataset);
    }
    validateSemanticRelationships(state.semanticViews ?? [], state.datasets);
    for (const dash of state.dashboards)
      for (const chart of dash.charts) {
        const originalDataset = state.datasets.find(
          (d) => d.id === chart.query.datasetId,
        );
        if (!originalDataset) throw new Error();
        const planned = semanticQueryContext(
          chart.query,
          originalDataset,
          state.semanticViews ?? [],
          (id) => state.datasets.find((d) => d.id === id),
        );
        const ds = planned.dataset;
        const bindings = dashboardFilterBindings(dash, chart.id);
        const view = planned.view;
        if (
          chart.query.semantic &&
          bindings.some(
            (f) =>
              !view?.dimensions.some(
                (d) => d.field === f.field && d.filterable,
              ),
          )
        )
          throw new Error();
        validateChartDrill(chart, ds, view);
        const controlled = applyDateFilters(dash, chart, {}, true);
        const query = controlled.semantic
          ? resolveSemanticQuery(
              controlled,
              view ??
                (() => {
                  throw new Error();
                })(),
              ds,
            )
          : controlled;
        if (!ds.sql && query.parameters !== undefined) throw new Error();
        const parameters = query.parameters ?? {};
        if (
          Object.keys(parameters).some(
            (name) =>
              !ds.sql?.parameters.some(
                (p) => p.name === name && p.source === "user",
              ),
          )
        )
          throw new Error();
        if (
          ds.sql?.parameters.some(
            (p) =>
              p.source === "user" &&
              (!Object.hasOwn(parameters, p.name) ||
                !sqlParameterAccepts(p, parameters[p.name])),
          )
        )
          throw new Error();
        const fields = [
          ...(query.dimensions ?? []),
          ...(query.timeDimensions ?? []).map((t) => t.field),
          ...(query.timeRange ? [query.timeRange.field] : []),
          ...(query.timeRanges ?? []).map((t) => t.field),
          ...(query.comparison ? [query.comparison.range.field] : []),
          ...(query.metrics ?? []).flatMap((m) => [
            ...(m.field ? [m.field] : []),
            ...(m.filters ?? []).map((f) => f.field),
            ...expressionFilters(m.where).map((f) => f.field),
          ]),
          ...(query.filters ?? []).map((f) => f.field),
          ...expressionFilters(query.where).map((f) => f.field),
          ...bindings.map((f) => f.field),
        ];
        if (fields.some((f) => !ds.columns.includes(f))) throw new Error();
        const outputs = queryOutputFields(chart.query, ds.columns);
        if (
          new Set(outputs).size !== outputs.length ||
          [
            chart.x,
            chart.y,
            ...(chart.series ?? []).map((s) => s.field),
            ...(query.orderBy ?? []).map((o) => o.field),
          ].some((f) => f && !outputs.includes(f))
        )
          throw new Error();
      }
    return state;
  } catch {
    throw new Error(
      "Invalid or unsupported metadata. Restore a verified backup; existing data has not been modified.",
    );
  }
}
