import { z } from "zod";
import {
  dashboardInputSchema,
  queryOutputFields,
  expressionFilters,
  type Dashboard,
} from "@flashboard/schema";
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
const dataset = z
  .object({
    id,
    name: z.string().min(1).max(200),
    connectionId: id,
    schema: id,
    table: id,
    columns: z.array(id).min(1).max(200),
  })
  .strict();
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
    schemaVersion: z.literal(1).optional(),
    connections: z.array(connection),
    datasets: z.array(dataset),
    dashboards: z.array(storedDashboard),
  })
  .strict();
export type State = Omit<z.infer<typeof stateSchema>, "schemaVersion"> & {
  schemaVersion: 1;
};
export function parseMetadata(value: unknown): State {
  try {
    const state = stateSchema.parse(value);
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
    return { ...state, schemaVersion: 1 };
  } catch {
    throw new Error(
      "Invalid or unsupported metadata. Restore a verified backup; existing data has not been modified.",
    );
  }
}
