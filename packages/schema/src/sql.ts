import { z } from "zod";
import type { QueryResult } from "./index.js";

export const sqlParameterNameSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,63}$/);
export const sqlParameterSchema = z
  .object({
    name: sqlParameterNameSchema,
    type: z.enum(["string", "number", "boolean", "date", "timestamp"]),
    source: z.enum(["user", "identity"]),
    nullable: z.boolean().optional(),
  })
  .strict();
export const sqlDefinitionSchema = z
  .object({
    text: z
      .string()
      .min(1)
      .max(32768)
      .refine(
        (v) => !v.includes("\0") && new TextEncoder().encode(v).length <= 32768,
      ),
    parameters: z.array(sqlParameterSchema).max(50).default([]),
  })
  .strict()
  .refine(
    (d) =>
      new Set(d.parameters.map((p) => p.name)).size === d.parameters.length,
    {
      message: "SQL parameter names must be unique",
      path: ["parameters"],
    },
  );
export const sqlValuesSchema = z
  .record(
    sqlParameterNameSchema,
    z.union([
      z
        .string()
        .max(4096)
        .refine((v) => !v.includes("\0")),
      z.number().finite(),
      z.boolean(),
      z.null(),
    ]),
  )
  .refine((v) => Object.keys(v).length <= 50, "Too many SQL parameters");
export const sqlValidateInputSchema = z
  .object({
    connectionId: z.string().min(1).max(128),
    sql: sqlDefinitionSchema,
  })
  .strict();
export const sqlPreviewInputSchema = sqlValidateInputSchema
  .extend({
    values: sqlValuesSchema.default({}),
    /** Author-only simulation. Runtime identity must come from signed host claims. */
    identity: sqlValuesSchema.default({}),
    limit: z.number().int().min(1).max(100).default(20),
  })
  .strict();
export type SqlDefinition = z.infer<typeof sqlDefinitionSchema>;
export type SqlValues = z.infer<typeof sqlValuesSchema>;
/** Shared by persistence and execution; never coerce a value into an identity. */
export function sqlParameterAccepts(
  parameter: z.infer<typeof sqlParameterSchema>,
  value: unknown,
): boolean {
  if (value === null) return parameter.nullable === true;
  if (parameter.type === "date") return z.iso.date().safeParse(value).success;
  if (parameter.type === "timestamp")
    return z.iso.datetime({ offset: true }).safeParse(value).success;
  return (
    typeof value === parameter.type &&
    (typeof value !== "number" || Number.isFinite(value))
  );
}
export type SqlValidateInput = z.input<typeof sqlValidateInputSchema>;
export type SqlPreviewInput = z.input<typeof sqlPreviewInputSchema>;
export interface SqlValidation {
  valid: true;
  dialect: string;
  databaseExecuted: false;
  parameters: z.infer<typeof sqlParameterSchema>[];
  /** Parsed table references, including CTEs; not complete lineage or access evidence. */
  references: {
    catalog: string | null;
    schema: string | null;
    table: string;
  }[];
}
export interface SqlPreview extends QueryResult {
  fields: {
    name: string;
    databaseType: string | null;
    nullable: boolean | null;
  }[];
  identityMode: "author-simulation";
}
