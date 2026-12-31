import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  mkdir,
  symlink,
  mkdtemp,
  readFile,
  stat,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { createClient } from "@flash_board/client";
import { createServer } from "../apps/server/dist/index.js";

// Exercise the published CLI entry over the maintained MCP transport, not an in-process mock.
test(
  "MCP stdio: real source → semantic metric → dashboard → scoped private artifacts",
  { timeout: 60000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "fb-mcp-"));
    const source = join(dir, "orders.sqlite");
    const db = new Database(source);
    db.exec(
      "CREATE TABLE orders(id INTEGER,tenant TEXT,country TEXT,amount INTEGER); INSERT INTO orders VALUES(1,'alpha','US',10),(2,'alpha','US',20),(3,'beta','US',99999)",
    );
    db.close();
    const secret = "mcp-test-private-admin-token-min-32";
    const server = await createServer({
      port: 0,
      dataDir: join(dir, "metadata"),
      adminToken: secret,
      tokenSecret: "mcp-test-signing-secret-minimum-32",
      connectionKey: Buffer.alloc(32, 3).toString("base64"),
      sqlPython: process.env.SQL_PYTHON,
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const children = [];
    const transcript = [];
    async function peer(token = secret, extra = {}, plugin = false) {
      const root = resolve(
        process.env.TEST_PLUGIN_ROOT || "plugins/flashboard",
      );
      let args = [resolve("packages/cli/dist/index.js"), "mcp"];
      if (plugin) {
        const prefix = join(dir, ".config/flashboard");
        const modules = join(prefix, "node_modules/@flash_board");
        await mkdir(modules, { recursive: true });
        await symlink(
          resolve(process.env.TEST_INSTALLED_CLI || "packages/cli"),
          join(modules, "cli"),
          "dir",
        );
        await writeFile(
          join(prefix, "plugin.env"),
          [
            "FLASHBOARD_URL=" + baseUrl,
            "FLASHBOARD_TOKEN=" + token,
            "FLASHBOARD_CONNECTION_STRING=sqlite://" + source,
            "FLASHBOARD_MCP_OUTPUT_DIR=" + dir,
          ].join("\n"),
          { mode: 0o600 },
        );
        const { mcpServers } = JSON.parse(
          await readFile(join(root, ".mcp.json"), "utf8"),
        );
        args = mcpServers.flashboard.args.map((a) =>
          a.replace("${CLAUDE_PLUGIN_ROOT}", root),
        );
      }
      const transport = new StdioClientTransport({
        command: process.execPath,
        args,
        env: {
          PATH: process.env.PATH,
          HOME: dir,
          USERPROFILE: dir,
          FLASHBOARD_URL: baseUrl,
          FLASHBOARD_TOKEN: token,
          FLASHBOARD_CONNECTION_STRING: `sqlite://${source}`,
          FLASHBOARD_MCP_OUTPUT_DIR: dir,
          ...extra,
          ...(plugin
            ? {
                HOME: dir,
                FLASHBOARD_TOKEN: "ignore-ambient-token",
                FLASHBOARD_URL: "http://127.0.0.1:1",
              }
            : {}),
        },
        stderr: "pipe",
        cwd: dir,
      });
      let stderr = "";
      transport.stderr.on("data", (chunk) => {
        stderr += chunk;
      });
      const client = new Client({
        name: "flashboard-contract-test",
        version: "1.0.0",
      });
      children.push({ client, stderr: () => stderr });
      await client.connect(transport);
      const call = async (name, args = {}) => {
        const response = await client.callTool({
          name: `flashboard_${name}`,
          arguments: args,
        });
        transcript.push(JSON.stringify(response));
        return {
          response,
          body: response.structuredContent ?? {
            protocolValidation: response.content[0].text,
          },
        };
      };
      const ok = async (name, args = {}) => {
        const { response, body } = await call(name, args);
        assert.notEqual(response.isError, true, JSON.stringify(body));
        return body.result;
      };
      return { client, call, ok };
    }
    try {
      const author = await peer(secret, {}, true);
      const listed = await author.client.listTools();
      assert.ok(listed.tools.some((t) => t.name === "flashboard_embed_create"));
      assert.ok(listed.tools.length >= 35);
      assert.ok(
        JSON.stringify(listed).length < 60000,
        "tool index remains bounded; retrieve detailed schemas on demand",
      );
      await author.ok("health");
      await author.ok("schema", { name: "dataset" });
      const connected = await author.ok("connect", {
        name: "Synthetic orders",
      });
      const connectionId = connected.connection.id;
      assert.ok(JSON.stringify(connected.catalog).includes("orders"));
      if (process.env.SQL_PYTHON) {
        const sql = {
          connectionId,
          sql: {
            text: "SELECT sum(amount) AS revenue FROM orders WHERE tenant=:tenant",
            parameters: [
              { name: "tenant", type: "string", source: "identity" },
            ],
          },
        };
        await author.ok("sql_validate", { input: sql });
        assert.equal(
          (
            await author.ok("sql_preview", {
              input: { ...sql, identity: { tenant: "alpha" } },
            })
          ).rows[0].revenue,
          30,
        );
      }
      const dataset = await author.ok("dataset_create", {
        input: {
          name: "Orders",
          connectionId,
          schema: "main",
          table: "orders",
          columns: ["id", "tenant", "country", "amount"],
        },
      });
      await t.test(
        "G04 CLI and MCP enforce the same order action mapping",
        async () => {
          const file = join(dir, "order.json");
          const save = async (field) => {
            const input = {
              title: "Order link",
              permissions: { details: true, actions: ["openOrder"] },
              charts: [
                {
                  id: "records",
                  title: "Orders",
                  type: "table",
                  query: {
                    datasetId: dataset.id,
                    dimensions: ["id", "amount"],
                  },
                  action: { name: "openOrder", field },
                },
              ],
            };
            await writeFile(file, JSON.stringify(input));
            const cli = () =>
              promisify(execFile)(
                process.execPath,
                [
                  resolve("packages/cli/dist/index.js"),
                  "dashboard",
                  "create",
                  file,
                ],
                {
                  cwd: dir,
                  env: {
                    PATH: process.env.PATH,
                    HOME: dir,
                    USERPROFILE: dir,
                    FLASHBOARD_URL: baseUrl,
                    FLASHBOARD_TOKEN: secret,
                  },
                },
              );
            if (field === "id") {
              const fromCli = JSON.parse((await cli()).stdout);
              const fromMcp = await author.ok("dashboard_create", { input });
              assert.deepEqual(fromCli.charts, fromMcp.charts);
              assert.deepEqual(fromCli.permissions, fromMcp.permissions);
              assert.deepEqual(
                fromMcp.charts[0].action,
                input.charts[0].action,
              );
            } else {
              await assert.rejects(
                cli(),
                (err) =>
                  JSON.parse(err.stderr).error.code === "VALIDATION_ERROR",
              );
              assert.equal(
                (await author.call("dashboard_create", { input })).response
                  .isError,
                true,
              );
            }
          };
          await save("id");
          await save("tenant");
        },
      );
      const view = await author.ok("view_create", {
        input: {
          name: "Sales",
          datasetId: dataset.id,
          grain: { kind: "rows", keys: ["id"] },
          dimensions: [
            {
              field: "country",
              label: "Country",
              type: "string",
              filterable: true,
            },
          ],
          metrics: [
            {
              id: "revenue",
              label: "Revenue",
              kind: "aggregate",
              op: "sum",
              field: "amount",
            },
          ],
        },
      });
      await author.ok("view_check", { id: view.id });
      assert.ok(
        JSON.stringify(await author.ok("metrics_list")).includes("revenue"),
      );
      const query = {
        datasetId: dataset.id,
        dimensions: ["country"],
        semantic: { viewId: view.id, metrics: ["revenue"] },
      };
      await author.ok("query_validate", { input: query });
      assert.equal(
        (await author.ok("query", { input: query })).rows[0].revenue,
        100029,
      );
      const runs = await author.ok("runs_list");
      const completed = runs.runs.find((r) => r.status === "completed");
      assert.ok(completed);
      assert.equal(
        (await author.ok("run_get", { id: completed.requestId })).requestId,
        completed.requestId,
      );
      assert.equal(
        (await author.ok("run_cancel", { id: completed.requestId })).status,
        "completed",
      );
      const diagnostic = await author.ok("query_diagnose", { input: query });
      assert.equal(diagnostic.outcome, "completed");
      assert.ok(diagnostic.statements.length);
      assert.equal(diagnostic.result.rows, undefined);
      const definition = {
        title: "Customer revenue",
        charts: [
          {
            id: "revenue",
            title: "Revenue",
            type: "bar",
            x: "country",
            y: "revenue",
            showExplanation: true,
            query,
          },
        ],
      };
      await author.ok("dashboard_validate", { input: definition });
      const dashboard = await author.ok("dashboard_create", {
        input: definition,
      });
      const revision = await author.ok("asset_revision", {
        kind: "dashboard",
        id: dashboard.id,
      });
      const updated = await author.ok("dashboard_update", {
        id: dashboard.id,
        input: { ...definition, title: "Scoped revenue" },
        expectedVersion: revision.version,
      });
      assert.equal(updated.title, "Scoped revenue");
      const conflict = await author.call("dashboard_update", {
        id: dashboard.id,
        input: definition,
        expectedVersion: revision.version,
      });
      assert.equal(conflict.response.isError, true);
      assert.equal(conflict.body.error.code, "REVISION_CONFLICT");
      await author.ok("schema", { name: "assetRestore" });
      const resource = { kind: "dashboard", id: dashboard.id };
      const history = await author.ok("asset_history", resource);
      assert.equal(history.currentVersion, 2);
      assert.equal(history.entries.length, 2);
      const historical = await author.ok("asset_snapshot", {
        ...resource,
        version: 1,
      });
      assert.equal(historical.definition.title, definition.title);
      const diff = await author.ok("asset_diff", {
        ...resource,
        from: 1,
        to: 2,
      });
      assert.ok(
        diff.operations.some(
          (op) => op.path === "/title" && op.value === "Scoped revenue",
        ),
      );
      const restored = await author.ok("asset_restore", {
        ...resource,
        version: 1,
        options: { expectedVersion: 2 },
      });
      assert.equal(restored.title, definition.title);
      assert.equal((await author.ok("asset_revision", resource)).version, 3);
      const staleRestore = await author.call("asset_restore", {
        ...resource,
        version: 2,
        options: { expectedVersion: 2 },
      });
      assert.equal(staleRestore.body.error.code, "REVISION_CONFLICT");
      const candidate = await author.ok("draft_create", {
        input: {
          name: "MCP release",
          assets: [
            {
              kind: "dashboard",
              id: dashboard.id,
              expectedVersion: 3,
              definition: { ...definition, title: "Published through MCP" },
            },
          ],
        },
      });
      const checked = await author.ok("draft_check", {
        id: candidate.id,
        input: { expectedVersion: 1 },
      });
      assert.equal(checked.valid, true);
      const preview = await author.ok("draft_preview", {
        id: candidate.id,
        input: { expectedVersion: 1, query },
      });
      assert.equal(preview.published, false);
      assert.equal(preview.result.rows[0].revenue, 100029);
      assert.equal(
        (await author.ok("dashboard_get", { id: dashboard.id })).title,
        definition.title,
      );
      const published = await author.ok("draft_publish", {
        id: candidate.id,
        input: { expectedVersion: 1 },
      });
      assert.equal(
        (await author.ok("release_get", { id: published.id })).status,
        "applied",
      );
      await author.ok("release_rollback", {
        id: published.id,
        input: { expectedVersion: 1 },
      });
      assert.equal(
        (await author.ok("dashboard_get", { id: dashboard.id })).title,
        definition.title,
      );
      const artifact = await author.ok("embed_create", {
        dashboardId: dashboard.id,
        policy: {
          allowedOrigins: ["https://customer.example"],
          rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
        },
        file: "session.json",
      });
      const session = JSON.parse(await readFile(artifact.path, "utf8"));
      assert.ok(session.token);
      assert.ok(session.url);
      assert.equal((await stat(artifact.path)).mode & 0o777, 0o600);
      assert.deepEqual(Object.keys(artifact).sort(), [
        "dashboardId",
        "expiresAt",
        "path",
        "sessionId",
      ]);
      const viewer = await peer(session.token, {
        FLASHBOARD_ORIGIN: "https://customer.example",
      });
      assert.equal(
        (await viewer.call("asset_history", resource)).response.isError,
        true,
      );
      assert.equal(
        (
          await viewer.call("asset_restore", {
            ...resource,
            version: 1,
            options: { expectedVersion: 3 },
          })
        ).response.isError,
        true,
      );
      const chart = await viewer.ok("chart_query", {
        dashboardId: dashboard.id,
        chartId: "revenue",
        options: { explain: true },
      });
      assert.equal(chart.rows[0].revenue, 30);
      assert.ok(chart.explanation.execution.requestId);
      const csv = await viewer.ok("chart_export", {
        dashboardId: dashboard.id,
        chartId: "revenue",
        file: "revenue.csv",
      });
      const content = await readFile(csv.path, "utf8");
      assert.match(content, /30/);
      assert.doesNotMatch(content, /99999/);
      assert.equal((await stat(csv.path)).mode & 0o777, 0o600);
      const duplicate = await viewer.call("chart_export", {
        dashboardId: dashboard.id,
        chartId: "revenue",
        file: "revenue.csv",
      });
      assert.equal(duplicate.body.error.code, "OUTPUT_EXISTS");
      assert.equal(await readFile(csv.path, "utf8"), content);
      const traversal = await viewer.call("chart_export", {
        dashboardId: dashboard.id,
        chartId: "revenue",
        file: "../outside.csv",
      });
      assert.equal(traversal.response.isError, true);
      assert.equal(
        (
          await viewer.call("dataset_create", {
            input: {
              name: "Forbidden",
              connectionId,
              schema: "main",
              table: "orders",
              columns: ["id"],
            },
          })
        ).response.isError,
        true,
      );
      const outerInvalid = await author.call("health", {
        "private-unknown-key-sentinel": "private-value-sentinel",
      });
      assert.equal(outerInvalid.response.isError, true);
      assert.doesNotMatch(
        JSON.stringify(outerInvalid),
        /private-unknown-key-sentinel|private-value-sentinel/,
      );
      const invalid = await author.call("query", {
        input: {
          datasetId: dataset.id,
          unexpected: "private-validation-sentinel",
        },
      });
      assert.equal(invalid.response.isError, true);
      assert.doesNotMatch(
        JSON.stringify(invalid),
        /private-validation-sentinel/,
      );
      const host = await author.ok("host_init", {
        directory: "host",
        mode: "local",
      });
      assert.match(
        await readFile(
          join(host.directory, "authenticated-session.mjs"),
          "utf8",
        ),
        /session/i,
      );
      assert.equal(host.integrations.localStarter.authentication, "none");
      assert.equal(
        (await author.call("host_init", { directory: "host", mode: "local" }))
          .body.error.code,
        "TARGET_EXISTS",
      );
      const missing = await peer(secret, { FLASHBOARD_MCP_OUTPUT_DIR: "" });
      assert.equal(
        (
          await missing.call("embed_create", {
            dashboardId: dashboard.id,
            policy: { allowedOrigins: ["https://customer.example"] },
            file: "missing.json",
          })
        ).body.error.code,
        "MCP_OUTPUT_REQUIRED",
      );
      const admin = createClient({ baseUrl, token: secret });
      const credential = await admin.createServiceCredential({
        name: "Read only",
        scopes: ["dashboards:read"],
        connectionIds: [connectionId],
        expiresIn: 600,
      });
      const reader = await peer(credential.token);
      await reader.ok("dashboard_get", { id: dashboard.id });
      assert.equal(
        (await reader.call("dashboard_delete", { id: dashboard.id })).body.error
          .code,
        "INSUFFICIENT_SCOPE",
      );
      await admin.revokeServiceCredential(credential.credential.id);
      assert.equal(
        (await reader.call("dashboard_get", { id: dashboard.id })).response
          .isError,
        true,
      );
      const revokeResult = await author.ok("embed_session_revoke", {
        dashboardId: dashboard.id,
        target: { accessKey: "unknown-login" },
      });
      assert.equal(revokeResult.revoked, 0);
      await author.ok("embed_revoke", { id: dashboard.id });
      assert.equal(
        (
          await viewer.call("chart_query", {
            dashboardId: dashboard.id,
            chartId: "revenue",
          })
        ).response.isError,
        true,
      );
      const text = transcript.join("\n");
      for (const value of [
        secret,
        session.token,
        session.url,
        credential.token,
        `sqlite://${source}`,
      ])
        assert.equal(
          text.includes(value),
          false,
          "tool output must not contain configured or issued credentials",
        );
    } finally {
      for (const child of children) {
        await child.client.close();
        assert.doesNotMatch(
          child.stderr(),
          /mcp-test-private-admin|sqlite:\/\//,
        );
      }
      await new Promise((done, fail) =>
        server.close((error) => (error ? fail(error) : done())),
      );
      await rm(dir, { recursive: true, force: true });
    }
  },
);
