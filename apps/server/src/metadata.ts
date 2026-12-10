import { z } from "zod";
import {
  dashboardInputSchema,
  datasetInputSchema,
  queryOutputFields,
  expressionFilters,
  type Dashboard,
} from "@flash_board/schema";
export const CURRENT_METADATA_VERSION = 2 as const;
/** Zero identifies the original unversioned JSON format, never an explicit version:0 file. */
export function metadataVersion(
  value: unknown,
): 0 | 1 | typeof CURRENT_METADATA_VERSION {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid metadata envelope");
  if (!Object.hasOwn(value, "schemaVersion")) return 0;
  const version = (value as { schemaVersion: unknown }).schemaVersion;
  if (version !== 1 && version !== CURRENT_METADATA_VERSION)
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
const dataset = datasetInputSchema.safeExtend({ id });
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
      version !== CURRENT_METADATA_VERSION &&
      Array.isArray(historical.datasets) &&
      historical.datasets.some(
        (d) => d && typeof d === "object" && Object.hasOwn(d, "joins"),
      )
    )
      throw new Error("Joins require metadata version 2");
    const normalized =
      version === CURRENT_METADATA_VERSION
        ? value
        : { ...(value as object), schemaVersion: CURRENT_METADATA_VERSION };
    const state = stateSchema.parse(normalized);
    for (const items of [state.connections, state.datasets, state.dashboards])
      if (new Set(items.map((x) => x.id)).size !== items.length)
        throw new Error();
    for (const ds of state.datasets) {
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
