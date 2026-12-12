import { z } from "zod";
export const assetKindSchema = z.enum(["dataset", "dashboard", "semanticView"]);
export const assetRevisionSchema = z
  .object({
    kind: assetKindSchema,
    id: z.string().min(1).max(128),
    version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    updatedAt: z.string().datetime().optional(),
    deleted: z.boolean(),
  })
  .strict();
export const auditActorSchema = z
  .object({
    kind: z.enum(["administrator", "service", "embed", "unknown"]),
    id: z.string().uuid().optional(),
  })
  .strict();
export const auditActionSchema = z.enum([
  "connection.create",
  "connection.update",
  "connection.delete",
  "semanticView.create",
  "semanticView.update",
  "semanticView.delete",
  "dataset.create",
  "dataset.update",
  "dataset.delete",
  "dashboard.create",
  "dashboard.update",
  "dashboard.delete",
  "credential.create",
  "credential.revoke",
  "embed.issue",
  "embed.revoke",
  "query.execute",
  "access.denied",
  "draft.create",
  "draft.update",
  "draft.delete",
  "release.publish",
  "release.rollback",
]);
export const auditEventSchema = z
  .object({
    sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    requestId: z.string().uuid(),
    at: z.string().datetime(),
    actor: auditActorSchema,
    action: auditActionSchema,
    outcome: z.enum(["started", "success", "failure"]),
    target: z
      .object({
        kind: z.enum([
          "connection",
          "semanticView",
          "dataset",
          "dashboard",
          "serviceCredential",
          "draft",
          "release",
        ]),
        id: z.string().uuid(),
      })
      .strict()
      .optional(),
    changes: z
      .array(
        z
          .object({
            kind: assetKindSchema,
            id: z.string().uuid().optional(),
            version: z.number().int().positive(),
            deleted: z.boolean(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();
export const auditJournalSchema = z
  .object({
    nextSequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    events: z.array(auditEventSchema).max(1000),
  })
  .strict();
export type AssetKind = z.infer<typeof assetKindSchema>;
export type AssetRevision = z.infer<typeof assetRevisionSchema>;
export type AssetSnapshot = {
  id: string;
  version: number;
  capturedAt?: string;
  deleted: boolean;
} & (
  | { kind: "dataset"; definition?: import("./index.js").Dataset }
  | { kind: "semanticView"; definition?: import("./index.js").SemanticView }
  | { kind: "dashboard"; definition?: import("./index.js").Dashboard }
);
export type AssetHistory = {
  kind: AssetKind;
  id: string;
  currentVersion: number;
  entries: Omit<AssetSnapshot, "definition">[];
  historyTruncated: boolean;
  retention: {
    versionsPerAsset: number;
    totalEntries: number;
    totalBytes: number;
  };
};
export type AssetDifference = {
  kind: AssetKind;
  id: string;
  from: number;
  to: number;
  operations: {
    op: "add" | "remove" | "replace";
    path: string;
    value?: unknown;
  }[];
};
export type AuditEvent = z.infer<typeof auditEventSchema>;
export type AuditActor = z.infer<typeof auditActorSchema>;
export type AuditAction = z.infer<typeof auditActionSchema>;
export type AuditPage = {
  events: AuditEvent[];
  nextCursor: number;
  oldestSequence: number;
  historyTruncated: boolean;
  retentionLimit: number;
};
