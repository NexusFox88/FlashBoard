import { Client as McpClient } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { createServer as createPortProbe } from "node:net";
import { randomBytes } from "node:crypto";
import { access, mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "../../apps/server/dist/index.js";
import { createClient } from "../../packages/client/dist/index.js";
const run = promisify(execFile);
async function availablePort() {
  const probe = createPortProbe();
  await new Promise((done, fail) => {
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", done);
  });
  const port = probe.address().port;
  await new Promise((done) => probe.close(done));
  return port;
}
async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((done) => {
    const timer = setTimeout(() => child.kill("SIGKILL"), 3000);
    child.once("close", () => {
      clearTimeout(timer);
      done();
    });
    child.kill("SIGTERM");
  });
}
/** Isolated metadata/host; the caller supplies an already initialized, read-only test database. */
export async function startBrowserRuntime(sessionTtl = 30, runtimeConfig = {}) {
  let queryTime;
  const filterOperator = process.env.BROWSER_FILTER_OPERATOR ?? "contains";
  if (!["contains", "eq"].includes(filterOperator))
    throw new Error("BROWSER_FILTER_OPERATOR must be contains or eq");
  const filterLabel =
    filterOperator === "eq" ? "Market equals" : "Market contains";
  const uri = process.env.TEST_DATABASE_URL;
  if (!uri)
    throw new Error(
      "TEST_DATABASE_URL is required; use the isolated tests/fixture.sql database",
    );
  const dir = await mkdtemp(join(tmpdir(), "flashboard-browser-"));
  const adminToken = randomBytes(32).toString("hex");
  const tokenSecret = randomBytes(32).toString("hex");
  const connectionKey = randomBytes(32).toString("base64");
  let api, host, mcp;
  const dispose = async () => {
    await stopChild(host);
    if (mcp) await mcp.close();
    if (api) {
      api.closeAllConnections();
      await new Promise((done) => api.close(() => done()));
      // HTTP close can precede an aborted query's final audit write. The service
      // retains this lease until every handler and metadata write has drained.
      const deadline = Date.now() + 35000;
      for (;;) {
        try {
          await access(join(dir, "metadata", ".writer-lock"));
        } catch (error) {
          if (error.code === "ENOENT") break;
          throw error;
        }
        if (Date.now() >= deadline)
          throw new Error(
            "Browser runtime metadata did not drain before cleanup",
          );
        await delay(25);
      }
    }
    await rm(dir, { recursive: true, force: true });
  };
  try {
    // Bind failures are fatal, never reuse an unrelated process on a selected port.
    const apiPort = await availablePort();
    let hostPort = await availablePort();
    while (hostPort === apiPort) hostPort = await availablePort();
    const apiOrigin = `http://127.0.0.1:${apiPort}`;
    const hostOrigin = `http://127.0.0.1:${hostPort}`;
    api = await createServer(
      {
        dataDir: join(dir, "metadata"),
        staticDir: resolve("apps/playground/dist"),
        port: apiPort,
        publicAppUrl: apiOrigin,
        sqlPython: process.env.SQL_PYTHON,
        adminToken,
        tokenSecret,
        connectionKey,
        embedParentOrigins: [hostOrigin],
        ...runtimeConfig,
      },
      { queryClock: () => queryTime ?? Date.now() },
    );
    await new Promise((done, fail) => {
      api.once("error", fail);
      api.listen(apiPort, "127.0.0.1", done);
    });
    const sdk = createClient({ baseUrl: apiOrigin, token: adminToken });
    let mcpCall;
    if (process.env.BROWSER_MCP_AUTHORING === "1") {
      mcp = new McpClient({
        name: "flashboard-browser-author",
        version: "1.0.0",
      });
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [resolve("packages/cli/dist/index.js"), "mcp"],
        cwd: dir,
        env: {
          PATH: process.env.PATH,
          FLASHBOARD_URL: apiOrigin,
          FLASHBOARD_TOKEN: adminToken,
          FLASHBOARD_CONNECTION_STRING: uri,
          FLASHBOARD_MCP_OUTPUT_DIR: dir,
        },
        stderr: "pipe",
      });
      transport.stderr.resume();
      await mcp.connect(transport);
      mcpCall = async (name, args) => {
        const response = await mcp.callTool({
          name: `flashboard_${name}`,
          arguments: args,
        });
        if (response.isError)
          throw new Error(
            `MCP browser setup failed: ${name}; details withheld`,
          );
        return response.structuredContent.result;
      };
    }
    const admin = mcpCall
      ? {
          ...sdk,
          createConnection: async ({ name }) =>
            (await mcpCall("connect", { name })).connection,
          createDataset: (input) => mcpCall("dataset_create", { input }),
          createDraft: (input) => mcpCall("draft_create", { input }),
          checkDraft: (id, input) => mcpCall("draft_check", { id, input }),
          previewDraft: (id, input) => mcpCall("draft_preview", { id, input }),
          publishDraft: (id, input) => mcpCall("draft_publish", { id, input }),
          rollbackRelease: (id, input) =>
            mcpCall("release_rollback", { id, input }),
          createSemanticView: (input) => mcpCall("view_create", { input }),
          createDashboard: async (input) => {
            await mcpCall("dashboard_validate", { input });
            return mcpCall("dashboard_create", { input });
          },
        }
      : sdk;
    const connection = await admin.createConnection({
      name: "Isolated browser fixture",
      connectionString: uri,
    });
    const { capabilities } = await sdk.getConnectionConnector(connection.id);
    const sqlDataset = process.env.BROWSER_SQL_DATASET === "1";
    const dataset = await admin.createDataset(
      sqlDataset
        ? {
            name: "SQL scoped sales",
            connectionId: connection.id,
            columns: ["id", "market", "month", "revenue", "tenant_id"],
            sql: {
              text: "WITH scoped AS (SELECT * FROM public.sales WHERE tenant_id = :tenant) SELECT b.id, c.country AS market, b.month, b.revenue, b.tenant_id FROM scoped b LEFT JOIN scoped c ON b.id=c.id AND b.tenant_id=c.tenant_id",
              parameters: [
                { name: "tenant", source: "identity", type: "string" },
              ],
            },
            validation: { identity: { tenant: "alpha" } },
          }
        : {
            name: "Joined sales",
            connectionId: connection.id,
            schema: "public",
            table: "sales",
            columns: ["id", "market", "month", "revenue", "tenant_id"],
            joins: [
              {
                type: "left",
                schema: "public",
                table: "sales",
                on: [
                  { base: "id", joined: "id" },
                  { base: "tenant_id", joined: "tenant_id" },
                ],
                columns: [{ field: "country", as: "market" }],
              },
            ],
          },
    );
    const series = [
      { field: "total", label: "Total revenue" },
      { field: "large", label: "Large orders" },
    ];
    const metrics = [
      { op: "sum", field: "revenue", as: "total" },
      {
        op: "sum",
        field: "revenue",
        as: "large",
        filters: [{ field: "revenue", op: "gte", value: 1500 }],
      },
    ];
    const semantic = process.env.BROWSER_SEMANTIC_VIEW === "1";
    const view = semantic
      ? await admin.createSemanticView({
          name: "Sales metrics",
          datasetId: dataset.id,
          grain: { kind: "rows", keys: ["tenant_id", "id"], enforce: true },
          dimensions: [
            { field: "market", type: "string", label: "Market" },
            { field: "month", type: "string", label: "Month" },
          ],
          metrics: [
            {
              id: "mean_value",
              label: "Mean value",
              kind: "aggregate",
              op: "avg",
              field: "revenue",
            },
            { id: "orders", label: "Orders", kind: "aggregate", op: "count" },
            {
              id: "total",
              label: "Total revenue",
              kind: "calculation",
              op: "multiply",
              left: { metric: "mean_value" },
              right: { metric: "orders" },
              format: { style: "currency", currency: "USD", precision: 2 },
            },
            {
              id: "large_share",
              label: "Large order share",
              kind: "ratio",
              numerator: "large",
              denominator: "total",
              format: { style: "percent", precision: 2 },
            },
            ...metrics
              .filter((m) => m.as !== "total")
              .map(({ as, ...metric }) => ({
                id: as,
                label: as,
                kind: "aggregate",
                ...metric,
                format: { style: "currency", currency: "USD", precision: 2 },
              })),
          ],
        })
      : undefined;
    const metricQuery = view
      ? { semantic: { viewId: view.id, metrics: ["total", "large"] } }
      : { metrics };
    const dashboard = await admin.createDashboard({
      title: "Browser verified analytics",
      filters: [
        {
          field: "market",
          label: filterLabel,
          type: "text",
          op: filterOperator,
        },
      ],
      charts: [
        {
          layout: { span: 8 },
          id: "markets",
          title: "Revenue by market",
          type: "bar",
          x: "market",
          series,
          query: {
            datasetId: dataset.id,
            dimensions: ["market"],
            ...metricQuery,
            orderBy: [{ field: "market", direction: "asc" }],
          },
        },
        {
          layout: { span: 4 },
          id: "trend",
          title: "Monthly revenue",
          type: "line",
          x: "month",
          series,
          query: {
            datasetId: dataset.id,
            dimensions: ["month"],
            ...metricQuery,
            orderBy: [{ field: "month", direction: "asc" }],
          },
        },
        {
          layout: { span: 12, newRow: true },
          id: "records",
          title: "Sales records",
          type: "table",
          query: {
            datasetId: dataset.id,
            dimensions: ["id", "market", "revenue"],
            orderBy: [{ field: "id", direction: "asc" }],
            limit: 2,
          },
        },
      ],
    });
    const hostDir = join(dir, "host");
    if (mcpCall)
      await mcpCall("host_init", { directory: "host", mode: "local" });
    else
      await run(process.execPath, [
        resolve("packages/cli/dist/index.js"),
        "init",
        hostDir,
      ]);
    await writeFile(
      join(hostDir, ".env"),
      `FLASHBOARD_URL=${apiOrigin}\nFLASHBOARD_IFRAME_ORIGIN=${apiOrigin}\nFLASHBOARD_ADMIN_TOKEN=${adminToken}\nFLASHBOARD_DASHBOARD_ID=${dashboard.id}\nFLASHBOARD_ROW_FILTERS=[{"field":"tenant_id","op":"eq","value":"alpha"}]\nHOST_ORIGIN=${hostOrigin}\nPORT=${hostPort}\nSESSION_TTL_SECONDS=${sessionTtl}\n`,
      { mode: 0o600 },
    );
    if (sqlDataset)
      await writeFile(
        join(hostDir, ".env"),
        `FLASHBOARD_ROW_FILTERS=[]\nFLASHBOARD_IDENTITY=${JSON.stringify({ [dataset.id]: { tenant: "alpha" } })}\n`,
        { flag: "a" },
      );
    async function startHost() {
      host = spawn(process.execPath, ["--env-file=.env", "server.mjs"], {
        cwd: hostDir,
        env: { PATH: process.env.PATH },
        stdio: ["ignore", "pipe", "pipe"],
      });
      host.stderr.resume();
      await new Promise((done, fail) => {
        const timer = setTimeout(
          () => fail(new Error("Generated browser host startup timed out")),
          10000,
        );
        const finish = (error) => {
          clearTimeout(timer);
          error ? fail(error) : done();
        };
        host.once("error", () =>
          finish(new Error("Generated browser host could not start")),
        );
        host.once("exit", () =>
          finish(new Error("Generated browser host exited before readiness")),
        );
        host.stdout.on("data", (chunk) => {
          if (chunk.toString().includes("Embed starter listening at "))
            finish();
        });
      });
    }
    await startHost();
    return {
      semantic,
      capabilities,
      hostOrigin,
      filterLabel,
      async enableHostFilters() {
        await stopChild(host);
        await writeFile(
          join(hostDir, ".env"),
          '\nFLASHBOARD_VIEWER_PERMISSIONS={"filters":true,"stateControls":["market"]}\n',
          { flag: "a" },
        );
        await startHost();
      },
      issueViewer(
        tenant,
        permissions,
        accessKey = tenant,
        controlOrigin,
        theme,
      ) {
        return admin.createEmbed(dashboard.id, {
          allowedOrigins: [apiOrigin, hostOrigin],
          permissions,
          theme,
          controlOrigin,
          accessKey,
          ...(sqlDataset
            ? { identity: { [dataset.id]: { tenant } } }
            : {
                rowFilters: [{ field: "tenant_id", op: "eq", value: tenant }],
              }),
        });
      },
      apiOrigin,
      authorToken: adminToken,
      getDefinition: () => admin.getDashboard(dashboard.id),
      dashboardId: dashboard.id,
      getRun: (id) => admin.getRun(id),
      listRuns: () => admin.listRuns(),
      dispose,
      async stageRelease() {
        if (!view) throw new Error("Semantic browser mode is required");
        const current = await sdk.getDashboard(dashboard.id);
        const { id, createdAt, updatedAt, ...definition } = current;
        const { id: viewId, ...model } = await sdk.getSemanticView(view.id);
        const draft = await admin.createDraft({
          name: "Browser publication",
          assets: [
            {
              kind: "dashboard",
              id,
              expectedVersion: (await sdk.getAssetRevision("dashboard", id))
                .version,
              definition: { ...definition, title: "Released analytics" },
            },
            {
              kind: "semanticView",
              id: viewId,
              expectedVersion: (
                await sdk.getAssetRevision("semanticView", viewId)
              ).version,
              definition: { ...model, name: "Released sales model" },
            },
          ],
        });
        const options = {
          expectedVersion: 1,
          ...(sqlDataset
            ? {
                validation: { [dataset.id]: { identity: { tenant: "alpha" } } },
              }
            : {}),
        };
        await admin.checkDraft(draft.id, options);
        const preview = await admin.previewDraft(draft.id, {
          ...options,
          query: {
            datasetId: dataset.id,
            semantic: { viewId, metrics: ["total"] },
            ...(sqlDataset ? { identity: { tenant: "alpha" } } : {}),
            filters: [{ field: "market", op: "eq", value: "US" }],
          },
        });
        return {
          preview,
          async embed() {
            const input = {
              ...options,
              dashboardId: id,
              policy: {
                allowedOrigins: [apiOrigin],
                ...(sqlDataset
                  ? { identity: { [dataset.id]: { tenant: "alpha" } } }
                  : {
                      rowFilters: [
                        { field: "tenant_id", op: "eq", value: "alpha" },
                      ],
                    }),
              },
            };
            if (!mcpCall) return sdk.createDraftEmbed(draft.id, input);
            const file = randomBytes(8).toString("hex") + ".json";
            const result = await mcpCall("draft_embed", {
              id: draft.id,
              input,
              file,
            });
            if (result.token || result.url || result.published !== false)
              throw new Error("Unsafe preview receipt");
            return JSON.parse(await readFile(join(dir, file), "utf8"));
          },
          async publish() {
            return admin.publishDraft(draft.id, options);
          },
          async rollback(id) {
            return admin.rollbackRelease(id, options);
          },
        };
      },
      async addLookupChart() {
        await writeFile(
          join(hostDir, ".env"),
          'FLASHBOARD_ROW_FILTERS=[{"field":"tenant_id","op":"eq","value":"alpha"}]\n',
          { flag: "a" },
        );
        await stopChild(host);
        await startHost();
        const source = await admin.createDataset({
          name: "Lookup sales",
          connectionId: connection.id,
          schema: "public",
          table: "sales",
          columns: ["id", "tenant_id", "revenue"],
        });
        const target = await admin.createDataset({
          name: "Order context",
          connectionId: connection.id,
          schema: "public",
          table: "sales",
          columns: ["id", "tenant_id", "country"],
        });
        const keys = [
          { field: "id", type: "number", label: "Order" },
          { field: "tenant_id", type: "string", label: "Tenant" },
        ];
        const lookup = await admin.createSemanticView({
          name: "Order markets",
          datasetId: target.id,
          grain: { kind: "rows", keys: ["tenant_id", "id"] },
          dimensions: [
            ...keys,
            { field: "country", type: "string", label: "Market" },
          ],
          metrics: [
            { id: "count", kind: "aggregate", op: "count", label: "Orders" },
          ],
        });
        const root = await admin.createSemanticView({
          name: "Related revenue",
          datasetId: source.id,
          grain: { kind: "rows", keys: ["tenant_id", "id"] },
          dimensions: keys,
          metrics: [
            {
              id: "revenue",
              kind: "aggregate",
              op: "sum",
              field: "revenue",
              label: "Revenue",
            },
          ],
          relationships: [
            {
              id: "context",
              targetViewId: lookup.id,
              cardinality: "one_to_one",
              on: [
                { source: "tenant_id", target: "tenant_id" },
                { source: "id", target: "id" },
              ],
            },
          ],
        });
        const { id, createdAt, updatedAt, ...input } = await admin.getDashboard(
          dashboard.id,
        );
        await admin.updateDashboard(
          id,
          {
            ...input,
            filters: [
              ...input.filters.map((control) => ({
                ...control,
                targets: input.charts.map((chart) => ({
                  chartId: chart.id,
                  field: control.field,
                })),
              })),
              {
                field: "related_market",
                label: "Related market",
                type: "text",
                targets: [{ chartId: "lookup", field: "related_market" }],
              },
            ],
            charts: [
              ...input.charts,
              {
                id: "lookup",
                title: "Revenue by related market",
                type: "bar",
                x: "related_market",
                y: "revenue",
                showExplanation: true,
                query: {
                  datasetId: source.id,
                  semantic: {
                    viewId: root.id,
                    metrics: ["revenue"],
                    relatedDimensions: [
                      {
                        relationshipId: "context",
                        field: "country",
                        as: "related_market",
                      },
                    ],
                  },
                  dimensions: ["related_market"],
                  orderBy: [{ field: "related_market", direction: "asc" }],
                },
                drilldown: {
                  dimensions: [],
                  details: {
                    columns: ["id", "related_market", "revenue"],
                    orderBy: [{ field: "id", direction: "asc" }],
                    limit: 1,
                  },
                },
              },
            ],
          },
          { expectedRevision: updatedAt },
        );
        return {
          async renameTarget() {
            const { id, ...view } = await sdk.getSemanticView(lookup.id);
            await sdk.updateSemanticView(
              id,
              {
                ...view,
                name: "Revised order markets",
              },
              {
                expectedVersion: (
                  await sdk.getAssetRevision("semanticView", id)
                ).version,
              },
            );
          },
          async restoreTarget() {
            const current = await sdk.getAssetRevision(
              "semanticView",
              lookup.id,
            );
            return sdk.restoreAssetVersion("semanticView", lookup.id, 1, {
              expectedVersion: current.version,
            });
          },
        };
      },
      async setInvalidGrain(invalid) {
        if (!view) throw new Error("Semantic browser mode is required");
        const { id, ...definition } = await sdk.getSemanticView(view.id);
        return sdk.updateSemanticView(
          id,
          {
            ...definition,
            grain: {
              ...definition.grain,
              enforce: true,
              keys: invalid ? ["tenant_id"] : ["tenant_id", "id"],
            },
          },
          {
            expectedVersion: (await sdk.getAssetRevision("semanticView", id))
              .version,
          },
        );
      },
      enableExplanations: async () => {
        const { id, createdAt, updatedAt, ...input } = await admin.getDashboard(
          dashboard.id,
        );
        return admin.updateDashboard(
          id,
          {
            ...input,
            charts: input.charts.map((c) => ({ ...c, showExplanation: true })),
          },
          { expectedRevision: updatedAt },
        );
      },
      addTimeDrillChart: async () => {
        const source = await admin.createDataset({
          name: "Time drill source",
          connectionId: connection.id,
          columns: ["id", "occurred_at", "amount", "market", "tenant_id"],
          sql: {
            text: "SELECT id,CAST(month || '-01 12:00:00' AS TIMESTAMPTZ) AS occurred_at,revenue AS amount,country AS market,tenant_id FROM public.sales WHERE tenant_id=:tenant",
            parameters: [
              { name: "tenant", type: "string", source: "identity" },
            ],
          },
          validation: { identity: { tenant: "alpha" } },
        });
        await writeFile(
          join(hostDir, ".env"),
          `FLASHBOARD_IDENTITY=${JSON.stringify({ ...(sqlDataset ? { [dataset.id]: { tenant: "alpha" } } : {}), [source.id]: { tenant: "alpha" } })}\n`,
          { flag: "a" },
        );
        await stopChild(host);
        await startHost();
        const view = await admin.createSemanticView({
          name: "Time drill metrics",
          datasetId: source.id,
          grain: { kind: "rows", keys: ["tenant_id", "id"] },
          dimensions: [
            {
              field: "occurred_at",
              label: "Order time",
              type: "timestamp",
              filterable: true,
            },
            {
              field: "market",
              label: "Market",
              type: "string",
              filterable: true,
            },
          ],
          time: {
            field: "occurred_at",
            timezone: "America/New_York",
            grains: ["month", "day"],
          },
          metrics: [
            {
              id: "revenue",
              label: "Revenue",
              kind: "aggregate",
              op: "sum",
              field: "amount",
            },
          ],
        });
        const { id, createdAt, updatedAt, ...input } = await admin.getDashboard(
          dashboard.id,
        );
        return admin.updateDashboard(
          id,
          {
            ...input,
            charts: [
              ...input.charts,
              {
                id: "time-drill",
                title: "Monthly revenue exploration",
                type: "line",
                x: "period",
                y: "revenue",
                query: {
                  datasetId: source.id,
                  semantic: { viewId: view.id, metrics: ["revenue"] },
                  timeDimensions: [
                    { field: "occurred_at", grain: "month", as: "period" },
                  ],
                  orderBy: [{ field: "period", direction: "asc" }],
                },
                drilldown: {
                  time: { type: "timestamp", grains: [] },
                  dimensions: ["market"],
                  details: {
                    columns: ["id", "market", "amount"],
                    orderBy: [{ field: "id", direction: "asc" }],
                    limit: 1,
                  },
                },
              },
            ],
          },
          { expectedRevision: updatedAt },
        );
      },
      addDrillCharts: async () => {
        const { id, createdAt, updatedAt, ...input } = await admin.getDashboard(
          dashboard.id,
        );
        return admin.updateDashboard(
          id,
          {
            ...input,
            charts: input.charts.map((c) =>
              c.id !== "markets"
                ? c
                : {
                    ...c,
                    drilldown: {
                      dimensions: ["month"],
                      details: {
                        columns: ["id", "market", "month", "revenue"],
                        orderBy: [{ field: "id", direction: "asc" }],
                        limit: 1,
                      },
                    },
                  },
            ),
          },
          { expectedRevision: updatedAt },
        );
      },
      addMappedCharts: async () => {
        // SQL-mode hosts normally use only per-dataset identity. The new table
        // dataset also needs a signed source restriction in the shared session.
        await writeFile(
          join(hostDir, ".env"),
          'FLASHBOARD_ROW_FILTERS=[{"field":"tenant_id","op":"eq","value":"alpha"}]\n',
          { flag: "a" },
        );
        await stopChild(host);
        await startHost();
        const source = await admin.createDataset({
          name: "Direct countries",
          connectionId: connection.id,
          schema: "public",
          table: "sales",
          columns: ["country", "revenue", "tenant_id"],
        });
        return admin.updateDashboard(
          dashboard.id,
          {
            title: dashboard.title,
            filters: [
              {
                field: "territory",
                label: "Market selection",
                type: "text",
                targets: [
                  { chartId: "markets", field: "market" },
                  { chartId: "countries", field: "country" },
                ],
              },
            ],
            charts: [
              ...dashboard.charts,
              {
                id: "countries",
                title: "Country totals",
                type: "bar",
                x: "country",
                y: "total",
                query: {
                  datasetId: source.id,
                  dimensions: ["country"],
                  metrics: [{ op: "sum", field: "revenue", as: "total" }],
                  orderBy: [{ field: "country", direction: "asc" }],
                },
              },
            ],
          },
          {
            expectedVersion: (
              await admin.getAssetRevision("dashboard", dashboard.id)
            ).version,
          },
        );
      },
      addCalendarChart: async () => {
        const source = await admin.createDataset({
          name: "Calendar source",
          connectionId: connection.id,
          columns: ["occurred_at", "amount", "market", "tenant_id"],
          sql: {
            text: "SELECT occurred_at,amount,segment AS market,tenant AS tenant_id FROM public.calendar_sales WHERE tenant=:tenant",
            parameters: [
              { name: "tenant", type: "string", source: "identity" },
            ],
          },
          validation: { identity: { tenant: "alpha" } },
        });
        await writeFile(
          join(hostDir, ".env"),
          `FLASHBOARD_IDENTITY=${JSON.stringify({ ...(sqlDataset ? { [dataset.id]: { tenant: "alpha" } } : {}), [source.id]: { tenant: "alpha" } })}\n`,
          { flag: "a" },
        );
        await stopChild(host);
        await startHost();
        const view = await admin.createSemanticView({
          name: "Calendar metrics",
          datasetId: source.id,
          grain: { kind: "rows", keys: ["occurred_at", "market", "tenant_id"] },
          dimensions: [
            { field: "occurred_at", label: "When", type: "timestamp" },
            { field: "market", label: "Market", type: "string" },
          ],
          time: { field: "occurred_at", timezone: "UTC", grains: ["day"] },
          metrics: [
            {
              id: "revenue",
              label: "Revenue",
              kind: "aggregate",
              op: "sum",
              field: "amount",
              format: { style: "currency", currency: "USD", precision: 2 },
            },
            { id: "orders", label: "Orders", kind: "aggregate", op: "count" },
          ],
        });
        const query = {
          datasetId: source.id,
          semantic: { viewId: view.id, metrics: ["revenue", "orders"] },
          timeSeries: { fill: "calendar" },
          windowMetrics: [
            { op: "running_sum", field: "revenue", as: "cumulative" },
            {
              op: "moving_average",
              field: "revenue",
              as: "average_2",
              periods: 2,
            },
          ],
          timeRange: {
            field: "occurred_at",
            type: "timestamp",
            range: { kind: "absolute", start: "2026-03-01", end: "2026-03-06" },
          },
          timeDimensions: [{ field: "occurred_at", grain: "day", as: "day" }],
          orderBy: [{ field: "day", direction: "asc" }],
        };
        const { id, createdAt, updatedAt, ...definition } =
          await admin.getDashboard(dashboard.id);
        return admin.updateDashboard(
          id,
          {
            ...definition,
            charts: [
              ...definition.charts,
              {
                id: "calendar",
                title: "Daily revenue with gaps",
                type: "line",
                x: "day",
                series: [
                  { field: "revenue", label: "Daily revenue" },
                  { field: "cumulative", label: "Cumulative revenue" },
                  { field: "average_2", label: "2-day average" },
                ],
                query,
              },
            ],
          },
          { expectedRevision: updatedAt },
        );
      },
      async orderExample() {
        const { id, createdAt, updatedAt, ...definition } =
          await sdk.getDashboard(dashboard.id);
        const cap = {
          filters: true,
          stateControls: ["market"],
          details: true,
          actions: ["openOrder"],
        };
        await sdk.updateDashboard(
          id,
          {
            ...definition,
            permissions: cap,
            charts: [
              ...definition.charts.map((c) =>
                c.id === "records"
                  ? { ...c, action: { name: "openOrder", field: "id" } }
                  : c,
              ),
              {
                id: "amount",
                type: "metric",
                title: "Total",
                y: "total",
                query: { datasetId: dataset.id, ...metricQuery },
              },
            ],
          },
          { expectedRevision: updatedAt },
        );
        return (allowed) =>
          this.issueViewer(
            "alpha",
            { ...cap, actions: allowed ? cap.actions : [] },
            "orders",
            hostOrigin,
          );
      },
      async marketExample() {
        const saved = await this.addTimeDrillChart();
        const { datasetId, semantic } = saved.charts.find(
          (c) => c.id === "time-drill",
        ).query;
        const permissions = {
          filters: true,
          explain: true,
          analytics: {
            viewId: semantic.viewId,
            metrics: ["revenue"],
            dimensions: ["market"],
            filters: ["market"],
            grains: ["month"],
          },
        };
        const { id } = await admin.updateDashboard(
          dashboard.id,
          {
            title: "Revenue by market",
            permissions,
            charts: [
              {
                id: "all",
                title: "Total",
                type: "metric",
                y: "revenue",
                query: { datasetId, semantic },
              },
              {
                id: "markets",
                title: "Markets",
                type: "bar",
                x: "market",
                y: "revenue",
                query: { datasetId, semantic, dimensions: ["market"] },
              },
            ],
          },
          { expectedRevision: saved.updatedAt },
        );
        return admin.createEmbed(id, {
          allowedOrigins: [apiOrigin, hostOrigin],
          accessKey: "synthetic-market-user",
          permissions,
          identity: { [datasetId]: { tenant: "alpha" } },
        });
      },
      async controlledExample(headless = false) {
        const saved = await this.addComparisonCharts();
        const trend = saved.charts.find((c) => c.id === "comparison-trend");
        const period = saved.dateFilters.find(
          (f) => f.id === "comparison-period",
        );
        const { datasetId, semantic } = trend.query;
        const permissions = headless
          ? {
              filters: true,
              drill: true,
              comparison: true,
              explain: true,
              analytics: {
                viewId: semantic.viewId,
                metrics: ["revenue"],
                dimensions: ["market"],
                filters: ["market", "occurred_at"],
                grains: ["day"],
              },
            }
          : undefined;
        const fixed = {
          id: "fixed",
          title: "All US revenue",
          type: "metric",
          y: "revenue",
          query: {
            datasetId,
            semantic,
            filters: [{ field: "market", op: "eq", value: "US" }],
          },
        };
        const { id } = await admin.updateDashboard(
          dashboard.id,
          {
            title: "Embedded controls",
            permissions,
            filters: [
              {
                field: "market",
                type: "text",
                label: "Market",
                targets: [{ chartId: trend.id, field: "market" }],
              },
            ],
            dateFilters: [
              {
                ...period,
                targets: period.targets.filter((t) => t.chartId === trend.id),
              },
            ],
            charts: [trend, fixed],
          },
          { expectedRevision: saved.updatedAt },
        );
        return (read = true, accessKey = "synthetic-control-user") =>
          admin.createEmbed(id, {
            allowedOrigins: [apiOrigin, hostOrigin],
            controlOrigin: hostOrigin,
            accessKey,
            permissions: permissions ?? {
              filters: true,
              drill: true,
              details: true,
              comparison: true,
              ...(read
                ? {
                    stateControls: ["market", "comparison-period"],
                    statePaths: true,
                  }
                : {}),
            },
            identity: { [datasetId]: { tenant: "alpha" } },
          });
      },
      addComparisonCharts: async () => {
        queryTime = Date.parse("2026-04-15T12:00:00Z");
        const source = await admin.createDataset({
          name: "Comparison source",
          connectionId: connection.id,
          columns: ["occurred_at", "amount", "market", "tenant_id"],
          sql: {
            text: "SELECT occurred_at,amount,segment AS market,tenant AS tenant_id FROM public.comparison_sales WHERE tenant=:tenant",
            parameters: [
              { name: "tenant", source: "identity", type: "string" },
            ],
          },
          validation: { identity: { tenant: "alpha" } },
        });
        await writeFile(
          join(hostDir, ".env"),
          `FLASHBOARD_IDENTITY=${JSON.stringify({ ...(sqlDataset ? { [dataset.id]: { tenant: "alpha" } } : {}), [source.id]: { tenant: "alpha" } })}\n`,
          { flag: "a" },
        );
        await stopChild(host);
        await startHost();
        const view = await admin.createSemanticView({
          name: "Comparison metrics",
          datasetId: source.id,
          grain: { kind: "rows", keys: ["occurred_at", "market", "tenant_id"] },
          dimensions: [
            { field: "occurred_at", label: "When", type: "timestamp" },
            { field: "market", label: "Market", type: "string" },
          ],
          time: {
            field: "occurred_at",
            timezone: "UTC",
            grains: ["day", "month"],
          },
          metrics: [
            {
              id: "revenue",
              label: "Revenue",
              kind: "aggregate",
              op: "sum",
              field: "amount",
              format: { style: "currency", currency: "USD", precision: 2 },
            },
          ],
        });
        const query = {
          datasetId: source.id,
          semantic: { viewId: view.id, metrics: ["revenue"] },
          comparison: {
            range: {
              field: "occurred_at",
              type: "timestamp",
              range: { kind: "relative", unit: "month", count: 1 },
            },
            baseline: "previous_period",
          },
        };
        const { id, createdAt, updatedAt, ...definition } =
          await admin.getDashboard(dashboard.id);
        return admin.updateDashboard(
          id,
          {
            ...definition,
            dateFilters: [
              ...(definition.dateFilters ?? []),
              {
                id: "comparison-period",
                label: "Revenue period",
                defaultRange: { kind: "relative", unit: "month", count: 1 },
                comparison: { baseline: "previous_period" },
                targets: [
                  "comparison",
                  "comparison-trend",
                  "comparison-segments",
                ].map((chartId) => ({
                  chartId,
                  field: "occurred_at",
                  type: "timestamp",
                })),
              },
            ],
            charts: [
              ...definition.charts,
              {
                id: "comparison",
                title: "Revenue compared",
                type: "metric",
                y: "revenue",
                query,
              },
              {
                id: "comparison-trend",
                title: "Revenue trend compared",
                drilldown: {
                  time: { type: "timestamp", grains: [] },
                  dimensions: ["market"],
                  details: {
                    columns: ["occurred_at", "market", "amount"],
                    orderBy: [{ field: "occurred_at", direction: "asc" }],
                  },
                },
                type: "line",
                x: "period",
                series: [
                  { field: "revenue", label: "Current" },
                  { field: "revenue__previous", label: "Previous" },
                ],
                query: {
                  ...query,
                  comparison: {
                    ...query.comparison,
                    timeAlignment: "position",
                  },
                  timeDimensions: [
                    { field: "occurred_at", grain: "day", as: "period" },
                  ],
                  orderBy: [
                    { field: "period", direction: "asc", nulls: "last" },
                    {
                      field: "period__previous",
                      direction: "asc",
                      nulls: "last",
                    },
                  ],
                },
              },
              {
                id: "comparison-previous",
                title: "Previous period only",
                drilldown: {
                  time: { type: "timestamp", grains: [] },
                  dimensions: ["market"],
                  details: {
                    columns: ["occurred_at", "market", "amount"],
                    orderBy: [{ field: "occurred_at", direction: "asc" }],
                  },
                },
                type: "line",
                x: "period",
                series: [
                  { field: "revenue", label: "Current" },
                  { field: "revenue__previous", label: "Previous" },
                ],
                query: {
                  ...query,
                  comparison: {
                    timeAlignment: "position",
                    range: {
                      field: "occurred_at",
                      type: "timestamp",
                      range: {
                        kind: "instant",
                        start: "2026-04-01T00:00:00Z",
                        end: "2026-04-01T00:00:00Z",
                      },
                    },
                    baseline: {
                      kind: "absolute",
                      start: "2026-03-10",
                      end: "2026-03-12",
                    },
                  },
                  timeDimensions: [
                    { field: "occurred_at", grain: "day", as: "period" },
                  ],
                  orderBy: [{ field: "period__previous", direction: "asc" }],
                },
              },
              {
                id: "comparison-segments",
                title: "Revenue by segment",
                type: "bar",
                x: "market",
                series: [
                  { field: "revenue", label: "Current" },
                  { field: "revenue__previous", label: "Previous" },
                ],
                query: {
                  ...query,
                  dimensions: ["market"],
                  orderBy: [{ field: "market", direction: "asc" }],
                },
              },
            ],
          },
          { expectedRevision: updatedAt },
        );
      },
      revoke: () => admin.revokeEmbeds(dashboard.id),
      revokeLogin: (accessKey) =>
        admin.revokeEmbedSessions(dashboard.id, { accessKey }),
      revokeSession: (sessionId) =>
        admin.revokeEmbedSessions(dashboard.id, { sessionId }),
      setQueryTime: (iso) => {
        queryTime = Date.parse(iso);
      },
      addTimezoneChart: async (
        weekly = false,
        dateRange = false,
        controls = false,
      ) => {
        const source = await admin.createDataset({
          name: "Reporting timezone source",
          connectionId: connection.id,
          columns: ["occurred_at", "amount", "tenant_id", "market"],
          sql: {
            text: `SELECT occurred_at, amount, tenant AS tenant_id, 'US' AS market FROM public.reporting_times WHERE scenario = '${weekly ? "spring_week" : "fall"}' AND tenant = :tenant`,
            parameters: [
              { name: "tenant", source: "identity", type: "string" },
            ],
          },
          validation: { identity: { tenant: "alpha" } },
        });
        await writeFile(
          join(hostDir, ".env"),
          `FLASHBOARD_IDENTITY=${JSON.stringify({ ...(sqlDataset ? { [dataset.id]: { tenant: "alpha" } } : {}), [source.id]: { tenant: "alpha" } })}\n`,
          { flag: "a" },
        );
        await stopChild(host);
        await startHost();
        const calendar = weekly
          ? await admin.createSemanticView({
              name: "Sunday reporting calendar",
              datasetId: source.id,
              grain: { kind: "rows", keys: ["occurred_at", "tenant_id"] },
              dimensions: [
                { field: "occurred_at", label: "When", type: "timestamp" },
                { field: "market", label: "Market", type: "string" },
              ],
              metrics: [
                {
                  id: "total",
                  label: "Amount",
                  kind: "aggregate",
                  op: "sum",
                  field: "amount",
                },
              ],
              time: {
                field: "occurred_at",
                timezone: "America/New_York",
                weekStart: 7,
                grains: ["week"],
              },
            })
          : undefined;
        const { id, createdAt, updatedAt, ...input } = await admin.getDashboard(
          dashboard.id,
        );
        return admin.updateDashboard(
          id,
          {
            ...input,
            ...(controls
              ? {
                  dateFilters: [
                    {
                      id: "reporting",
                      label: "Reporting period",
                      targets: [
                        {
                          chartId: "zoned",
                          field: "occurred_at",
                          type: "timestamp",
                        },
                      ],
                      defaultRange: {
                        kind: "absolute",
                        start: "2026-03-08",
                        end: "2026-03-09",
                      },
                      presets: [
                        {
                          id: "current_week",
                          label: "This week to date",
                          range: { kind: "current", unit: "week" },
                        },
                        {
                          id: "rolling24",
                          label: "Last 24 hours",
                          range: { kind: "rolling", unit: "hour", count: 24 },
                        },
                        {
                          id: "week",
                          label: "Reporting week",
                          range: {
                            kind: "absolute",
                            start: "2026-03-08",
                            end: "2026-03-15",
                          },
                        },
                      ],
                    },
                  ],
                }
              : {}),
            charts: [
              ...input.charts,
              {
                id: "zoned",
                title: weekly
                  ? "Sunday reporting weeks"
                  : "New York repeated hours",
                type: "line",
                x: "period",
                y: "total",
                query: {
                  datasetId: source.id,
                  ...(dateRange
                    ? {
                        timeRange: {
                          field: "occurred_at",
                          type: "timestamp",
                          range: {
                            kind: "absolute",
                            start: "2026-03-08",
                            end: "2026-03-15",
                          },
                        },
                      }
                    : {}),
                  timeDimensions: [
                    {
                      field: "occurred_at",
                      grain: weekly ? "week" : "hour",
                      as: "period",
                      ...(weekly ? {} : { timezone: "America/New_York" }),
                    },
                  ],
                  ...(calendar
                    ? { semantic: { viewId: calendar.id, metrics: ["total"] } }
                    : {
                        metrics: [{ op: "sum", field: "amount", as: "total" }],
                      }),
                  orderBy: [{ field: "period", direction: "asc" }],
                },
              },
            ],
          },
          { expectedRevision: updatedAt },
        );
      },
      addFormattingCharts: async () => {
        if (!view) throw new Error("Semantic browser fixture required");
        const { id, createdAt, updatedAt, ...input } = await admin.getDashboard(
          dashboard.id,
        );
        return admin.updateDashboard(
          id,
          {
            ...input,
            charts: [
              {
                id: "total-kpi",
                title: "Formatted revenue",
                type: "metric",
                y: "total",
                query: {
                  datasetId: dataset.id,
                  semantic: { viewId: view.id, metrics: ["total"] },
                },
              },
              {
                id: "share-kpi",
                title: "Large order share",
                type: "metric",
                y: "large_share",
                query: {
                  datasetId: dataset.id,
                  semantic: { viewId: view.id, metrics: ["large_share"] },
                },
              },
              ...input.charts,
            ],
          },
          { expectedRevision: updatedAt },
        );
      },
      setLayouts: async (layouts) => {
        const { id, createdAt, updatedAt, ...input } = await admin.getDashboard(
          dashboard.id,
        );
        return admin.updateDashboard(
          id,
          {
            ...input,
            charts: input.charts.map((chart, index) => ({
              ...chart,
              layout: layouts[index],
            })),
          },
          { expectedRevision: updatedAt },
        );
      },
      containsSecret: (text) =>
        [uri, adminToken, tokenSecret, connectionKey].some((value) =>
          text.includes(value),
        ),
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}
