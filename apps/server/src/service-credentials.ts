import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type { State } from "./metadata.js";
import { fail } from "./errors.js";
import type {
  ServiceCredential,
  ServiceCredentialInput,
  ServiceScope,
} from "@flash_board/schema";
export type StoredServiceCredential = NonNullable<
  State["serviceCredentials"]
>[number];
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export function publicCredential({
  tokenHash: _,
  ...record
}: StoredServiceCredential): ServiceCredential {
  return record;
}
export function issueServiceCredential(input: ServiceCredentialInput) {
  const id = randomUUID();
  const token = `fbsvc_${id}_${randomBytes(32).toString("base64url")}`;
  const { expiresIn, ...definition } = input;
  const now = Date.now();
  const record: StoredServiceCredential = {
    ...definition,
    id,
    tokenHash: hash(token),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + expiresIn * 1000).toISOString(),
  };
  return { record, token };
}
export function authenticateService(
  token: string,
  state: State,
): StoredServiceCredential {
  const match = /^fbsvc_([a-f0-9-]{36})_[A-Za-z0-9_-]{43}$/.exec(token);
  const record =
    match && state.serviceCredentials?.find((c) => c.id === match[1]);
  if (
    !record ||
    record.revokedAt ||
    Date.parse(record.expiresAt) <= Date.now() ||
    !timingSafeEqual(
      Buffer.from(record.tokenHash, "hex"),
      Buffer.from(hash(token), "hex"),
    )
  )
    fail(401, "UNAUTHORIZED", "Invalid, expired or revoked service credential");
  return record!;
}

/** Explicit allowlist: a future route is inaccessible to service credentials until mapped. */
export function requiredServiceScopes(
  method: string,
  path: string,
): ServiceScope[] | undefined {
  if (method === "GET" && path === "/api/operations")
    return ["operations:read"];
  if (
    (method === "GET" &&
      /^\/api\/(?:dashboards\/[^/]+\/)?runs(?:\/[^/]+)?$/.test(path)) ||
    (method === "POST" &&
      /^\/api\/(?:dashboards\/[^/]+\/)?runs\/[^/]+\/cancel$/.test(path))
  )
    return ["queries:execute"];
  if (method === "GET" && /^\/api\/(drafts|releases)(?:\/[^/]+)?$/.test(path))
    return ["releases:read", "datasets:read", "dashboards:read"];
  if (method === "POST" && /^\/api\/drafts\/[^/]+\/project-preview$/.test(path))
    return [
      "releases:read",
      "releases:write",
      "datasets:read",
      "dashboards:read",
      "queries:execute",
    ];
  if (method === "POST" && /^\/api\/drafts\/[^/]+\/embed$/.test(path))
    return [
      "releases:read",
      "datasets:read",
      "dashboards:read",
      "queries:execute",
      "embeds:write",
    ];
  if (
    method === "POST" &&
    /^\/api\/drafts\/[^/]+\/(check|preview|review)$/.test(path)
  )
    return [
      "releases:read",
      "datasets:read",
      "dashboards:read",
      "queries:execute",
    ];
  if (
    method === "POST" &&
    (/^\/api\/drafts\/[^/]+\/publish$/.test(path) ||
      /^\/api\/releases\/[^/]+\/rollback$/.test(path))
  )
    return [
      "releases:publish",
      "datasets:read",
      "dashboards:read",
      "queries:execute",
    ];
  if (
    (method === "POST" && path === "/api/drafts") ||
    (["PUT", "DELETE"].includes(method) && /^\/api\/drafts\/[^/]+$/.test(path))
  )
    return ["releases:write", "datasets:read", "dashboards:read"];
  if (
    method === "GET" &&
    /^\/api\/assets\/(dataset|semanticView|dashboard)\/[^/]+\/(?:history(?:\/[1-9][0-9]*)?|diff)$/.test(
      path,
    )
  )
    return path.includes("/assets/dashboard/")
      ? ["dashboards:read", "datasets:read"]
      : ["datasets:read"];
  if (method === "POST" && /^\/api\/semantic-views\/[^/]+\/check$/.test(path))
    return ["datasets:read", "queries:execute"];
  if (
    method === "GET" &&
    (path === "/api/metrics" ||
      /^\/api\/semantic-views\/[^/]+\/metrics\/[^/]+$/.test(path) ||
      /^\/api\/semantic-views(?:\/[^/]+(?:\/usage)?)?$/.test(path) ||
      /^\/api\/assets\/semanticView\/[^/]+$/.test(path))
  )
    return ["datasets:read"];
  if (
    (method === "POST" && path === "/api/semantic-views") ||
    (["PUT", "DELETE"].includes(method) &&
      /^\/api\/semantic-views\/[^/]+$/.test(path))
  )
    return ["datasets:write"];
  if (method === "POST" && path === "/api/sql/validate")
    return ["datasets:write"];
  if (method === "POST" && path === "/api/sql/preview")
    return ["datasets:write", "queries:execute"];
  if (method === "GET" && /^\/api\/assets\/dataset\/[^/]+$/.test(path))
    return ["datasets:read"];
  if (method === "GET" && /^\/api\/assets\/dashboard\/[^/]+$/.test(path))
    return ["dashboards:read"];
  if (
    method === "GET" &&
    /^\/api\/(schemas(?:\/[^/]+)?|connectors)$/.test(path)
  )
    return [];
  if (
    method === "GET" &&
    /^\/api\/connections(?:\/[^/]+\/(?:catalog|connector))?$/.test(path)
  )
    return ["catalog:read"];
  if (method === "POST" && /^\/api\/connections\/[^/]+\/test$/.test(path))
    return ["catalog:read"];
  if (
    (method === "POST" && path === "/api/connections") ||
    (["PUT", "DELETE"].includes(method) &&
      /^\/api\/connections\/[^/]+$/.test(path))
  )
    return ["connections:write"];
  if (
    (method === "GET" && path === "/api/datasets") ||
    (method === "POST" && /^\/api\/datasets\/[^/]+\/check$/.test(path))
  )
    return ["datasets:read"];
  if (
    (method === "POST" && path === "/api/datasets") ||
    (["PUT", "DELETE"].includes(method) &&
      /^\/api\/datasets\/[^/]+$/.test(path))
  )
    return ["datasets:write"];
  if (method === "POST" && path === "/api/query/validate")
    return ["datasets:read"];
  if (method === "GET" && /^\/api\/query\/traces\/[^/]+$/.test(path))
    return [
      "datasets:read",
      "dashboards:read",
      "queries:execute",
      "releases:read",
    ];
  if (method === "POST" && path === "/api/query/diagnose")
    return ["datasets:read", "queries:execute"];
  if (method === "POST" && path === "/api/query") return ["queries:execute"];
  if (
    method === "POST" &&
    /^\/api\/dashboards\/[^/]+\/charts\/[^/]+\/query$/.test(path)
  )
    return ["dashboards:read", "queries:execute"];
  if (
    (method === "GET" && /^\/api\/dashboards(?:\/[^/]+)?$/.test(path)) ||
    (method === "POST" && /^\/api\/dashboards\/[^/]+\/read$/.test(path))
  )
    return ["dashboards:read"];
  if (
    (method === "POST" &&
      ["/api/dashboards", "/api/dashboards/validate"].includes(path)) ||
    (["PUT", "DELETE"].includes(method) &&
      /^\/api\/dashboards\/[^/]+$/.test(path))
  )
    return ["dashboards:write"];
  if (
    method === "POST" &&
    /^\/api\/dashboards\/[^/]+\/embed(?:\/revoke|\/sessions\/revoke)?$/.test(
      path,
    )
  )
    return ["embeds:write"];
  return undefined;
}
export function checkServiceScopes(
  record: StoredServiceCredential,
  method: string,
  path: string,
) {
  const scopes = requiredServiceScopes(method, path);
  if (!scopes || scopes.some((s) => !record.scopes.includes(s)))
    fail(
      403,
      "INSUFFICIENT_SCOPE",
      "Service credential does not permit this operation",
    );
}
export function visibleConnection(
  record: StoredServiceCredential | undefined,
  id: string,
) {
  return (
    !record || record.connectionIds === "*" || record.connectionIds.includes(id)
  );
}
export function visibleDashboard(
  record: StoredServiceCredential | undefined,
  state: State,
  dashboard: State["dashboards"][number],
) {
  return (
    !record ||
    dashboard.charts.every((c) => {
      const ds = state.datasets.find((d) => d.id === c.query.datasetId);
      return !!ds && visibleConnection(record, ds.connectionId);
    })
  );
}
export function authorizeServiceResources(
  record: StoredServiceCredential,
  state: State,
  method: string,
  path: string,
  body?: unknown,
) {
  const deny = () =>
    fail(
      403,
      "RESOURCE_FORBIDDEN",
      "Service credential does not permit access to this resource",
    );
  const connection = (id: unknown) => {
    if (typeof id === "string" && !visibleConnection(record, id)) deny();
  };
  const dataset = (id: unknown) => {
    const ds = state.datasets.find((d) => d.id === id);
    if (ds) connection(ds.connectionId);
  };
  const resource =
    /^\/api\/(connections|datasets|dashboards|semantic-views)\/([^/]+)/.exec(
      path,
    );
  if (resource) {
    const id = decodeURIComponent(resource[2]!);
    if (resource[1] === "connections") connection(id);
    if (resource[1] === "datasets") dataset(id);
    if (resource[1] === "semantic-views") {
      const view = state.semanticViews?.find((v) => v.id === id);
      if (view) dataset(view.datasetId);
    }
    if (
      resource[1] === "dashboards" &&
      !(path === "/api/dashboards/validate" && method === "POST")
    ) {
      const dash = state.dashboards.find((d) => d.id === id);
      if (dash && !visibleDashboard(record, state, dash)) deny();
    }
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return;
  const input = body as Record<string, unknown>;
  if (
    ["POST", "PUT"].includes(method) &&
    /^\/api\/dashboards(?:\/[^/]+)?$/.test(path) &&
    Array.isArray(input.charts) &&
    input.charts.some(
      (chart) =>
        chart && typeof chart === "object" && chart.showExplanation === true,
    ) &&
    !record.scopes.includes("datasets:read")
  )
    fail(
      403,
      "INSUFFICIENT_SCOPE",
      "Publishing chart explanations requires datasets:read",
    );
  if (
    path === "/api/semantic-views" ||
    (method === "PUT" && /^\/api\/semantic-views\/[^/]+$/.test(path))
  ) {
    dataset(input.datasetId);
    if (Array.isArray(input.relationships))
      for (const relation of input.relationships) {
        const view = state.semanticViews?.find(
          (v) => v.id === relation?.targetViewId,
        );
        if (view) dataset(view.datasetId);
      }
  }
  if (
    method === "PUT" &&
    resource?.[1] === "connections" &&
    input.connectionString !== undefined &&
    state.datasets.some(
      (d) => d.connectionId === decodeURIComponent(resource[2]!) && d.sql,
    ) &&
    (!record.scopes.includes("datasets:write") ||
      !record.scopes.includes("queries:execute"))
  )
    fail(
      403,
      "INSUFFICIENT_SCOPE",
      "SQL connection validation requires datasets:write and queries:execute",
    );
  if (
    input.sql &&
    ((method === "POST" && path === "/api/datasets") ||
      (method === "PUT" && /^\/api\/datasets\/[^/]+$/.test(path))) &&
    !record.scopes.includes("queries:execute")
  )
    fail(
      403,
      "INSUFFICIENT_SCOPE",
      "SQL dataset registration executes validation and requires queries:execute",
    );
  if (
    path === "/api/sql/validate" ||
    path === "/api/sql/preview" ||
    path === "/api/datasets" ||
    (method === "PUT" && /^\/api\/datasets\/[^/]+$/.test(path))
  )
    connection(input.connectionId);
  if (
    path === "/api/query" ||
    path === "/api/query/validate" ||
    path === "/api/query/diagnose"
  )
    dataset(input.datasetId);
  if (
    path === "/api/dashboards" ||
    path === "/api/dashboards/validate" ||
    (method === "PUT" && /^\/api\/dashboards\/[^/]+$/.test(path))
  ) {
    if (Array.isArray(input.charts))
      for (const chart of input.charts) dataset(chart?.query?.datasetId);
  }
}
