#!/usr/bin/env node
import { initHost } from "./init.js";
import { exampleDashboard } from "./example.js";
import { readFile, writeFile } from "node:fs/promises";
import {
  createClient,
  ApiError,
  type ConnectionInput,
  type DatasetInput,
} from "@flashboard/client";
import {
  dashboardInputSchema,
  inputSchemaNameSchema,
  embedInputSchema,
  querySchema,
} from "@flashboard/schema";

const usage = {
  usage: "flashboard <command> [arguments]",
  commands: [
    "chart export <dashboard-id> <chart-id> <new-csv-file> [filters-file|-]",
    "connections delete <id>",
    "datasets delete <id>",
    "dashboard delete <id>",
    "health",
    "connections list",
    "connections create <file|->",
    "connections test <id>",
    "connections connector <id>",
    "connections update <id> <file|->",
    "catalog <connection-id>",
    "connectors",
    "datasets list",
    "datasets check <id>",
    "datasets create <file|->",
    "datasets update <id> <file|->",
    "query <file|->",
    "query validate <file|->",
    "dashboard check <file|->",
    "schemas",
    "schema <query|dashboard|connection|dataset|embed>",
    "dashboard validate <file|->",
    "dashboard create <file|->",
    "dashboard update <id> <file|-> [--if-revision <updatedAt>]",
    "dashboard get <id>",
    "dashboard list",
    "embed <dashboard-id> <file|->",
    "dashboard revoke-embeds <dashboard-id>",
    "example <dataset-id>",
    "init <new-directory>",
    "connect <name>",
    "chart query <dashboard-id> <chart-id> [filters-file|-]",
    "chart page <dashboard-id> <chart-id> <zero-based-page> [filters-file|-]",
  ],
  environment: {
    FLASHBOARD_URL: "http://localhost:4170 (BASE_URL also accepted)",
    FLASHBOARD_CONNECTION_STRING: "Connector URI used by connect; never output",
    PG_CONNECTION_STRING: "Legacy fallback for connect",
    FLASHBOARD_TOKEN:
      "Optional scoped token for chart query; set FLASHBOARD_ORIGIN",
    ADMIN_TOKEN: "Required for admin API commands; never stored by CLI",
  },
  input:
    "Pass - to read one JSON document from stdin. stdout is JSON; failures are JSON on stderr with exit code 1.",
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
    if (source === "-") {
      const chunks: Buffer[] = [];
      for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
      raw = Buffer.concat(chunks).toString("utf8");
    } else raw = await readFile(source, "utf8");
  } catch {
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
async function main() {
  const [command, action, arg, extra] = process.argv.slice(2);
  if (!command || ["help", "--help", "-h"].includes(command)) return usage;
  if (command === "init") return initHost(required(action, "new directory"));
  if (command === "example")
    return exampleDashboard(required(action, "dataset ID"));
  if (command === "dashboard" && action === "validate")
    return {
      valid: true,
      dashboard: dashboardInputSchema.parse(await json(arg)),
    };
  const token =
    command === "health"
      ? ""
      : required(
          process.env.FLASHBOARD_TOKEN ||
            process.env.FLASHBOARD_ADMIN_TOKEN ||
            process.env.ADMIN_TOKEN,
          "FLASHBOARD_ADMIN_TOKEN or ADMIN_TOKEN",
        );
  const client = createClient({
    baseUrl:
      process.env.FLASHBOARD_URL ??
      process.env.BASE_URL ??
      "http://localhost:4170",
    token,
    fetch: (url, init) => {
      const headers = new Headers(init?.headers);
      if (process.env.FLASHBOARD_ORIGIN)
        headers.set("Origin", process.env.FLASHBOARD_ORIGIN);
      return fetch(url, { ...init, headers });
    },
  });
  switch (command) {
    case "health":
      return client.health();
    case "connect": {
      const connection = await client.createConnection({
        name: required(action, "connection name"),
        connectionString: required(
          process.env.FLASHBOARD_CONNECTION_STRING ??
            process.env.PG_CONNECTION_STRING,
          "FLASHBOARD_CONNECTION_STRING",
        ),
      });
      await client.testConnection(connection.id);
      return { connection, catalog: await client.catalog(connection.id) };
    }
    case "chart":
      if (action === "export") {
        const file = required(process.argv[6], "new CSV file");
        const result = await client.exportChart(
          required(arg, "dashboard ID"),
          required(extra, "chart ID"),
          process.argv[7]
            ? ((await json(
                process.argv[7],
              )) as import("@flashboard/schema").Filter[])
            : [],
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
        const page = required(process.argv[6], "zero-based page");
        if (!/^\d+$/.test(page) || Number(page) > 100000)
          throw new ApiError(
            400,
            "INVALID_INPUT",
            "Page must be an integer from 0 to 100000",
          );
        return client.queryChart(
          required(arg, "dashboard ID"),
          required(extra, "chart ID"),
          process.argv[7]
            ? ((await json(
                process.argv[7],
              )) as import("@flashboard/schema").Filter[])
            : [],
          { page: Number(page) },
        );
      }
      if (action === "query")
        return client.queryChart(
          required(arg, "dashboard ID"),
          required(extra, "chart ID"),
          process.argv[6]
            ? ((await json(
                process.argv[6],
              )) as import("@flashboard/schema").Filter[])
            : [],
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
          (await json(process.argv[5])) as Partial<ConnectionInput>,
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
    case "datasets":
    case "dataset":
      if (action === "check")
        return client.checkDataset(required(arg, "dataset ID"));
      if (action === "update")
        return client.updateDataset(
          required(arg, "dataset ID"),
          (await json(extra)) as DatasetInput,
        );
      if (action === "delete")
        return client.deleteDataset(required(arg, "dataset ID"));
      if (action === "list") return client.listDatasets();
      if (action === "create")
        return client.createDataset((await json(arg)) as DatasetInput);
      break;
    case "query":
      if (action === "validate")
        return client.validateQuery(querySchema.parse(await json(arg)));
      return client.query(querySchema.parse(await json(action)));
    case "dashboard":
    case "dashboards":
      if (action === "revoke-embeds") {
        if (extra !== undefined)
          throw new ApiError(
            0,
            "INVALID_ARGUMENT",
            "Unexpected revoke-embeds arguments",
          );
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
        const flag = process.argv[6];
        if (flag !== undefined && flag !== "--if-revision")
          throw new ApiError(
            0,
            "INVALID_ARGUMENT",
            "Expected --if-revision followed by the dashboard updatedAt value",
          );
        if (process.argv[8] !== undefined)
          throw new ApiError(
            0,
            "INVALID_ARGUMENT",
            "Unexpected dashboard update arguments",
          );
        return client.updateDashboard(
          required(arg, "dashboard ID"),
          dashboardInputSchema.parse(await json(extra)),
          flag
            ? {
                expectedRevision: required(
                  process.argv[7],
                  "updatedAt revision",
                ),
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
  .then((result) => process.stdout.write(`${JSON.stringify(result)}\n`))
  .catch((error) => {
    const output =
      error instanceof ApiError
        ? error.toJSON()
        : error?.name === "ZodError"
          ? {
              error: {
                code: "VALIDATION_ERROR",
                message: "Input did not match the expected schema.",
                details: error.issues.map(
                  (issue: { path: unknown; message: string }) => ({
                    path: issue.path,
                    message: issue.message,
                  }),
                ),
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
