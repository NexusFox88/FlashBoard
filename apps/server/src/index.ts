import { parseMetadata, type State } from "./metadata.js";
import { acquireDirectoryLease } from "./directory-lease.js";
import { frontend } from "./frontend.js";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import {
  randomUUID,
  randomBytes,
  createCipheriv,
  createDecipheriv,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { mkdir, readFile, open, rename } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { ApiError, fail } from "./errors.js";
import { RoutingExecutor, type DataAdapter } from "./data/registry.js";
import type { DataExecutor } from "./data/executor.js";
export { compileQuery } from "./data/postgres-query.js";
import { z, ZodError } from "zod";
import {
  querySchema,
  connectionInputSchema as connectionInput,
  datasetInputSchema as datasetInput,
  inputSchemaNameSchema,
  describeInputSchema,
  queryOutputFields,
  dashboardInputSchema,
  embedInputSchema,
  filterSchema,
  type Query,
  type Filter,
  type Dashboard,
  type Dataset,
  type Catalog,
  type QueryResult,
} from "@flashboard/schema";

export interface ServerConfig {
  adminToken: string;
  tokenSecret: string;
  connectionKey: string;
  dataDir: string;
  publicAppUrl: string;
  port: number;
  staticDir?: string;
}
export function loadConfig(
  overrides: Partial<ServerConfig> = {},
): ServerConfig {
  const config = {
    adminToken: process.env.ADMIN_TOKEN ?? "",
    tokenSecret: process.env.TOKEN_SECRET ?? "",
    connectionKey: process.env.CONNECTION_KEY ?? "",
    dataDir: process.env.DATA_DIR ?? "./data",
    publicAppUrl: process.env.PUBLIC_APP_URL ?? "http://localhost:4173",
    port: Number(process.env.PORT ?? 4170),
    staticDir: process.env.STATIC_DIR || undefined,
    ...overrides,
  };
  if (
    config.adminToken.length < 32 ||
    config.tokenSecret.length < 32 ||
    Buffer.from(config.connectionKey, "base64").length !== 32
  )
    throw new Error(
      "ADMIN_TOKEN and TOKEN_SECRET must each have at least 32 characters; CONNECTION_KEY must be base64 encoding 32 bytes",
    );
  if (!Number.isInteger(config.port) || config.port < 0 || config.port > 65535)
    throw new Error("PORT must be an integer between 0 and 65535");
  const app = new URL(config.publicAppUrl);
  if (!["http:", "https:"].includes(app.protocol))
    throw new Error("PUBLIC_APP_URL must be HTTP(S)");
  return config;
}
const connectionUpdateInput = connectionInput
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    "Provide name or connectionString",
  );
const chartRequest = z
  .object({ filters: z.array(filterSchema).max(30).optional() })
  .strict();
interface Claims {
  v: 1;
  dashboardId: string;
  exp: number;
  allowedOrigins: string[];
  rowFilters: Filter[];
  revision: string;
}
function equal(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
function encrypt(value: string, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
}
function decrypt(value: string, key: Buffer) {
  const bytes = Buffer.from(value, "base64");
  const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([
    cipher.update(bytes.subarray(28)),
    cipher.final(),
  ]).toString("utf8");
}

async function body(req: IncomingMessage) {
  let length = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 1024 * 1024) {
      req.resume();
      fail(413, "BODY_TOO_LARGE", "JSON body exceeds 1MB");
    }
    chunks.push(chunk);
  }
  if (!length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    fail(400, "INVALID_JSON", "Request body must be valid JSON");
  }
}
function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(value));
}

function jsonDashboard(res: ServerResponse, status: number, value: Dashboard) {
  res.setHeader("ETag", JSON.stringify(value.updatedAt));
  res.setHeader("Access-Control-Expose-Headers", "ETag");
  json(res, status, value);
}

export async function createServer(
  overrides: Partial<ServerConfig> = {},
  dependencies: { executor?: DataExecutor; adapters?: DataAdapter[] } = {},
): Promise<http.Server> {
  if (dependencies.executor && dependencies.adapters)
    throw new Error(
      "Choose either a single executor override or registered adapters",
    );
  const routing = new RoutingExecutor(
    (ds) => decrypt(connection(ds.connectionId).secret, key),
    dependencies.adapters,
  );
  const executor = dependencies.executor ?? routing;
  const config = loadConfig(overrides),
    key = Buffer.from(config.connectionKey, "base64"),
    file = resolve(config.dataDir, "metadata.json");
  const serveFrontend = config.staticDir
    ? await frontend(config.staticDir)
    : undefined;
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const releaseLease = acquireDirectoryLease(dirname(file));
  let state: State = {
    schemaVersion: 1,
    connections: [],
    datasets: [],
    dashboards: [],
  };
  try {
    state = parseMetadata(JSON.parse(await readFile(file, "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      releaseLease();
      throw new Error(
        "Cannot load metadata. Check file permissions and restore a verified backup if corrupted.",
      );
    }
  }
  let pending: Promise<void> = Promise.resolve();
  async function mutate<T>(update: (next: State) => T): Promise<T> {
    let result!: T;
    const operation = pending.then(async () => {
      const next = structuredClone(state);
      result = update(next);
      const temp = file + "." + randomUUID() + ".tmp";
      const handle = await open(temp, "wx", 0o600);
      try {
        await handle.writeFile(JSON.stringify(next));
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temp, file);
      const dir = await open(dirname(file), "r");
      try {
        await dir.sync();
      } finally {
        await dir.close();
      }
      state = next;
    });
    pending = operation.catch(() => {});
    await operation;
    return result;
  }
  const connection = (cid: string) =>
    state.connections.find((c) => c.id === cid) ??
    fail(404, "NOT_FOUND", "Connection not found");
  const dataset = (did: string) =>
    state.datasets.find((d) => d.id === did) ??
    fail(404, "NOT_FOUND", "Dataset not found");
  const dashboard = (did: string) =>
    state.dashboards.find((d) => d.id === did) ??
    fail(404, "NOT_FOUND", "Dashboard not found");
  let activeDatabaseOperations = 0;
  async function database<T>(
    cid: string,
    run: (credential: string) => Promise<T>,
  ): Promise<T> {
    return withCredential(decrypt(connection(cid).secret, key), run);
  }
  async function withCredential<T>(
    credential: string,
    run: (credential: string) => Promise<T>,
  ): Promise<T> {
    if (activeDatabaseOperations >= 8)
      fail(429, "BUSY", "Database capacity is busy; retry shortly");
    activeDatabaseOperations++;
    try {
      return await run(credential);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(
        422,
        "DATABASE_ERROR",
        "Database operation failed. Check connection, permissions, field types and database availability.",
      );
    } finally {
      activeDatabaseOperations--;
    }
  }
  const catalog = (cid: string): Promise<Catalog> =>
    database(cid, (credential) => executor.catalog(credential));
  async function execute(
    query: Query,
    extra: Filter[] = [],
  ): Promise<QueryResult> {
    const ds = dataset(query.datasetId);
    executor.validateQuery(query, ds, extra);
    return database(ds.connectionId, (credential) =>
      executor.execute(credential, query, ds, extra),
    );
  }
  function validateDashboard(
    input: ReturnType<typeof dashboardInputSchema.parse>,
    resolveDataset: (id: string) => Dataset = dataset,
  ) {
    for (const chart of input.charts) {
      const ds = resolveDataset(chart.query.datasetId);
      executor.validateQuery(
        chart.query,
        ds,
        (input.filters ?? []).map((filter) => ({
          field: filter.field,
          op: filter.op ?? "eq",
          value: filter.type === "number" ? 0 : "",
        })),
      );
      for (const f of input.filters ?? [])
        if (!ds.columns.includes(f.field))
          fail(
            400,
            "INVALID_COLUMN",
            `Dashboard filter ${f.field} must exist in every chart dataset`,
          );
      const fields = queryOutputFields(chart.query, ds.columns);
      for (const axis of [chart.x, chart.y])
        if (axis && !fields.includes(axis))
          fail(
            400,
            "INVALID_COLUMN",
            `Chart axis ${axis} is not an output column`,
          );
    }
  }
  function sign(claims: Claims) {
    const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
    return (
      payload +
      "." +
      createHmac("sha256", config.tokenSecret)
        .update(payload)
        .digest("base64url")
    );
  }
  function auth(req: IncomingMessage, dashboardId?: string): Claims | null {
    const header = req.headers.authorization ?? "";
    if (!header.startsWith("Bearer "))
      fail(401, "UNAUTHORIZED", "Bearer authorization required");
    const token = header.slice(7);
    if (equal(token, config.adminToken)) return null;
    if (!dashboardId) fail(403, "FORBIDDEN", "Admin authorization required");
    const parts = token.split(".");
    if (
      parts.length !== 2 ||
      !equal(
        parts[1]!,
        createHmac("sha256", config.tokenSecret)
          .update(parts[0]!)
          .digest("base64url"),
      )
    )
      fail(401, "UNAUTHORIZED", "Invalid embed token");
    let claims: Claims;
    try {
      claims = JSON.parse(Buffer.from(parts[0]!, "base64url").toString());
    } catch {
      fail(401, "UNAUTHORIZED", "Invalid embed token");
    }
    if (
      claims!.v !== 1 ||
      claims!.dashboardId !== dashboardId ||
      !Number.isFinite(claims!.exp) ||
      claims!.exp <= Date.now() / 1000
    )
      fail(403, "FORBIDDEN", "Expired token or dashboard mismatch");
    if (
      !req.headers.origin ||
      !claims!.allowedOrigins.includes(req.headers.origin)
    )
      fail(403, "ORIGIN_DENIED", "Origin is not allowed by this embed token");
    if (claims!.revision !== dashboard(dashboardId!).updatedAt)
      fail(403, "FORBIDDEN", "Dashboard changed; mint a new embed token");
    return claims!;
  }
  let activeRequests = 0;
  let closed = false;
  const releaseWhenDrained = () => {
    if (closed && activeRequests === 0) releaseLease();
  };
  const server = http.createServer(async (req, res) => {
    activeRequests++;
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const path = url.pathname;
      const method = req.method ?? "GET";
      res.setHeader("Vary", "Origin");
      if (serveFrontend && (await serveFrontend(req, res, path))) return;
      // Preflight does not carry authorization. Actual responses only permit origins after capability validation.
      if (method === "OPTIONS") {
        const origin = req.headers.origin;
        if (!origin || !/^https?:\/\//.test(origin))
          fail(403, "ORIGIN_DENIED", "HTTP(S) Origin required");
        res.writeHead(204, {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
          "Access-Control-Allow-Headers": "Authorization,Content-Type,If-Match",
          "Access-Control-Max-Age": "300",
        });
        res.end();
        return;
      }
      if (method === "GET" && path === "/api/health") {
        json(res, 200, { status: "ok" });
        return;
      }
      const dashMatch = path.match(
        /^\/api\/dashboards\/([^/]+)(?:\/charts\/([^/]+)\/query)?$/,
      );
      const readMatch =
        method === "POST"
          ? path.match(/^\/api\/dashboards\/([^/]+)\/read$/)
          : null;
      const readDashboard =
        dashMatch &&
        ((method === "GET" && !dashMatch[2]) ||
          (method === "POST" && !!dashMatch[2]));
      const claims = auth(
        req,
        readMatch
          ? decodeURIComponent(readMatch[1]!)
          : readDashboard
            ? decodeURIComponent(dashMatch![1]!)
            : undefined,
      );
      if (
        req.headers.origin &&
        (claims || req.headers.origin === new URL(config.publicAppUrl).origin)
      )
        res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
      const deleteMatch = path.match(
        /^\/api\/(connections|datasets|dashboards)\/([^/]+)$/,
      );
      if (method === "DELETE" && deleteMatch) {
        const kind = deleteMatch[1] as
          | "connections"
          | "datasets"
          | "dashboards";
        const resourceId = decodeURIComponent(deleteMatch[2]!);
        await mutate((next) => {
          if (!next[kind].some((item) => item.id === resourceId))
            fail(404, "NOT_FOUND", "Resource not found");
          const dependents =
            kind === "connections"
              ? next.datasets
                  .filter((d) => d.connectionId === resourceId)
                  .map((d) => ({ type: "dataset", id: d.id, name: d.name }))
              : kind === "datasets"
                ? next.dashboards
                    .filter((d) =>
                      d.charts.some((c) => c.query.datasetId === resourceId),
                    )
                    .map((d) => ({
                      type: "dashboard",
                      id: d.id,
                      name: d.title,
                    }))
                : [];
          if (dependents.length)
            throw new ApiError(
              409,
              "RESOURCE_IN_USE",
              "Remove or update dependent resources first",
              { dependents },
            );
          if (kind === "connections")
            next.connections = next.connections.filter(
              (d) => d.id !== resourceId,
            );
          if (kind === "datasets")
            next.datasets = next.datasets.filter((d) => d.id !== resourceId);
          if (kind === "dashboards")
            next.dashboards = next.dashboards.filter(
              (d) => d.id !== resourceId,
            );
        });
        json(res, 200, { deleted: true, id: resourceId });
        return;
      }
      if (readMatch) {
        z.object({})
          .strict()
          .parse(await body(req));
        jsonDashboard(res, 200, dashboard(decodeURIComponent(readMatch[1]!)));
        return;
      }
      if (path === "/api/schemas" && method === "GET") {
        json(res, 200, { names: inputSchemaNameSchema.options });
        return;
      }
      const schemaMatch = path.match(/^\/api\/schemas\/([^/]+)$/);
      if (schemaMatch && method === "GET") {
        json(
          res,
          200,
          describeInputSchema(
            inputSchemaNameSchema.parse(decodeURIComponent(schemaMatch[1]!)),
          ),
        );
        return;
      }
      if (path === "/api/connectors" && method === "GET") {
        json(
          res,
          200,
          dependencies.executor
            ? [{ id: "custom", schemes: [], capabilities: null }]
            : routing.list(),
        );
        return;
      }
      if (path === "/api/connections" && method === "GET") {
        json(
          res,
          200,
          state.connections.map(({ id, name }) => ({ id, name })),
        );
        return;
      }
      if (path === "/api/connections" && method === "POST") {
        const input = connectionInput.parse(await body(req));
        executor.validateConnection(input.connectionString);
        const record = {
          id: randomUUID(),
          name: input.name,
          secret: encrypt(input.connectionString, key),
        };
        await mutate((next) => next.connections.push(record));
        json(res, 201, { id: record.id, name: record.name });
        return;
      }
      const connectionUpdate = path.match(/^\/api\/connections\/([^/]+)$/);
      if (connectionUpdate && method === "PUT") {
        const cid = decodeURIComponent(connectionUpdate[1]!);
        const before = connection(cid);
        const input = connectionUpdateInput.parse(await body(req));
        let discovered: Catalog | undefined;
        if (input.connectionString !== undefined) {
          executor.validateConnection(input.connectionString);
          discovered = await withCredential(
            input.connectionString,
            async (credential) => {
              await executor.test(credential);
              return executor.catalog(credential);
            },
          );
        }
        const result = await mutate((next) => {
          const current = next.connections.find((c) => c.id === cid);
          if (!current)
            fail(404, "NOT_FOUND", "Connection was removed while updating");
          if (current!.secret !== before.secret)
            fail(
              409,
              "CONNECTION_CHANGED",
              "Connection changed; retry the update",
            );
          if (discovered) {
            const affected = next.datasets.filter(
              (d) => d.connectionId === cid,
            );
            const incompatible = affected.filter((d) => {
              const table = discovered!.tables.find(
                (t) => t.schema === d.schema && t.name === d.table,
              );
              return (
                !table ||
                d.columns.some(
                  (column) => !table.columns.some((c) => c.name === column),
                )
              );
            });
            if (incompatible.length)
              throw new ApiError(
                409,
                "INCOMPATIBLE_CONNECTION",
                "Existing dataset relations or columns are inaccessible",
                { datasetIds: incompatible.map((d) => d.id) },
              );
            current!.secret = encrypt(input.connectionString!, key);
            const ids = new Set(affected.map((d) => d.id));
            for (const saved of next.dashboards) {
              if (saved.charts.some((chart) => ids.has(chart.query.datasetId)))
                saved.updatedAt = new Date(
                  Math.max(Date.now(), Date.parse(saved.updatedAt) + 1),
                ).toISOString();
            }
          }
          if (input.name !== undefined) current!.name = input.name;
          return { id: current!.id, name: current!.name };
        });
        json(res, 200, result);
        return;
      }
      const connMatch = path.match(
        /^\/api\/connections\/([^/]+)\/(test|catalog|connector)$/,
      );
      if (connMatch && method === "GET" && connMatch[2] === "connector") {
        const stored = connection(decodeURIComponent(connMatch[1]!));
        json(
          res,
          200,
          dependencies.executor
            ? { id: "custom", schemes: [], capabilities: null }
            : routing.describe(decrypt(stored.secret, key)),
        );
        return;
      }
      if (connMatch && method === "POST" && connMatch[2] === "test") {
        await database(decodeURIComponent(connMatch[1]!), (credential) =>
          executor.test(credential),
        );
        json(res, 200, { ok: true });
        return;
      }
      if (connMatch && method === "GET" && connMatch[2] === "catalog") {
        json(res, 200, await catalog(decodeURIComponent(connMatch[1]!)));
        return;
      }
      const datasetCheck = path.match(/^\/api\/datasets\/([^/]+)\/check$/);
      if (datasetCheck && method === "POST") {
        z.object({})
          .strict()
          .parse(await body(req));
        const did = decodeURIComponent(datasetCheck[1]!);
        const before = dataset(did);
        const originalSecret = connection(before.connectionId).secret;
        const discovered = await catalog(before.connectionId);
        const current = dataset(did);
        if (JSON.stringify(current) !== JSON.stringify(before))
          fail(
            409,
            "DATASET_CHANGED",
            "Dataset changed during discovery; reload and retry the check",
          );
        if (connection(current.connectionId).secret !== originalSecret)
          fail(
            409,
            "CONNECTION_CHANGED",
            "Connection changed during discovery; retry the check",
          );
        const table = discovered.tables.find(
          (t) => t.schema === current.schema && t.name === current.table,
        );
        const availableColumns = table?.columns ?? [];
        const missingColumns = current.columns.filter(
          (column) => !availableColumns.some((c) => c.name === column),
        );
        json(res, 200, {
          datasetId: did,
          checkedAt: new Date().toISOString(),
          status: !table || missingColumns.length ? "drifted" : "ok",
          relationAvailable: !!table,
          missingColumns,
          availableColumns,
          unregisteredColumns: availableColumns
            .filter((c) => !current.columns.includes(c.name))
            .map((c) => c.name),
          dependentDashboards: state.dashboards
            .filter((d) => d.charts.some((c) => c.query.datasetId === did))
            .map((d) => ({
              id: d.id,
              title: d.title,
              chartIds: d.charts
                .filter((c) => c.query.datasetId === did)
                .map((c) => c.id),
            })),
        });
        return;
      }
      if (path === "/api/datasets" && method === "GET") {
        json(res, 200, state.datasets);
        return;
      }
      if (path === "/api/datasets" && method === "POST") {
        const input = datasetInput.parse(await body(req));
        if (new Set(input.columns).size !== input.columns.length)
          fail(400, "INVALID_DATASET", "Columns must be unique");
        const originalSecret = connection(input.connectionId).secret;
        const table = (await catalog(input.connectionId)).tables.find(
          (t) => t.schema === input.schema && t.name === input.table,
        );
        if (
          !table ||
          input.columns.some((c) => !table.columns.some((tc) => tc.name === c))
        )
          fail(
            400,
            "INVALID_DATASET",
            "Relation or selected columns do not exist or are inaccessible",
          );
        const record = { id: randomUUID(), ...input };
        await mutate((next) => {
          if (!next.connections.some((c) => c.id === input.connectionId))
            fail(
              404,
              "NOT_FOUND",
              "Connection was removed while registering dataset",
            );
          if (
            next.connections.find((c) => c.id === input.connectionId)!
              .secret !== originalSecret
          )
            fail(
              409,
              "CONNECTION_CHANGED",
              "Connection changed; retry dataset registration",
            );
          next.datasets.push(record);
        });
        json(res, 201, record);
        return;
      }
      const datasetUpdate = path.match(/^\/api\/datasets\/([^/]+)$/);
      if (datasetUpdate && method === "PUT") {
        const did = decodeURIComponent(datasetUpdate[1]!);
        const before = dataset(did);
        const input = datasetInput.parse(await body(req));
        if (new Set(input.columns).size !== input.columns.length)
          fail(400, "INVALID_DATASET", "Columns must be unique");
        const source = connection(input.connectionId);
        const table = (await catalog(input.connectionId)).tables.find(
          (t) => t.schema === input.schema && t.name === input.table,
        );
        if (
          !table ||
          input.columns.some(
            (column) => !table.columns.some((c) => c.name === column),
          )
        )
          fail(
            400,
            "INVALID_DATASET",
            "Relation or selected columns do not exist or are inaccessible",
          );
        const record = { id: did, ...input };
        await mutate((next) => {
          const index = next.datasets.findIndex((d) => d.id === did);
          if (index < 0)
            fail(404, "NOT_FOUND", "Dataset was removed while updating");
          if (JSON.stringify(next.datasets[index]) !== JSON.stringify(before))
            fail(
              409,
              "DATASET_CHANGED",
              "Dataset changed; reload and retry the update",
            );
          if (
            next.connections.find((c) => c.id === input.connectionId)
              ?.secret !== source.secret
          )
            fail(
              409,
              "CONNECTION_CHANGED",
              "Connection changed; retry the dataset update",
            );
          const affected = next.dashboards.filter((d) =>
            d.charts.some((c) => c.query.datasetId === did),
          );
          const invalid: string[] = [];
          for (const saved of affected) {
            try {
              validateDashboard(saved, (id) =>
                id === did ? record : next.datasets.find((d) => d.id === id)!,
              );
            } catch (error) {
              if (!(error instanceof ApiError)) throw error;
              invalid.push(saved.id);
            }
          }
          if (invalid.length)
            throw new ApiError(
              409,
              "DATASET_IN_USE",
              "Dataset update would invalidate saved dashboards; update those dashboards first",
              { dashboardIds: invalid },
            );
          const changed =
            before.connectionId !== input.connectionId ||
            before.schema !== input.schema ||
            before.table !== input.table ||
            JSON.stringify(before.columns) !== JSON.stringify(input.columns);
          next.datasets[index] = record;
          if (changed)
            for (const saved of affected)
              saved.updatedAt = new Date(
                Math.max(Date.now(), Date.parse(saved.updatedAt) + 1),
              ).toISOString();
        });
        json(res, 200, record);
        return;
      }
      if (path === "/api/query/validate" && method === "POST") {
        const input = querySchema.parse(await body(req));
        const ds = dataset(input.datasetId);
        executor.validateQuery(input, ds);
        json(res, 200, {
          valid: true,
          datasetId: ds.id,
          outputFields: queryOutputFields(input, ds.columns),
          databaseExecuted: false,
        });
        return;
      }
      if (path === "/api/dashboards/validate" && method === "POST") {
        const input = dashboardInputSchema.parse(await body(req));
        validateDashboard(input);
        json(res, 200, {
          valid: true,
          databaseExecuted: false,
          charts: input.charts.map((chart) => ({
            id: chart.id,
            datasetId: chart.query.datasetId,
            outputFields: queryOutputFields(
              chart.query,
              dataset(chart.query.datasetId).columns,
            ),
          })),
        });
        return;
      }
      if (path === "/api/query" && method === "POST") {
        json(res, 200, await execute(querySchema.parse(await body(req))));
        return;
      }
      if (path === "/api/dashboards" && method === "GET") {
        json(res, 200, state.dashboards);
        return;
      }
      if (path === "/api/dashboards" && method === "POST") {
        const input = dashboardInputSchema.parse(await body(req));
        validateDashboard(input);
        const now = new Date().toISOString();
        const record = {
          ...input,
          id: randomUUID(),
          createdAt: now,
          updatedAt: now,
        };
        await mutate((next) => {
          validateDashboard(input);
          next.dashboards.push(record);
        });
        jsonDashboard(res, 201, record);
        return;
      }
      if (dashMatch) {
        const did = decodeURIComponent(dashMatch[1]!);
        const saved = dashboard(did);
        if (method === "GET" && !dashMatch[2]) {
          jsonDashboard(res, 200, saved);
          return;
        }
        if (method === "PUT" && !dashMatch[2]) {
          const condition = req.headers["if-match"];
          let expectedRevision: string | undefined;
          if (condition !== undefined) {
            if (
              typeof condition !== "string" ||
              !condition.startsWith('"') ||
              !condition.endsWith('"')
            )
              fail(
                400,
                "INVALID_PRECONDITION",
                "If-Match must contain one quoted updatedAt revision",
              );
            const parsed = z
              .string()
              .datetime()
              .safeParse((condition as string).slice(1, -1));
            if (!parsed.success)
              fail(
                400,
                "INVALID_PRECONDITION",
                "If-Match must contain one quoted updatedAt revision",
              );
            expectedRevision = parsed.data;
          }
          const input = dashboardInputSchema.parse(await body(req));
          validateDashboard(input);
          const record = {
            ...input,
            id: saved.id,
            createdAt: saved.createdAt,
            updatedAt: new Date(
              Math.max(Date.now(), Date.parse(saved.updatedAt) + 1),
            ).toISOString(),
          };
          await mutate((next) => {
            const index = next.dashboards.findIndex((d) => d.id === did);
            if (index < 0)
              fail(404, "NOT_FOUND", "Dashboard was removed while updating");
            const currentRevision = next.dashboards[index]!.updatedAt;
            if (
              expectedRevision !== undefined &&
              currentRevision !== expectedRevision
            )
              throw new ApiError(
                412,
                "REVISION_CONFLICT",
                "Dashboard changed. Reload it and merge your changes before retrying.",
                { currentRevision },
              );
            validateDashboard(input);
            record.updatedAt = new Date(
              Math.max(
                Date.now(),
                Date.parse(next.dashboards[index]!.updatedAt) + 1,
              ),
            ).toISOString();
            next.dashboards[index] = record;
          });
          jsonDashboard(res, 200, record);
          return;
        }
        if (method === "POST" && dashMatch[2]) {
          const chart =
            saved.charts.find(
              (c) => c.id === decodeURIComponent(dashMatch[2]!),
            ) ?? fail(404, "NOT_FOUND", "Chart not found");
          const input = chartRequest.parse(await body(req));
          for (const filter of input.filters ?? [])
            if (!(saved.filters ?? []).some((f) => f.field === filter.field))
              fail(
                400,
                "INVALID_FILTER",
                "User filter field is not exposed by this dashboard",
              );
          json(
            res,
            200,
            await execute(chart.query, [
              ...(input.filters ?? []),
              ...(claims?.rowFilters ?? []),
            ]),
          );
          return;
        }
      }
      const embedMatch = path.match(/^\/api\/dashboards\/([^/]+)\/embed$/);
      if (embedMatch && method === "POST") {
        const saved = dashboard(decodeURIComponent(embedMatch[1]!));
        const input = embedInputSchema.parse(await body(req));
        for (const chart of saved.charts)
          executor.validateQuery(
            chart.query,
            dataset(chart.query.datasetId),
            input.rowFilters ?? [],
          );
        const exp = Math.floor(Date.now() / 1000) + (input.expiresIn ?? 900);
        const token = sign({
          v: 1,
          dashboardId: saved.id,
          exp,
          allowedOrigins: input.allowedOrigins,
          rowFilters: input.rowFilters ?? [],
          revision: saved.updatedAt,
        });
        json(res, 200, {
          token,
          expiresAt: new Date(exp * 1000).toISOString(),
          url:
            config.publicAppUrl.replace(/\/$/, "") +
            "/embed/" +
            saved.id +
            "#token=" +
            encodeURIComponent(token),
        });
        return;
      }
      fail(404, "NOT_FOUND", "Route not found");
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (error instanceof ZodError) {
        json(res, 400, {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid request",
            details: error.issues.map((i) => ({
              path: i.path,
              message: i.message,
            })),
          },
        });
      } else if (error instanceof ApiError) {
        json(res, error.status, {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details ? { details: error.details } : {}),
          },
        });
      } else {
        json(res, 500, {
          error: { code: "INTERNAL_ERROR", message: "Internal server error" },
        });
      }
    } finally {
      activeRequests--;
      releaseWhenDrained();
    }
  });
  server.once("close", () => {
    closed = true;
    releaseWhenDrained();
  });
  server.on("error", () => {
    if (!server.listening) {
      closed = true;
      releaseWhenDrained();
    }
  });
  // A closed server's in-memory state cannot safely be reused after another writer.
  const listen = server.listen;
  let attemptedListen = false;
  Object.defineProperty(server, "listen", {
    value: function (...args: unknown[]) {
      if (attemptedListen || closed)
        throw new Error("Create a new server instance before listening again");
      attemptedListen = true;
      return Reflect.apply(listen, server, args);
    },
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  return server;
}
export async function startServer(overrides: Partial<ServerConfig> = {}) {
  const config = loadConfig(overrides);
  const server = await createServer(config);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.port, () => {
      server.off("error", reject);
      resolve();
    });
  });
  return server;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  startServer()
    .then((s) => {
      for (const signal of ["SIGINT", "SIGTERM"] as const) {
        process.once(signal, () => {
          s.close(() => {
            process.exitCode = 0;
          });
          s.closeIdleConnections();
        });
      }
      console.log(
        `Flashboard API listening on ${(s.address() as import("node:net").AddressInfo).port}`,
      );
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
