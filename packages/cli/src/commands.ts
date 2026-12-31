import { parseAdd } from "./add-plan.js";
import { controls } from "./consent.js";
import { ApiError } from "@flash_board/client";

interface Command {
  path: readonly string[];
  required: readonly string[];
  optional?: readonly string[];
  revision?: boolean;
  version?: boolean;
}
const commands: readonly Command[] = [
  ...controls.map((action) => ({
    path: ["telemetry", action],
    required: [],
    optional: action === "enable" ? ["relay-url"] : [],
  })),
  {
    path: ["preview"],
    required: [
      "environment",
      "dashboard-key",
      "new-review-file",
      "new-private-session-file",
    ],
    optional: ["directory"],
  },
  {
    path: ["apply"],
    required: ["environment", "review-file", "approved-sha256"],
    optional: ["directory"],
  },
  {
    path: ["rollback"],
    required: ["environment", "review-file", "approved-sha256"],
  },
  { path: ["pull"], required: ["environment"], optional: ["directory"] },
  { path: ["plan"], required: ["environment"], optional: ["directory"] },
  { path: ["test"], required: [], optional: ["directory"] },
  { path: ["validate"], required: [], optional: ["directory"] },
  { path: ["version"], required: [] },
  { path: ["drafts", "list"], required: [] },
  { path: ["drafts", "get"], required: ["id"] },
  { path: ["drafts", "create"], required: ["file|-"] },
  {
    path: ["drafts", "update"],
    required: ["id", "file|-", "expected-version"],
  },
  {
    path: ["drafts", "project-preview"],
    required: ["id", "options-file|-", "new-session-file"],
  },
  {
    path: ["drafts", "embed"],
    required: ["id", "options-file|-", "new-session-file"],
  },
  { path: ["drafts", "delete"], required: ["id", "expected-version"] },
  ...["check", "preview", "publish"].map((action) => ({
    path: ["drafts", action],
    required: ["id", "options-file|-"],
  })),
  { path: ["runs", "list"], required: [] },
  { path: ["runs", "get"], required: ["request-id"] },
  { path: ["runs", "cancel"], required: ["request-id"] },
  { path: ["releases", "list"], required: [] },
  { path: ["releases", "get"], required: ["id"] },
  { path: ["releases", "rollback"], required: ["id", "options-file|-"] },
  { path: ["mcp"], required: [] },
  { path: ["health"], required: [] },
  { path: ["doctor"], required: [] },
  { path: ["audit"], required: [], optional: ["after-sequence"] },
  { path: ["asset", "dataset"], required: ["id"] },
  ...["dataset", "semanticView", "dashboard"].flatMap((kind): Command[] => [
    { path: ["history", "list", kind], required: ["id"] },
    { path: ["history", "get", kind], required: ["id", "version"] },
    {
      path: ["history", "diff", kind],
      required: ["id", "from-version", "to-version"],
    },
    {
      path: ["history", "restore", kind],
      required: ["id", "version", "restore-options-file|-"],
    },
  ]),
  { path: ["asset", "semanticView"], required: ["id"] },
  { path: ["views", "list"], required: [], optional: ["search"] },
  { path: ["metrics", "list"], required: [], optional: ["options-file|-"] },
  { path: ["metrics", "get"], required: ["view-id", "metric-id"] },
  { path: ["views", "get"], required: ["id"] },
  { path: ["views", "usage"], required: ["id"] },
  { path: ["views", "check"], required: ["id"], optional: ["context-file|-"] },
  { path: ["views", "create"], required: ["file|-"] },
  { path: ["views", "update"], required: ["id", "file|-"], version: true },
  { path: ["views", "delete"], required: ["id"] },
  { path: ["asset", "dashboard"], required: ["id"] },
  { path: ["credentials", "list"], required: [] },
  {
    path: ["credentials", "create"],
    required: ["file|-", "new-private-output-file"],
  },
  { path: ["credentials", "revoke"], required: ["id"] },
  { path: ["connectors"], required: [] },
  { path: ["schemas"], required: [] },
  {
    path: ["schema"],
    required: [
      "query|queryExecution|chartQuery|dashboard|connection|connectionUpdate|dataset|embed|serviceCredential|sqlValidate|sqlPreview|semanticView|semanticCheck|metricSearch|assetRestore|releaseDraft|releaseOptions|draftPreview|draftEmbed",
    ],
  },
  { path: ["init"], required: ["new-directory"] },
  { path: ["init-oidc"], required: ["new-directory"] },
  { path: ["demo-controls"], required: ["new-directory"] },
  { path: ["demo"], required: ["new-directory"] },
  { path: ["deploy"], required: ["new-directory"] },
  { path: ["example"], required: ["dataset-id"] },
  { path: ["connect"], required: ["name"] },
  { path: ["catalog"], required: ["connection-id"] },
  ...["connections", "datasets", "dashboard"].flatMap((resource): Command[] => [
    { path: [resource, "list"], required: [] },
    { path: [resource, "create"], required: ["file|-"] },
    { path: [resource, "delete"], required: ["id"] },
    {
      path: [resource, "update"],
      required: ["id", "file|-"],
      ...(resource === "dashboard" ? { revision: true } : {}),
      ...(["datasets", "dashboard"].includes(resource)
        ? { version: true }
        : {}),
    },
  ]),
  { path: ["connections", "test"], required: ["id"] },
  { path: ["connections", "connector"], required: ["id"] },
  {
    path: ["datasets", "check"],
    required: ["id"],
    optional: ["validation-file|-"],
  },
  { path: ["dashboard", "get"], required: ["id"] },
  { path: ["dashboard", "validate"], required: ["file|-"] },
  { path: ["dashboard", "check"], required: ["file|-"] },
  {
    path: ["dashboard", "revoke-session"],
    required: ["dashboard-id", "target-file|-"],
  },
  { path: ["dashboard", "revoke-embeds"], required: ["dashboard-id"] },
  { path: ["sql", "validate"], required: ["file|-"] },
  { path: ["sql", "preview"], required: ["file|-"] },
  { path: ["query", "trace"], required: ["request-id"] },
  { path: ["query", "diagnose"], required: ["file|-"] },
  { path: ["query", "validate"], required: ["file|-"] },
  { path: ["query"], required: ["file|-"] },
  { path: ["embed"], required: ["dashboard-id", "file|-"] },
  {
    path: ["chart", "query"],
    required: ["dashboard-id", "chart-id"],
    optional: ["chart-input-file|-"],
  },
  {
    path: ["chart", "page"],
    required: ["dashboard-id", "chart-id", "zero-based-page"],
    optional: ["chart-input-file|-"],
  },
  {
    path: ["chart", "export"],
    required: ["dashboard-id", "chart-id", "new-csv-file"],
    optional: ["chart-input-file|-"],
  },
];
function syntax(command: Command): string {
  return [
    ...command.path,
    ...command.required.map((name) => `<${name}>`),
    ...(command.optional ?? []).map((name) => `[${name}]`),
    ...(command.revision
      ? ["(--if-revision <updatedAt> | --if-version <version>)"]
      : command.version
        ? ["--if-version <version>"]
        : []),
  ].join(" ");
}
export const commandSyntax = [
  ...commands.map(syntax),
  "add [dashboard|chart|analytics-api|ai-usage|customer-analytics|revenue|tenant-dashboard] [--dir path] [--demo [--port port]] [--interactive | --json] [--diff] [--dry-run | --apply digest]",
  "undo [--dir path] [--json] [--dry-run | --apply digest]",
  "run-app [--dir path]",
];

/** Validate the whole invocation before credentials, input reads or side effects. */
export function parseInvocation(
  input: readonly string[],
  parsed?: (operation: string) => void,
): string[] {
  const args = [...input];
  if (["add", "undo", "run-app"].includes(args[0])) {
    parseAdd(args);
    parsed?.(args[0]);
    return args;
  }
  if (args[0] === "--version") args[0] = "version";
  if (args[0] === "dataset") args[0] = "datasets";
  if (args[0] === "dashboards") args[0] = "dashboard";
  if (!args.length) return args;
  if (["help", "--help", "-h"].includes(args[0])) {
    if (args.length === 1) return args;
    throw new ApiError(0, "USAGE_ERROR", "Help accepts no arguments.");
  }
  // Prefer a specific subcommand over a positional-input command (query).
  const command = commands
    .filter((candidate) => candidate.path.every((part, i) => args[i] === part))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (!command)
    throw new ApiError(
      0,
      "USAGE_ERROR",
      "Unknown command or action. Use help for commands.",
    );
  const values = args.slice(command.path.length);
  const minimum = command.required.length;
  const ordinary =
    values.length >= minimum &&
    values.length <= minimum + (command.optional?.length ?? 0);
  const revision =
    (command.revision || command.version) &&
    values.length === minimum + 2 &&
    ((command.version && values[minimum] === "--if-version") ||
      (command.revision && values[minimum] === "--if-revision"));
  if (command.version && ordinary)
    throw new ApiError(
      428,
      "PRECONDITION_REQUIRED",
      "Read the asset version and pass --if-version (or dashboard --if-revision); do not overwrite unseen changes.",
    );
  if ((!ordinary && !revision) || values.some((value) => value.length === 0))
    throw new ApiError(
      0,
      "USAGE_ERROR",
      "Arguments do not match the command syntax.",
      { usage: "flashboard " + syntax(command) },
    );
  if (
    command.version &&
    revision &&
    values[minimum] === "--if-version" &&
    (!/^[1-9][0-9]*$/.test(values[minimum + 1]!) ||
      !Number.isSafeInteger(Number(values[minimum + 1])))
  )
    throw new ApiError(
      0,
      "USAGE_ERROR",
      "Asset version must be a positive safe integer",
    );
  if (
    args[0] === "audit" &&
    args[1] !== undefined &&
    (!/^\d+$/.test(args[1]) || !Number.isSafeInteger(Number(args[1])))
  )
    throw new ApiError(
      0,
      "USAGE_ERROR",
      "Audit cursor must be a nonnegative safe integer",
    );
  if (args[0] === "history" && args[1] !== "list") {
    for (const value of [args[4], ...(args[1] === "diff" ? [args[5]] : [])])
      if (
        !value ||
        !/^[1-9][0-9]*$/.test(value) ||
        !Number.isSafeInteger(Number(value))
      )
        throw new ApiError(
          0,
          "USAGE_ERROR",
          "History versions must be positive safe integers",
        );
  }
  if (args[0] === "drafts" && ["update", "delete"].includes(args[1] ?? "")) {
    const v = args[args.length - 1];
    if (!v || !/^[1-9][0-9]*$/.test(v) || !Number.isSafeInteger(Number(v)))
      throw new ApiError(
        0,
        "USAGE_ERROR",
        "Draft versions must be positive safe integers",
      );
  }
  parsed?.(command.path.join("_"));
  return args;
}
