import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { appendFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify, parseEnv } from "node:util";
import { createClient } from "@flash_board/client";

export const run = promisify(execFile);
export const cli = new URL(
  "./node_modules/@flash_board/cli/dist/index.js",
  import.meta.url,
);
const image =
  "ghcr.io/nexusfox88/flashboard@sha256:8dbbe610b9aad6b7dfad42f08015da211d2470559b40aca9e78584ca2224fa59";

export function service(root) {
  const serviceDir = join(root, "demo/service");
  const compose = (...args) =>
    run("docker", ["compose", ...args], { cwd: serviceDir, timeout: 150000 });
  let initialized = false;
  const dispose = async () => {
    if (initialized) await compose("down", "-v");
  };
  const start = async () => {
    await run(process.execPath, [fileURLToPath(cli), "demo", "demo"], {
      cwd: root,
      env: { ...process.env, FLASHBOARD_DEMO_IMAGE: image },
      timeout: 210000,
    });
    initialized = true;
    const {
      FLASHBOARD_URL: baseUrl,
      HOST_ORIGIN: host,
      FLASHBOARD_ADMIN_TOKEN: token,
    } = parseEnv(await readFile(join(root, "demo/host/.env"), "utf8"));
    const admin = createClient({ baseUrl, token });
    const db = new DatabaseSync(join(serviceDir, "reporting/review.db"));
    try {
      db.exec(await readFile(new URL("./orders.sql", import.meta.url), "utf8"));
      // Independent reference totals, in whole dollars. No dashboard queries.
      const rows = db
        .prepare(
          "SELECT tenant, SUM(gross), SUM(refund), SUM(gross) - SUM(refund) FROM orders GROUP BY tenant ORDER BY tenant",
        )
        .all();
      assert.deepEqual(
        rows.map((r) => Object.values(r)),
        [
          ["acme", 4000, 300, 3700],
          ["beta", 9000, 500, 8500],
        ],
      );
    } finally {
      db.close();
    }
    const conn = await admin.createConnection({
      name: "Review",
      connectionString: "sqlite:///sources/review.db",
    });
    const validation = { identity: { tenant: "acme" } };
    const ds = await admin.createDataset({
      name: "Sales",
      connectionId: conn.id,
      columns: ["id", "tenant", "gross", "refund", "net"],
      sql: {
        text: "SELECT id, tenant, gross, refund, gross - refund AS net FROM orders WHERE tenant = :tenant",
        parameters: [{ name: "tenant", type: "string", source: "identity" }],
      },
      validation,
    });
    const view = await admin.createSemanticView({
      name: "Orders",
      datasetId: ds.id,
      grain: { kind: "rows", keys: ["id"] },
      dimensions: [{ field: "tenant", type: "string", label: "Tenant" }],
      metrics: [
        {
          kind: "aggregate",
          id: "revenue",
          label: "Revenue",
          op: "sum",
          field: "gross",
        },
      ],
    });
    const boards = [];
    for (const title of ["Executive", "Customer"])
      boards.push(
        await admin.createDashboard({
          title,
          charts: [
            {
              id: "total",
              title: "Revenue",
              type: "metric",
              y: "revenue",
              query: {
                datasetId: ds.id,
                semantic: { viewId: view.id, metrics: ["revenue"] },
              },
            },
          ],
        }),
      );
    const grant = (scope) =>
      admin.createServiceCredential({
        name: scope,
        scopes: [
          "catalog:read",
          "datasets:read",
          "dashboards:read",
          "queries:execute",
          "releases:read",
          scope,
        ],
        connectionIds: [conn.id],
        expiresIn: 1800,
      });
    const editor = await grant("releases:write");
    const publisher = await grant("releases:publish");
    const policy = (tenant) => ({
      allowedOrigins: [baseUrl],
      expiresIn: 240,
      rowFilters: [{ field: "tenant", op: "eq", value: tenant }],
      identity: { [ds.id]: { tenant } },
    });
    const rules = boards.map((board) => ({
      credentialId: editor.credential.id,
      dashboardId: board.id,
      tenantField: "tenant",
      connectionIds: [conn.id],
      policy: policy("acme"),
    }));
    await appendFile(
      join(serviceDir, ".env"),
      "\nFLASHBOARD_PROJECT_PREVIEW='" + JSON.stringify(rules) + "'\n",
    );
    await compose("up", "-d", "--no-build", "--wait", "--wait-timeout", "120");
    return {
      baseUrl,
      host,
      editor,
      publisher,
      admin,
      boards,
      policy,
      validation: { [ds.id]: validation },
    };
  };
  return { start, dispose };
}
