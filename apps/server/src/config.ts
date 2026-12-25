import {
  parseUpstreamConfig,
  upstreamFromEnvironment,
  type UpstreamConfig,
} from "./upstream-config.js";
import {
  parsePreviousTokenSecrets,
  type PreviousTokenSecret,
} from "./embed-signing.js";
import { parseEmbedParents } from "./frame-policy.js";
import { draftEmbedSchema } from "@flash_board/schema";
import { z } from "zod";

// Configured by the test service operator. Never take an identity or origin from project files.
const previewRules = z
  .array(
    z
      .object({
        credentialId: z.string().uuid(),
        dashboardId: z.string().min(1).max(128),
        connectionIds: z.array(z.string().min(1).max(128)).min(1).max(100),
        tenantField: z.string().min(1).max(128),
        policy: draftEmbedSchema.shape.policy,
      })
      .strict()
      .refine(({ policy, tenantField }) =>
        policy.rowFilters?.some(
          (f) =>
            f.field === tenantField &&
            f.op === "eq" &&
            ((typeof f.value === "string" && f.value.trim().length > 0) ||
              typeof f.value === "number"),
        ),
      ),
  )
  .max(100)
  .refine(
    (rows) =>
      new Set(rows.map((r) => r.credentialId + ":" + r.dashboardId)).size ===
      rows.length,
  );
export interface ServerConfig {
  releaseProtectionDir?: string;
  projectPreview?: z.infer<typeof previewRules>;
  sqlPython?: string;
  upstream?: UpstreamConfig;
  adminToken: string;
  tokenSecret: string;
  previousTokenSecrets?: readonly PreviousTokenSecret[];
  connectionKey: string;
  dataDir: string;
  metadataBackend: "auto" | "json" | "sqlite";
  publicAppUrl: string;
  port: number;
  operationsRetention: number;
  queryConcurrency: number;
  queryIdentityConcurrency: number;
  queryQueueLimit: number;
  queryIdentityQueueLimit: number;
  queryQueueTimeoutMs: number;
  queryRequestsPerMinute: number;
  maxHttpRequests: number;
  maxHttpConnections: number;
  bodyTimeoutMs: number;
  staticDir?: string;
  embedParentOrigins?: string[];
}
export function loadConfig(
  overrides: Partial<ServerConfig> = {},
): ServerConfig {
  const config = {
    releaseProtectionDir: process.env.RELEASE_PROTECTION_DIR,
    sqlPython: process.env.SQL_PYTHON || undefined,
    operationsRetention: Number(process.env.OPERATIONS_RETENTION ?? 0),
    queryConcurrency: Number(process.env.QUERY_CONCURRENCY ?? 8),
    queryIdentityConcurrency: Number(
      process.env.QUERY_IDENTITY_CONCURRENCY ?? 4,
    ),
    queryQueueLimit: Number(process.env.QUERY_QUEUE_LIMIT ?? 32),
    queryIdentityQueueLimit: Number(
      process.env.QUERY_IDENTITY_QUEUE_LIMIT ?? 16,
    ),
    queryQueueTimeoutMs: Number(process.env.QUERY_QUEUE_TIMEOUT_MS ?? 10000),
    queryRequestsPerMinute: Number(
      process.env.QUERY_REQUESTS_PER_MINUTE ?? 600,
    ),
    maxHttpRequests: Number(process.env.MAX_HTTP_REQUESTS ?? 64),
    maxHttpConnections: Number(process.env.MAX_HTTP_CONNECTIONS ?? 256),
    bodyTimeoutMs: Number(process.env.BODY_TIMEOUT_MS ?? 5000),
    adminToken: process.env.ADMIN_TOKEN ?? "",
    tokenSecret: process.env.TOKEN_SECRET ?? "",
    connectionKey: process.env.CONNECTION_KEY ?? "",
    dataDir: process.env.DATA_DIR ?? "./data",
    metadataBackend: (process.env.METADATA_BACKEND ??
      "auto") as ServerConfig["metadataBackend"],
    publicAppUrl: process.env.PUBLIC_APP_URL ?? "http://localhost:4173",
    port: Number(process.env.PORT ?? 4170),
    staticDir: process.env.STATIC_DIR || undefined,
    embedParentOrigins: parseEmbedParents(
      process.env.EMBED_PARENT_ORIGINS || undefined,
    ),
    upstream:
      overrides.upstream === undefined
        ? upstreamFromEnvironment(process.env)
        : parseUpstreamConfig(overrides.upstream),
    ...overrides,
  };
  if (
    config.releaseProtectionDir !== undefined &&
    !config.releaseProtectionDir.trim()
  )
    throw Error("RELEASE_PROTECTION_DIR must not be empty");
  if (!["auto", "json", "sqlite"].includes(config.metadataBackend))
    throw new Error("METADATA_BACKEND must be auto, json or sqlite");
  if (
    typeof config.adminToken !== "string" ||
    !/^[\x21-\x7e]{32,4096}$/.test(config.adminToken) ||
    typeof config.tokenSecret !== "string" ||
    config.tokenSecret.length < 32 ||
    config.tokenSecret.length > 4096 ||
    typeof config.connectionKey !== "string" ||
    Buffer.from(config.connectionKey, "base64").length !== 32 ||
    Buffer.from(config.connectionKey, "base64").toString("base64") !==
      config.connectionKey
  )
    throw new Error(
      "ADMIN_TOKEN must contain 32–4096 printable ASCII characters without spaces; TOKEN_SECRET must contain 32–4096 characters; CONNECTION_KEY must be canonical base64 encoding of 32 bytes",
    );
  if (!Number.isInteger(config.port) || config.port < 0 || config.port > 65535)
    throw new Error("PORT must be an integer between 0 and 65535");
  if (
    overrides.port === undefined &&
    process.env.PORT !== undefined &&
    !/^\d+$/.test(process.env.PORT)
  )
    throw new Error("PORT must be an integer between 0 and 65535");
  for (const [name, key, min, max] of [
    ["OPERATIONS_RETENTION", "operationsRetention", 0, 1000000],
    ["QUERY_CONCURRENCY", "queryConcurrency", 1, 64],
    ["QUERY_IDENTITY_CONCURRENCY", "queryIdentityConcurrency", 1, 64],
    ["QUERY_QUEUE_LIMIT", "queryQueueLimit", 0, 128],
    ["QUERY_IDENTITY_QUEUE_LIMIT", "queryIdentityQueueLimit", 0, 128],
    ["QUERY_QUEUE_TIMEOUT_MS", "queryQueueTimeoutMs", 50, 30000],
    ["QUERY_REQUESTS_PER_MINUTE", "queryRequestsPerMinute", 1, 100000],
    ["MAX_HTTP_REQUESTS", "maxHttpRequests", 1, 1000],
    ["MAX_HTTP_CONNECTIONS", "maxHttpConnections", 1, 10000],
    ["BODY_TIMEOUT_MS", "bodyTimeoutMs", 50, 15000],
  ] as const) {
    const value = config[key];
    if (
      !Number.isInteger(value) ||
      value < min ||
      value > max ||
      (overrides[key] === undefined &&
        process.env[name] !== undefined &&
        !/^\d+$/.test(process.env[name]!))
    )
      throw new Error(
        name + " must be an integer between " + min + " and " + max,
      );
  }
  for (const [name, value] of [
    ["DATA_DIR", config.dataDir],
    ["STATIC_DIR", config.staticDir],
    ["SQL_PYTHON", config.sqlPython],
  ] as const) {
    if ((name === "STATIC_DIR" || name === "SQL_PYTHON") && value === undefined)
      continue;
    if (typeof value !== "string" || !value.length || value.includes("\0"))
      throw new Error(
        `${name} must be a nonempty filesystem path without NUL characters`,
      );
  }
  try {
    if (
      typeof config.publicAppUrl !== "string" ||
      /[\s\\]/.test(config.publicAppUrl)
    )
      throw new Error();
    const app = new URL(config.publicAppUrl);
    if (
      !["http:", "https:"].includes(app.protocol) ||
      app.username ||
      app.password ||
      app.search ||
      app.hash ||
      config.publicAppUrl.includes("?") ||
      config.publicAppUrl.includes("#")
    )
      throw new Error();
    config.publicAppUrl = app.href.replace(/\/$/, "");
  } catch {
    throw new Error(
      "PUBLIC_APP_URL must be an HTTP(S) URL without credentials, query strings, fragments or whitespace; an optional proxy path prefix is allowed",
    );
  }
  config.previousTokenSecrets = parsePreviousTokenSecrets(
    overrides.previousTokenSecrets !== undefined
      ? overrides.previousTokenSecrets
      : process.env.PREVIOUS_TOKEN_SECRETS || "[]",
    config.tokenSecret,
  );
  config.embedParentOrigins = parseEmbedParents(config.embedParentOrigins);
  config.upstream = parseUpstreamConfig(config.upstream);
  try {
    config.projectPreview = previewRules.parse(
      overrides.projectPreview ??
        JSON.parse(process.env.FLASHBOARD_PROJECT_PREVIEW ?? "[]"),
    );
  } catch {
    throw new Error(
      "Invalid FLASHBOARD_PROJECT_PREVIEW. Check credential, dashboard, test connections, origin and required tenant equality filter.",
    );
  }
  return config;
}
