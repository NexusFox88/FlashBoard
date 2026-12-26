import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import { chmod, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import Database from "better-sqlite3";
import { createServer } from "../../apps/server/dist/index.js";
import { createClient } from "@flash_board/client";

export const hash = (data) => createHash("sha256").update(data).digest("hex");
export const save = (file, value) =>
  writeFile(file, JSON.stringify(value), { mode: 0o600 });
export async function fixture({
  operationsRetention = 0,
  executor,
  explain = false,
} = {}) {
  const dir = await mkdtemp(join(tmpdir(), "fb-ledger-"));
  const file = join(dir, "ledger.db");
  const db = new Database(file);
  db.exec(await readFile(new URL("ledger.sql", import.meta.url), "utf8"));
  if (explain)
    db.exec(
      "CREATE VIEW monthly_ledger AS SELECT *, month || '-01' AS month_start FROM ledger",
    );
  db.close();
  await chmod(file, 0o444);
  const secret = () => randomBytes(32).toString("hex");
  const config = {
    operationsRetention,
    dataDir: join(dir, "metadata"),
    metadataBackend: "json",
    adminToken: secret(),
    tokenSecret: secret(),
    connectionKey: randomBytes(32).toString("base64"),
    staticDir: resolve("apps/playground/dist"),
    releaseProtectionDir: undefined,
  };
  let server;
  async function close() {
    if (server?.listening) {
      server.close();
      await once(server, "close");
    }
  }
  async function dispose() {
    await close();
    await rm(dir, { recursive: true, force: true });
  }
  try {
    const listen = async (port) => {
      server = await createServer(config, { executor });
      server.listen(port, "127.0.0.1");
      await once(server, "listening");
      return server.address().port;
    };
    const port = await listen(0);
    const baseUrl = "http://127.0.0.1:" + port;
    const client = (token) => createClient({ baseUrl, token });
    const admin = client(config.adminToken);
    const connection = await admin.createConnection({
      name: "Frozen ledger",
      connectionString: "sqlite://" + file,
    });
    const source = await admin.createDataset({
      name: "Orders",
      connectionId: connection.id,
      schema: "main",
      table: explain ? "monthly_ledger" : "ledger",
      columns: [
        "tenant",
        "order_id",
        "month",
        "gross",
        "settled_usd",
        "net",
        "repeated",
        "pending",
        "beta_error",
        ...(explain ? ["month_start"] : []),
      ],
    });
    const definition = {
      name: "Sales",
      datasetId: source.id,
      grain: { kind: "rows", keys: ["tenant", "order_id"] },
      dimensions: ["tenant", "month", ...(explain ? ["month_start"] : [])].map(
        (field) => ({
          field,
          label: field,
          type: field === "month_start" ? "date" : "string",
        }),
      ),
      ...(explain
        ? { time: { field: "month_start", timezone: "UTC", grains: ["month"] } }
        : {}),
      metrics: [
        {
          id: "revenue",
          label: "Revenue",
          kind: "aggregate",
          op: "sum",
          field: "gross",
          ...(explain
            ? {
                format: { style: "currency", currency: "USD", precision: 2 },
                description: "Gross order amount.",
              }
            : {}),
        },
        { id: "orders", label: "Orders", kind: "aggregate", op: "count" },
      ],
    };
    const model = await admin.createSemanticView(definition);
    const single = (id, metric = "revenue") => ({
      id,
      title: id,
      ...(explain ? { showExplanation: true } : {}),
      type: "metric",
      y: metric,
      query: {
        datasetId: source.id,
        ...(explain && id === "total"
          ? {
              timeRange: {
                field: "month_start",
                type: "date",
                range: {
                  kind: "absolute",
                  start: "2026-01-01",
                  end: "2026-02-01",
                },
              },
            }
          : {}),
        semantic: { viewId: model.id, metrics: [metric] },
      },
    });
    const trend = single("trend");
    trend.type = "line";
    trend.x = "month";
    trend.query.dimensions = ["month"];
    const detail = {
      ...trend,
      id: "statement",
      title: "Monthly statement",
      type: "bar",
      drilldown: {
        dimensions: [],
        details: {
          columns: ["order_id", "gross", "settled_usd"],
          orderBy: [{ field: "order_id", direction: "asc" }],
        },
      },
    };
    const board = await admin.createDashboard({
      title: "January 2026 · USD",
      charts: [single("total"), trend, detail, single("count", "orders")],
    });
    const grant = async (name, extra) => {
      const { token, credential } = await admin.createServiceCredential({
        name,
        scopes: [
          "releases:read",
          "queries:execute",
          "datasets:read",
          "dashboards:read",
          ...extra,
        ],
        connectionIds: [connection.id],
        expiresIn: 1800,
      });
      return { id: credential.id, token, api: client(token) };
    };
    const author = await grant("Author", ["releases:write"]);
    const verifier = await grant("Independent verifier", ["embeds:write"]);
    const publisher = await grant("Publisher", ["releases:publish"]);
    const combined = await grant("Combined negative control", [
      "releases:write",
      "releases:publish",
    ]);
    const profile = {
      environment: "ledger-ci",
      verifierId: verifier.id,
      sources: { [connection.id]: hash(await readFile(file)) },
    };
    const policy = {
      finance: { details: true, drill: true, exportCsv: true },
      support: { details: false, drill: false, exportCsv: false },
    };
    const suite = {
      month: "2026-01",
      currency: "USD",
      tenants: { alpha: [1200, 1130], beta: [460, 460] },
      status: "settled",
    };
    const set = (name, value) => save(join(dir, name + ".json"), value);
    await set("environment", profile);
    await set("suite", suite);
    await set("policy", policy);
    await close();
    config.publicAppUrl = baseUrl;
    config.releaseProtectionDir = dir;
    await listen(port);
    async function proposal(field) {
      const proposed = structuredClone(definition);
      proposed.metrics[0].field = field;
      if (explain && field === "net")
        proposed.metrics[0].description = "Gross less settled refunds.";
      const { currentVersion } = await admin.listAssetHistory(
        "semanticView",
        model.id,
      );
      return {
        name: "Recognize settled refunds",
        assets: [
          {
            kind: "semanticView",
            id: model.id,
            expectedVersion: currentVersion,
            definition: proposed,
          },
        ],
      };
    }
    const create = async (field) =>
      author.api.createDraft(await proposal(field));
    const viewer = (token) =>
      createClient({
        baseUrl,
        token,
        fetch: (url, init) =>
          fetch(url, {
            ...init,
            headers: { ...init.headers, Origin: baseUrl },
          }),
      });
    const scope = (tenant, permissions) => ({
      allowedOrigins: [baseUrl],
      expiresIn: 240,
      rowFilters: [{ field: "tenant", op: "eq", value: tenant }],
      permissions,
    });
    return {
      dir,
      file,
      baseUrl,
      admin,
      author,
      verifier,
      publisher,
      combined,
      profile,
      policy,
      suite,
      connection,
      source,
      board,
      model,
      set,
      viewer,
      scope,
      proposal,
      create,
      async restart(rotate = false, overlap = 0) {
        await close();
        if (rotate) {
          config.previousTokenSecrets = overlap
            ? [
                {
                  secret: config.tokenSecret,
                  expiresAt: Math.floor(Date.now() / 1000) + overlap,
                },
              ]
            : [];
          config.tokenSecret = secret();
        }
        await listen(port);
      },
      dispose,
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}
