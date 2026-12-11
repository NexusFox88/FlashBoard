import { z } from "zod";
import {
  dashboardInputSchema,
  datasetRecordSchema,
  sqlParameterAccepts,
  queryOutputFields,
  expressionFilters,
  type Dashboard,
  serviceScopeSchema,
  assetRevisionSchema,
  auditJournalSchema,
} from "@flash_board/schema";
export const CURRENT_METADATA_VERSION = 5 as const;
/** Zero identifies the original unversioned JSON format, never an explicit version:0 file. */
export function metadataVersion(
  value: unknown,
): 0 | 1 | 2 | 3 | 4 | typeof CURRENT_METADATA_VERSION {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid metadata envelope");
  if (!Object.hasOwn(value, "schemaVersion")) return 0;
  const version = (value as { schemaVersion: unknown }).schemaVersion;
  if (
    version !== 1 &&
    version !== 2 &&
    version !== 3 &&
    version !== 4 &&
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
const stateSchema = z
  .object({
    schemaVersion: z.literal(CURRENT_METADATA_VERSION),
    connections: z.array(connection),
    datasets: z.array(dataset),
    dashboards: z.array(storedDashboard),
    assetRevisions: z.array(assetRevisionSchema).optional(),
    audit: auditJournalSchema.optional(),
    serviceCredentials: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            name: z.string().min(1).max(200),
            scopes: z.array(serviceScopeSchema).min(1).max(8),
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
    const normalized =
      version === CURRENT_METADATA_VERSION
        ? value
        : { ...(value as object), schemaVersion: CURRENT_METADATA_VERSION };
    const state = stateSchema.parse(normalized);
    const revisions = state.assetRevisions ?? [];
    if (
      new Set(revisions.map((r) => `${r.kind}:${r.id}`)).size !==
      revisions.length
    )
      throw new Error();
    for (const r of revisions) {
      const exists = (
        r.kind === "dataset" ? state.datasets : state.dashboards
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
      state.dashboards,
      state.serviceCredentials ?? [],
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
    for (const dash of state.dashboards)
      for (const chart of dash.charts) {
        const ds = state.datasets.find((d) => d.id === chart.query.datasetId);
        if (!ds) throw new Error();
        if (!ds.sql && chart.query.parameters !== undefined) throw new Error();
        const parameters = chart.query.parameters ?? {};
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
          ...(chart.query.dimensions ?? []),
          ...(chart.query.timeDimensions ?? []).map((t) => t.field),
          ...(chart.query.metrics ?? []).flatMap((m) => [
            ...(m.field ? [m.field] : []),
            ...(m.filters ?? []).map((f) => f.field),
            ...expressionFilters(m.where).map((f) => f.field),
          ]),
          ...(chart.query.filters ?? []).map((f) => f.field),
          ...expressionFilters(chart.query.where).map((f) => f.field),
          ...(dash.filters ?? []).map((f) => f.field),
        ];
        if (fields.some((f) => !ds.columns.includes(f))) throw new Error();
        const outputs = queryOutputFields(chart.query, ds.columns);
        if (
          new Set(outputs).size !== outputs.length ||
          [
            chart.x,
            chart.y,
            ...(chart.series ?? []).map((s) => s.field),
            ...(chart.query.orderBy ?? []).map((o) => o.field),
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
