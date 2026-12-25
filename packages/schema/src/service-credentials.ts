import { z } from "zod";

export const serviceScopeSchema = z.enum([
  "operations:read",
  "catalog:read",
  "connections:write",
  "datasets:read",
  "datasets:write",
  "dashboards:read",
  "dashboards:write",
  "queries:execute",
  "embeds:write",
  "releases:read",
  "releases:write",
  "releases:publish",
]);
export const serviceCredentialInputSchema = z
  .object({
    name: z.string().min(1).max(200),
    scopes: z
      .array(serviceScopeSchema)
      .min(1)
      .max(11)
      .refine((v) => new Set(v).size === v.length),
    connectionIds: z.union([
      z.literal("*"),
      z
        .array(z.string().min(1).max(128))
        .min(1)
        .max(100)
        .refine((v) => new Set(v).size === v.length),
    ]),
    expiresIn: z
      .number()
      .int()
      .min(60)
      .max(366 * 86400),
  })
  .strict()
  .refine(
    (v) =>
      !v.scopes.includes("operations:read") ||
      (v.scopes.length === 1 && v.connectionIds === "*"),
    {
      message:
        "Use a dedicated operator with all connections and operations:read only.",
    },
  )
  .refine(
    (v) => !v.scopes.includes("connections:write") || v.connectionIds === "*",
    {
      message:
        "Connection administration requires explicit all-connections access",
      path: ["connectionIds"],
    },
  );
export type ServiceScope = z.infer<typeof serviceScopeSchema>;
export type ServiceCredentialInput = z.infer<
  typeof serviceCredentialInputSchema
>;
export type ServiceCredential = Omit<ServiceCredentialInput, "expiresIn"> & {
  id: string;
  createdAt: string;
  expiresAt: string;
  revokedAt?: string;
};
export type IssuedServiceCredential = {
  credential: ServiceCredential;
  token: string;
};
