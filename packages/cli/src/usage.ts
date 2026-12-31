// The authoring clients and the collector share this closed wire contract.
// No command line, path, input, error or result object belongs here.
export const operations = {
  cli: [
    "init",
    "init-oidc",
    "demo",
    "demo-controls",
    "deploy",
    "add",
    "undo",
    "connect",
    "catalog",
    "datasets_create",
    "datasets_check",
    "sql_validate",
    "sql_preview",
    "views_create",
    "views_check",
    "metrics_list",
    "query",
    "query_validate",
    "query_diagnose",
    "dashboard_validate",
    "dashboard_check",
    "dashboard_create",
    "dashboard_update",
    "embed",
    "chart_query",
    "chart_export",
    "pull",
    "validate",
    "plan",
    "preview",
    "test",
    "apply",
    "rollback",
    "drafts_check",
    "drafts_preview",
    "drafts_publish",
  ],
  mcp: [
    "connect",
    "catalog",
    "dataset_create",
    "dataset_check",
    "sql_validate",
    "sql_preview",
    "view_create",
    "view_check",
    "metrics_list",
    "query",
    "query_validate",
    "query_diagnose",
    "dashboard_validate",
    "dashboard_create",
    "dashboard_update",
    "chart_query",
    "chart_export",
    "embed_create",
    "host_init",
    "test",
    "draft_check",
    "draft_preview",
    "draft_publish",
    "release_rollback",
  ],
  sdk: [
    "inspect",
    "plan",
    "plan_auto",
    "plan_query",
    "add",
    "add_auto",
    "add_query",
    "status",
    "undo",
  ],
};
export type Surface = keyof typeof operations;
export const probe = "00000000000000000000000000000001";
export const placeholder = "0".repeat(32);
export const release = /^(?:dev|\d{1,3}\.\d{1,3}\.\d{1,3})$/;
export const installation = /^[0-9a-f]{32}$/;
export const eventId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface Usage {
  id: string;
  surface: Surface;
  operation: string;
  result: string;
  version: string;
  os: string;
  arch: string;
}

const fields = [
  "id",
  "surface",
  "operation",
  "result",
  "version",
  "os",
  "arch",
];
export function validUsage(input: unknown): input is Usage {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).length !== fields.length ||
    !fields.every(
      (k) =>
        Object.hasOwn(input, k) &&
        typeof (input as Record<string, unknown>)[k] === "string",
    )
  )
    return false;
  const { id, surface, operation, result, os, arch, version } = input as Usage;
  if (
    !Object.hasOwn(operations, surface) ||
    !operations[surface].includes(operation) ||
    !installation.test(id) ||
    id === placeholder ||
    !release.test(version) ||
    !["linux", "darwin", "windows", "other"].includes(os) ||
    !["amd64", "arm64", "other"].includes(arch)
  )
    return false;
  if (result === "ok" || result === "error") return true;
  if (surface === "sdk") {
    if (operation === "inspect")
      return ["no_match", "incomplete"].includes(result);
    if (operation === "status")
      return result === "conflict" || result === "unsupported";
    return [
      "no_match",
      "ambiguous",
      "incomplete",
      "scope_mismatch",
      "unsupported",
      "conflict",
      "review_required",
      "unchanged",
    ].includes(result);
  }
  if (surface === "cli" && (operation === "add" || operation === "undo"))
    return result === "preview" || result === "unchanged";
  return (
    result === "findings" && (operation === "test" || operation === "apply")
  );
}
