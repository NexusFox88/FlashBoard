#!/usr/bin/env node
import {
  draftInputSchema,
  releaseOptionsSchema,
  draftPreviewSchema,
  draftEmbedSchema,
} from "@flash_board/schema";
import { chartQueryInputSchema } from "@flash_board/schema";
import { validateProject, pullProject, planProject } from "./project.js";
import { commandSyntax, parseInvocation } from "./commands.js";
import { firstUse } from "./first-use.js";
import { telemetryCommand, track } from "./telemetry.js";
import { diagnoseService } from "./doctor.js";
import { connectSource } from "./connect.js";
import { initOidcHost } from "./oidc.js";
import { createDemo } from "./demo.js";
import { initDeployment } from "./deploy.js";
import { initHost } from "./init.js";
import { exampleDashboard } from "./example.js";
import { readFile, writeFile, open, rm } from "node:fs/promises";
import { createReadStream } from "node:fs";
import {
  createClient,
  ApiError,
  type ConnectionInput,
  type ConnectionUpdateInput,
  type DatasetInput,
} from "@flash_board/client";
import {
  semanticViewInputSchema,
  metricSearchSchema,
  sqlValidateInputSchema,
  sqlPreviewInputSchema,
  validationIssues,
  dashboardInputSchema,
  inputSchemaNameSchema,
  embedInputSchema,
  embedSessionRevokeSchema,
  querySchema,
  queryExecutionInputSchema,
  serviceCredentialInputSchema,
  assetKindSchema,
  assetRestoreOptionsSchema,
} from "@flash_board/schema";

const usage = {
  usage: "flashboard <command> [arguments]",
  commands: commandSyntax,
  environment: {
    FLASHBOARD_TELEMETRY:
      "First interactive use defaults to Yes. Choose n to decline or s to skip. Set to 0 to suppress reporting.",
    FLASHBOARD_URL: "http://localhost:4170 (BASE_URL also accepted)",
    FLASHBOARD_TIMEOUT_MS:
      "Optional per-request deadline, integer 1–300000 milliseconds; no automatic retries",
    FLASHBOARD_CONNECTION_STRING:
      "Connector URI used by connect and MCP; never output",
    FLASHBOARD_MCP_OUTPUT_DIR:
      "Existing private directory for MCP session/CSV artifacts and generated hosts",
    PG_CONNECTION_STRING: "Legacy fallback for connect",
    FLASHBOARD_TOKEN:
      "Token override for all API commands, taking precedence over admin tokens. For scoped chart query/page/export set FLASHBOARD_ORIGIN; unset it before admin authoring.",
    FLASHBOARD_ORIGIN:
      "Exact renderer request origin for scoped commands; required by embed authorization",
    FLASHBOARD_ADMIN_TOKEN:
      "Required for admin API commands; never stored by CLI",
    ADMIN_TOKEN: "Legacy fallback for FLASHBOARD_ADMIN_TOKEN",
  },
  input:
    "Pass - to read one JSON document from stdin. stdout is JSON; failures are JSON on stderr with exit code 1. The mcp command instead reserves stdin/stdout for MCP stdio and returns tool errors through that protocol.",
};
function required(value: string | undefined, name: string): string {
  if (!value)
    throw new ApiError(
      0,
      "USAGE_ERROR",
      `Missing ${name}. Use help for commands.`,
    );
  return value;
}
async function json(path: string | undefined): Promise<unknown> {
  const source = required(path, "JSON input file or -");
  let raw: string;
  try {
    const stream = source === "-" ? process.stdin : createReadStream(source);
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of stream) {
      const buffer = Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > 1024 * 1024)
        throw new ApiError(
          0,
          "INPUT_TOO_LARGE",
          "JSON input must not exceed 1 MiB. Supply a bounded definition, not source data.",
        );
      chunks.push(buffer);
    }
    raw = Buffer.concat(chunks, bytes).toString("utf8");
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      0,
      "INPUT_ERROR",
      "Could not read the JSON input. Check the file path and permissions.",
    );
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new ApiError(
      0,
      "INVALID_JSON",
      "Input must be a single valid JSON document.",
    );
  }
}
let operation = "";
let reporting = false;
async function main() {
  const args = parseInvocation(process.argv.slice(2), (name) => {
    operation = name;
  });
  const [command, action, arg, extra] = args;
  if (!command || ["help", "--help", "-h"].includes(command)) return usage;
  if (command === "telemetry") {
    try {
      return telemetryCommand("cli", action, arg);
    } catch {
      throw new ApiError(
        0,
        "TELEMETRY_CONFIG",
        "Check the private telemetry preference and relay URL. Disable before switching relays.",
      );
    }
  }
  reporting = await firstUse("cli", operation);
  if (["add", "undo", "run-app"].includes(command))
    return (await import("./add.js")).integrate(args);
  if (command === "test") {
    const { runAcceptance } = await import("./acceptance.js");
    const report = await runAcceptance(action);
    process.exitCode = report.exitCode;
    return report;
  }
  if (command === "validate") return validateProject(action);
  if (command === "version") {
    const pkg = JSON.parse(
      await readFile(new URL("../package.json", import.meta.url), "utf8"),
    );
    return {
      name: pkg.name,
      version: pkg.version,
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
    };
  }
  if (command === "init-oidc")
    return initOidcHost(required(action, "new directory"));
  if (command === "demo" || command === "demo-controls")
    return createDemo(
      required(action, "new directory"),
      command === "demo-controls",
    );
  if (command === "deploy")
    return initDeployment(required(action, "new directory"));
  if (command === "init") return initHost(required(action, "new directory"));
  if (command === "example")
    return exampleDashboard(required(action, "dataset ID"));
  if (command === "dashboard" && action === "validate")
    return {
      valid: true,
      dashboard: dashboardInputSchema.parse(await json(arg)),
    };
  const timeoutValue = process.env.FLASHBOARD_TIMEOUT_MS;
  let timeoutMs: number | undefined;
  if (timeoutValue !== undefined) {
    if (
      !/^\d+$/.test(timeoutValue) ||
      Number(timeoutValue) < 1 ||
      Number(timeoutValue) > 300000
    )
      throw new ApiError(
        0,
        "USAGE_ERROR",
        "FLASHBOARD_TIMEOUT_MS must be an integer from 1 to 300000.",
      );
    timeoutMs = Number(timeoutValue);
  }
  const token =
    command === "health"
      ? ""
      : required(
          process.env.FLASHBOARD_TOKEN ||
            process.env.FLASHBOARD_ADMIN_TOKEN ||
            process.env.ADMIN_TOKEN,
          "FLASHBOARD_ADMIN_TOKEN or ADMIN_TOKEN",
        );
  const baseUrl =
    process.env.FLASHBOARD_URL ??
    process.env.BASE_URL ??
    "http://localhost:4170";
  const client = createClient({
    baseUrl,
    token,
    timeoutMs: timeoutMs ?? (command === "mcp" ? 60000 : undefined),
    fetch: (url, init) => {
      const headers = new Headers(init?.headers);
      if (process.env.FLASHBOARD_ORIGIN)
        headers.set("Origin", process.env.FLASHBOARD_ORIGIN);
      return fetch(url, { ...init, headers });
    },
  });
  if (command === "mcp") {
    const { startMcp } = await import("./mcp.js");
    const pkg = JSON.parse(
      await readFile(new URL("../package.json", import.meta.url), "utf8"),
    );
    startMcp(client, pkg.version);
    return;
  }
  switch (command) {
    case "preview":
    case "apply":
    case "rollback": {
      const { projectRelease } = await import("./project-release.js");
      const result = await projectRelease(
        client,
        baseUrl,
        command,
        args.slice(1),
      );
      if ("exitCode" in result) process.exitCode = result.exitCode;
      return result;
    }
    case "pull":
      return pullProject(client, action!, arg);
    case "plan":
      return planProject(client, action!, arg);
    case "runs":
      if (action === "list") return client.listRuns();
      if (action === "get") return client.getRun(arg!);
      return client.cancelRun(arg!);
    case "drafts": {
      if (action === "list") return client.listDrafts();
      if (action === "get") return client.getDraft(arg!);
      if (action === "create")
        return client.createDraft(draftInputSchema.parse(await json(arg)));
      if (action === "update")
        return client.updateDraft(
          arg!,
          draftInputSchema.parse(await json(extra)),
          Number(args[4]),
        );
      if (action === "delete") return client.deleteDraft(arg!, Number(extra));
      if (action === "embed" || action === "project-preview") {
        const options = await json(extra);
        const file = required(args[4], "new private session file");
        const handle = await open(file, "wx", 0o600).catch((e) => {
          throw new ApiError(
            0,
            e.code === "EEXIST" ? "OUTPUT_EXISTS" : "OUTPUT_UNAVAILABLE",
            "Choose a writable new private session file.",
          );
        });
        let saved = false;
        try {
          const session =
            action === "embed"
              ? await client.createDraftEmbed(
                  arg!,
                  draftEmbedSchema.parse(options),
                )
              : await client.createProjectPreview(
                  arg!,
                  draftEmbedSchema.omit({ policy: true }).parse(options),
                );
          await handle.writeFile(JSON.stringify(session) + "\n");
          saved = true;
          const { sessionId, draftVersion, expiresAt } = session;
          return { file, sessionId, draftVersion, expiresAt, published: false };
        } finally {
          await handle.close();
          if (!saved) await rm(file, { force: true });
        }
      }
      if (action === "preview")
        return client.previewDraft(
          arg!,
          draftPreviewSchema.parse(await json(extra)),
        );
      const options = releaseOptionsSchema.parse(await json(extra));
      return action === "check"
        ? client.checkDraft(arg!, options)
        : client.publishDraft(arg!, options);
    }
    case "releases": {
      if (action === "list") return client.listReleases();
      if (action === "get") return client.getRelease(arg!);
      return client.rollbackRelease(
        arg!,
        releaseOptionsSchema.parse(await json(extra)),
      );
    }
    case "history": {
      const kind = assetKindSchema.parse(arg),
        id = required(extra, "asset ID");
      if (action === "list") return client.listAssetHistory(kind, id);
      if (action === "get")
        return client.getAssetSnapshot(kind, id, Number(args[4]));
      if (action === "diff")
        return client.diffAssetVersions(
          kind,
          id,
          Number(args[4]),
          Number(args[5]),
        );
      return client.restoreAssetVersion(
        kind,
        id,
        Number(args[4]),
        assetRestoreOptionsSchema.parse(await json(args[5])),
      );
    }
    case "audit":
      return client.listAudit(action === undefined ? 0 : Number(action));
    case "asset":
      return client.getAssetRevision(
        action as "dataset" | "dashboard" | "semanticView",
        required(arg, "asset ID"),
      );
    case "credentials":
      if (action === "list") return client.listServiceCredentials();
      if (action === "revoke")
        return client.revokeServiceCredential(required(arg, "credential ID"));
      if (action === "create") {
        const input = serviceCredentialInputSchema.parse(await json(arg));
        const file = required(extra, "new private output file");
        let handle;
        try {
          handle = await open(file, "wx", 0o600);
        } catch (error) {
          throw new ApiError(
            0,
            (error as NodeJS.ErrnoException).code === "EEXIST"
              ? "OUTPUT_EXISTS"
              : "OUTPUT_UNAVAILABLE",
            "Choose a writable new private output file. No credential was requested.",
          );
        }
        let saved = false;
        let credentialId: string | undefined;
        try {
          const result = await client.createServiceCredential(input);
          credentialId = result.credential.id;
          await handle.writeFile(JSON.stringify(result) + "\n");
          await handle.sync();
          saved = true;
          return { credential: result.credential, tokenSaved: true };
        } catch (error) {
          if (credentialId)
            throw new ApiError(
              0,
              "CREDENTIAL_OUTPUT_FAILED",
              "Credential was created but its private file could not be saved. Revoke this credential before retrying.",
              { credentialId },
            );
          throw error;
        } finally {
          await handle.close();
          if (!saved) await rm(file, { force: true });
        }
      }
      break;
    case "health":
      return client.health();
    case "doctor":
      return diagnoseService(client);
    case "connect": {
      return connectSource(
        client,
        required(action, "connection name"),
        required(
          process.env.FLASHBOARD_CONNECTION_STRING ??
            process.env.PG_CONNECTION_STRING,
          "FLASHBOARD_CONNECTION_STRING",
        ),
      );
    }
    case "chart":
      const rawChartInput = args[action === "query" ? 4 : 5]
        ? await json(args[action === "query" ? 4 : 5])
        : {};
      const { filters: chartFilters, ...chartOptions } =
        chartQueryInputSchema.parse(
          Array.isArray(rawChartInput)
            ? { filters: rawChartInput }
            : rawChartInput,
        );
      if (action === "export") {
        const file = required(args[4], "new CSV file");
        const result = await client.exportChart(
          required(arg, "dashboard ID"),
          required(extra, "chart ID"),
          chartFilters,
          chartOptions,
        );
        try {
          await writeFile(file, result.content, { flag: "wx", mode: 0o600 });
        } catch (error) {
          throw new ApiError(
            0,
            (error as NodeJS.ErrnoException).code === "EEXIST"
              ? "OUTPUT_EXISTS"
              : "OUTPUT_ERROR",
            "Cannot create export file. Use a new writable file path; existing files are never overwritten.",
          );
        }
        return {
          file,
          format: result.format,
          rowCount: result.rowCount,
          columns: result.columns,
          truncated: result.truncated,
          warning: result.truncated
            ? "Only bounded query results exported; narrow filters for a complete result."
            : null,
        };
      }
      if (action === "page") {
        const page = required(args[4], "zero-based page");
        if (!/^\d+$/.test(page) || Number(page) > 100000)
          throw new ApiError(
            400,
            "INVALID_INPUT",
            "Page must be an integer from 0 to 100000",
          );
        return client.queryChart(
          required(arg, "dashboard ID"),
          required(extra, "chart ID"),
          chartFilters,
          { ...chartOptions, page: Number(page) },
        );
      }
      if (action === "query")
        return client.queryChart(
          required(arg, "dashboard ID"),
          required(extra, "chart ID"),
          chartFilters,
          chartOptions,
        );
      break;
    case "schemas":
      return client.listInputSchemas();
    case "schema":
      return client.getInputSchema(inputSchemaNameSchema.parse(action));
    case "connectors":
      return client.listConnectors();
    case "connections":
      if (action === "connector")
        return client.getConnectionConnector(required(arg, "connection ID"));
      if (action === "update")
        return client.updateConnection(
          required(arg, "connection ID"),
          (await json(args[3])) as ConnectionUpdateInput,
        );
      if (action === "delete")
        return client.deleteConnection(required(arg, "connection ID"));
      if (action === "list") return client.listConnections();
      if (action === "create")
        return client.createConnection((await json(arg)) as ConnectionInput);
      if (action === "test")
        return client.testConnection(required(arg, "connection ID"));
      break;
    case "catalog":
      return client.catalog(required(action, "connection ID"));
    case "metrics":
      if (action === "list")
        return client.listMetrics(
          metricSearchSchema.parse(arg ? await json(arg) : {}),
        );
      if (action === "get")
        return client.getMetric(
          required(arg, "view ID"),
          required(extra, "metric ID"),
        );
      break;
    case "views":
      if (action === "check")
        return client.checkSemanticView(
          required(arg, "view ID"),
          extra
            ? ((await json(
                extra,
              )) as import("@flash_board/schema").SemanticCheckInput)
            : {},
        );
      if (action === "list") return client.listSemanticViews(arg);
      if (action === "get")
        return client.getSemanticView(required(arg, "view ID"));
      if (action === "usage")
        return client.semanticViewUsage(required(arg, "view ID"));
      if (action === "delete")
        return client.deleteSemanticView(required(arg, "view ID"));
      if (action === "create")
        return client.createSemanticView(
          semanticViewInputSchema.parse(await json(arg)),
        );
      if (action === "update")
        return client.updateSemanticView(
          required(arg, "view ID"),
          semanticViewInputSchema.parse(await json(extra)),
          args[4] === "--if-version"
            ? { expectedVersion: Number(args[5]) }
            : {},
        );
      break;
    case "datasets":
    case "dataset":
      if (action === "check")
        return client.checkDataset(
          required(arg, "dataset ID"),
          extra
            ? ((await json(extra)) as {
                values?: import("@flash_board/schema").SqlValues;
                identity?: import("@flash_board/schema").SqlValues;
              })
            : {},
        );
      if (action === "update")
        return client.updateDataset(
          required(arg, "dataset ID"),
          (await json(extra)) as DatasetInput,
          args[4] === "--if-version"
            ? { expectedVersion: Number(args[5]) }
            : {},
        );
      if (action === "delete")
        return client.deleteDataset(required(arg, "dataset ID"));
      if (action === "list") return client.listDatasets();
      if (action === "create")
        return client.createDataset((await json(arg)) as DatasetInput);
      break;
    case "sql":
      if (action === "validate")
        return client.validateSql(
          sqlValidateInputSchema.parse(await json(arg)),
        );
      if (action === "preview")
        return client.previewSql(sqlPreviewInputSchema.parse(await json(arg)));
      break;
    case "query":
      if (action === "trace")
        return client.getChartTrace(required(arg, "request ID"));
      if (action === "diagnose")
        return client.diagnoseQuery(
          queryExecutionInputSchema.parse(await json(arg)),
        );
      if (action === "validate")
        return client.validateQuery(querySchema.parse(await json(arg)));
      return client.query(queryExecutionInputSchema.parse(await json(action)));
    case "dashboard":
    case "dashboards":
      if (action === "revoke-session")
        return client.revokeEmbedSessions(
          required(arg, "dashboard ID"),
          embedSessionRevokeSchema.parse(await json(extra)),
        );
      if (action === "revoke-embeds") {
        return client.revokeEmbeds(required(arg, "dashboard ID"));
      }
      if (action === "check")
        return client.validateDashboard(
          dashboardInputSchema.parse(await json(arg)),
        );
      if (action === "delete")
        return client.deleteDashboard(required(arg, "dashboard ID"));
      if (action === "list") return client.listDashboards();
      if (action === "get")
        return client.getDashboard(required(arg, "dashboard ID"));
      if (action === "create")
        return client.createDashboard(
          dashboardInputSchema.parse(await json(arg)),
        );
      if (action === "update") {
        const flag = args[4];
        return client.updateDashboard(
          required(arg, "dashboard ID"),
          dashboardInputSchema.parse(await json(extra)),
          flag === "--if-version"
            ? { expectedVersion: Number(args[5]) }
            : flag
              ? {
                  expectedRevision: required(args[5], "updatedAt revision"),
                }
              : {},
        );
      }
      break;
    case "embed":
      return client.createEmbed(
        required(action, "dashboard ID"),
        embedInputSchema.parse(await json(arg)),
      );
  }
  throw new ApiError(
    0,
    "USAGE_ERROR",
    "Unknown command or action. Use help for commands.",
  );
}
main()
  .then((result) => {
    if (result !== undefined)
      process.stdout.write(
        `${JSON.stringify(result, null, process.stdout.isTTY && ["add", "undo"].includes(process.argv[2]) && !process.argv.includes("--json") ? 2 : undefined)}\n`,
      );
    let outcome = "ok";
    if (process.exitCode)
      outcome = process.exitCode === 1 ? "findings" : "error";
    if (operation === "add" || operation === "undo") {
      const action = (result as { action?: string })?.action;
      if (action === "unchanged" || action === "cancelled")
        outcome = "unchanged";
      else if (action !== "installed" && action !== "undone")
        outcome = "preview";
    }
    if (reporting) track("cli", operation, outcome);
  })
  .catch((error) => {
    if (reporting) track("cli", operation, "error");
    const output =
      error instanceof ApiError
        ? error.toJSON()
        : error?.name === "ZodError"
          ? {
              error: {
                code: "VALIDATION_ERROR",
                message: "Input did not match the expected schema.",
                details: validationIssues(error),
              },
            }
          : {
              error: {
                code: "CLI_ERROR",
                message:
                  "The command failed. Check inputs and server configuration.",
              },
            };
    process.stderr.write(`${JSON.stringify(output)}\n`);
    process.exitCode = 1;
  });
