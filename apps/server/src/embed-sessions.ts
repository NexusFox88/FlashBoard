import { createHash } from "node:crypto";
import { z } from "zod";
import type { State } from "./metadata.js";

export const embedSessionRecordSchema = z
  .object({
    id: z.string().uuid(),
    dashboardId: z.string().min(1).max(128),
    revision: z.string().datetime(),
    expiresAt: z.number().int().positive(),
    issuerServiceId: z.string().uuid().optional(),
    viewerScope: z.string().length(43).optional(),
    accessKeyHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();

export const accessKeyHash = (dashboardId: string, key: string) =>
  createHash("sha256")
    .update(JSON.stringify([dashboardId, key]))
    .digest("hex");

export function activeEmbedSession(
  state: State,
  record: z.infer<typeof embedSessionRecordSchema>,
) {
  if (
    record.expiresAt <= Date.now() / 1000 ||
    !state.dashboards.some(
      (d) => d.id === record.dashboardId && d.updatedAt === record.revision,
    )
  )
    return false;
  if (!record.issuerServiceId) return true;
  const issuer = state.serviceCredentials?.find(
    (c) => c.id === record.issuerServiceId,
  );
  return (
    !!issuer &&
    !issuer.revokedAt &&
    Date.parse(issuer.expiresAt) > Date.now() &&
    issuer.scopes.includes("embeds:write")
  );
}

export function pruneEmbedSessions(state: State) {
  state.embedSessions = (state.embedSessions ?? []).filter((s) =>
    activeEmbedSession(state, s),
  );
}

export function validEmbedSession(
  state: State,
  claims: {
    sessionId?: string;
    dashboardId: string;
    revision: string;
    exp: number;
  },
) {
  // Pre-v26 signed capabilities remain valid until their existing expiry/revision/key boundary.
  if (claims.sessionId === undefined) return true;
  const record = state.embedSessions?.find((s) => s.id === claims.sessionId);
  return (
    !!record &&
    record.dashboardId === claims.dashboardId &&
    record.revision === claims.revision &&
    record.expiresAt === claims.exp &&
    activeEmbedSession(state, record)
  );
}
