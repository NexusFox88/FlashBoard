import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer as netServer } from "node:net";
import { createServer } from "../apps/server/dist/index.js";
if (!process.env.TEST_DATABASE_URL)
  throw new Error(
    "TEST_DATABASE_URL required; apply tests/fixture.sql to an isolated database first",
  );
const root = resolve("."),
  dir = await mkdtemp(join(tmpdir(), "flashboard-distribution-"));
const admin = randomBytes(32).toString("hex");
const server = await createServer({
  adminToken: admin,
  tokenSecret: randomBytes(32).toString("hex"),
  connectionKey: randomBytes(32).toString("base64"),
  dataDir: join(dir, "state"),
  staticDir: join(root, "apps/playground/dist"),
  publicAppUrl: "http://localhost:4173",
  port: 0,
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
let host;
function run(command, args, env = {}, cwd = dir, expected = 0) {
  return new Promise((done, fail) => {
    const p = spawn(command, args, { cwd, env: { ...process.env, ...env } });
    let out = "",
      err = "";
    p.stdout.on("data", (b) => (out += b));
    p.stderr.on("data", (b) => (err += b));
    p.on("error", fail);
    p.on("close", (code) => {
      if (code !== expected)
        return fail(
          new Error(
            `Command ${command} failed (${code}); stage ${args[1] ?? args[0]}; output withheld to protect credentials`,
          ),
        );
      done({ out, err });
    });
  });
}
try {
  await writeFile(
    join(dir, "package.json"),
    ' {"private":true,"type":"module"}',
  );
  await run("npm", [
    "install",
    "--no-audit",
    "--no-fund",
    ...["schema", "client", "react", "cli"].map((n) =>
      join(root, `release/flashboard-${n}-0.1.0.tgz`),
    ),
  ]);
  const page = await fetch(base);
  assert.equal(page.status, 200);
  const builtHtml = await page.text();
  const bundle = builtHtml.match(/src="([^"]+\.js)"/);
  assert.ok(bundle);
  assert.equal((await fetch(new URL(bundle[1], base))).status, 200);
  assert.equal((await fetch(base + "/.env")).status, 404);
  const env = {
    FLASHBOARD_URL: base,
    FLASHBOARD_ADMIN_TOKEN: admin,
    PG_CONNECTION_STRING: process.env.TEST_DATABASE_URL,
    FLASHBOARD_TOKEN: "",
    FLASHBOARD_ORIGIN: "",
  };
  const cli = async (args, overrides = {}) =>
    JSON.parse(
      (
        await run(
          process.execPath,
          [join(dir, "node_modules/@flashboard/cli/dist/index.js"), ...args],
          { ...env, ...overrides },
        )
      ).out,
    );
  await cli(["init", "host"]);
  assert.match(
    await readFile(join(dir, "host", "CLAUDE.md"), "utf8"),
    /AGENTS.md/,
  );
  assert.match(
    await readFile(join(dir, "host", "AGENTS.md"), "utf8"),
    /chart query/,
  );
  const rejected = await run(
    process.execPath,
    [join(dir, "node_modules/@flashboard/cli/dist/index.js"), "init", "host"],
    env,
    dir,
    1,
  );
  assert.equal(JSON.parse(rejected.err).error.code, "TARGET_EXISTS");
  await run(process.execPath, [join(root, "scripts/setup.mjs")], {}, dir);
  await run(process.execPath, [join(root, "scripts/setup.mjs")], {}, dir, 1);
  const setup = await readFile(join(dir, ".env"), "utf8");
  assert.match(setup, /CONNECTION_KEY=/);
  for (const [setting, value] of [
    [
      "PUBLIC_APP_URL",
      "https://operator:never-print-this@example.invalid/?private=yes",
    ],
    ["PORT", " "],
    ["CONNECTION_KEY", randomBytes(32).toString("base64") + "!"],
  ]) {
    const invalid = await run(
      process.execPath,
      ["--env-file=.env", join(root, "apps/server/dist/index.js")],
      {
        ADMIN_TOKEN: admin,
        TOKEN_SECRET: randomBytes(32).toString("hex"),
        CONNECTION_KEY: randomBytes(32).toString("base64"),
        [setting]: value,
      },
      dir,
      1,
    );
    assert.ok(invalid.err.includes(setting));
    assert.ok(!invalid.err.includes(value) || setting === "PORT");
    assert.ok(!invalid.err.includes("never-print-this"));
    await assert.rejects(stat(join(dir, ".data")));
  }
  const connected = await cli(["connect", "Distribution verification"]);
  assert.ok(connected.catalog.tables.some((t) => t.name === "sales"));
  const connector = await cli([
    "connections",
    "connector",
    connected.connection.id,
  ]);
  assert.equal(connector.id, "postgres");
  assert.equal(connector.capabilities.maxRows, 1000);
  assert.ok(connector.capabilities.timeGrains.includes("month"));
  assert.ok(connector.capabilities.filterOperators.includes("not_in"));
  assert.ok(!JSON.stringify(connector).includes(process.env.TEST_DATABASE_URL));
  const updatePath = join(dir, "connection-update.json");
  await writeFile(
    updatePath,
    JSON.stringify({
      name: "Updated connection",
      connectionString: process.env.TEST_DATABASE_URL,
    }),
    { mode: 0o600 },
  );
  assert.deepEqual(
    await cli(["connections", "update", connected.connection.id, updatePath]),
    { id: connected.connection.id, name: "Updated connection" },
  );
  const input = async (name, data) => {
    const file = join(dir, name + ".json");
    await writeFile(file, JSON.stringify(data));
    return file;
  };
  if (process.env.TEST_CLICKHOUSE_URL) {
    const ch = await cli(["connect", "ClickHouse installed CLI"], {
      FLASHBOARD_CONNECTION_STRING: process.env.TEST_CLICKHOUSE_URL,
    });
    assert.equal(
      (await cli(["connections", "connector", ch.connection.id])).id,
      "clickhouse",
    );
    const dataset = await cli([
      "datasets",
      "create",
      await input("clickhouse-dataset", {
        name: "Events",
        connectionId: ch.connection.id,
        schema: "flashboard_fixture",
        table: "events",
        columns: ["country", "amount", "tenant"],
      }),
    ]);
    const saved = await cli([
      "dashboard",
      "create",
      await input("clickhouse-dashboard", {
        title: "ClickHouse",
        filters: [{ field: "country", label: "Country", type: "text" }],
        charts: [
          {
            id: "total",
            title: "Total",
            type: "metric",
            y: "total",
            query: {
              datasetId: dataset.id,
              metrics: [{ field: "amount", op: "sum", as: "total" }],
            },
          },
        ],
      }),
    ]);
    const session = await cli([
      "embed",
      saved.id,
      await input("clickhouse-policy", {
        allowedOrigins: ["http://localhost:4173"],
        rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
      }),
    ]);
    const scoped = {
      FLASHBOARD_TOKEN: session.token,
      FLASHBOARD_ORIGIN: "http://localhost:4173",
    };
    assert.equal(
      Number(
        (await cli(["chart", "query", saved.id, "total"], scoped)).rows[0]
          .total,
      ),
      3050,
    );
    assert.equal(
      Number(
        (
          await cli(
            [
              "chart",
              "query",
              saved.id,
              "total",
              await input("clickhouse-filter", [
                { field: "country", op: "eq", value: "US" },
              ]),
            ],
            scoped,
          )
        ).rows[0].total,
      ),
      1250,
    );
    await cli(["dashboard", "delete", saved.id]);
    await cli(["datasets", "delete", dataset.id]);
    await cli(["connections", "delete", ch.connection.id]);
  }
  if (process.env.TEST_TRINO_URL) {
    const ch = await cli(["connect", "Trino installed CLI"], {
      FLASHBOARD_CONNECTION_STRING: process.env.TEST_TRINO_URL,
    });
    assert.equal(
      (await cli(["connections", "connector", ch.connection.id])).id,
      "trino",
    );
    const dataset = await cli([
      "datasets",
      "create",
      await input("trino-dataset", {
        name: "Events",
        connectionId: ch.connection.id,
        schema: "default",
        table: "events",
        columns: ["country", "amount", "tenant"],
      }),
    ]);
    const saved = await cli([
      "dashboard",
      "create",
      await input("trino-dashboard", {
        title: "Trino",
        filters: [{ field: "country", label: "Country", type: "text" }],
        charts: [
          {
            id: "total",
            title: "Total",
            type: "metric",
            y: "total",
            query: {
              datasetId: dataset.id,
              metrics: [{ field: "amount", op: "sum", as: "total" }],
            },
          },
        ],
      }),
    ]);
    const session = await cli([
      "embed",
      saved.id,
      await input("trino-policy", {
        allowedOrigins: ["http://localhost:4173"],
        rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
      }),
    ]);
    const scoped = {
      FLASHBOARD_TOKEN: session.token,
      FLASHBOARD_ORIGIN: "http://localhost:4173",
    };
    assert.equal(
      Number(
        (await cli(["chart", "query", saved.id, "total"], scoped)).rows[0]
          .total,
      ),
      3050,
    );
    assert.equal(
      Number(
        (
          await cli(
            [
              "chart",
              "query",
              saved.id,
              "total",
              await input("trino-filter", [
                { field: "country", op: "eq", value: "US" },
              ]),
            ],
            scoped,
          )
        ).rows[0].total,
      ),
      1250,
    );
    await cli(["dashboard", "delete", saved.id]);
    await cli(["datasets", "delete", dataset.id]);
    await cli(["connections", "delete", ch.connection.id]);
  }
  const ds = await cli([
    "datasets",
    "create",
    await input("dataset", {
      name: "Sales",
      connectionId: connected.connection.id,
      schema: "public",
      table: "sales",
      columns: ["country", "revenue", "tenant_id"],
    }),
  ]);
  assert.equal((await cli(["datasets", "check", ds.id])).status, "ok");
  const invalidQueryFile = await input("invalid-type-query", {
    datasetId: ds.id,
    metrics: [{ field: "country", op: "sum", as: "total" }],
  });
  const failure = await run(
    process.execPath,
    [
      join(dir, "node_modules/@flashboard/cli/dist/index.js"),
      "query",
      invalidQueryFile,
    ],
    env,
    dir,
    1,
  );
  const diagnostic = JSON.parse(failure.err).error;
  assert.equal(diagnostic.code, "DATABASE_ERROR");
  assert.deepEqual(diagnostic.details, {
    reason: "invalid_query",
    retryable: false,
  });
  assert.ok(
    !failure.err.includes("sum(character") &&
      !failure.err.includes(process.env.TEST_DATABASE_URL),
  );

  const { id: datasetId, ...datasetDefinition } = ds;
  assert.equal(
    (
      await cli([
        "datasets",
        "update",
        datasetId,
        await input("dataset-update", {
          ...datasetDefinition,
          name: "Updated sales",
        }),
      ])
    ).id,
    datasetId,
  );
  assert.equal((await cli(["schema", "query"])).schema.type, "object");
  const query = {
    datasetId: ds.id,
    metrics: [{ field: "revenue", op: "sum", as: "revenue" }],
    aggregateFilters: [{ field: "revenue", op: "gt", value: 0 }],
  };
  assert.deepEqual(
    (await cli(["query", "validate", await input("query-check", query)]))
      .outputFields,
    ["revenue"],
  );
  assert.equal(
    (
      await cli([
        "dashboard",
        "check",
        await input("dashboard-check", {
          title: "Preflight",
          charts: [{ id: "total", title: "Revenue", type: "metric", query }],
        }),
      ])
    ).databaseExecuted,
    false,
  );
  const dashboard = await cli([
    "dashboard",
    "create",
    await input("dashboard", {
      title: "Installed CLI",
      filters: [{ field: "country", label: "Country", type: "text" }],
      charts: [{ id: "total", title: "Revenue", type: "metric", query }],
    }),
  ]);
  const { id: dashboardId, createdAt, updatedAt, ...definition } = dashboard;
  const revisionFile = await input("conditional-dashboard", {
    ...definition,
    title: "Conditional update",
  });
  await cli([
    "dashboard",
    "update",
    dashboardId,
    revisionFile,
    "--if-revision",
    updatedAt,
  ]);
  const conflict = await run(
    process.execPath,
    [
      join(dir, "node_modules/@flashboard/cli/dist/index.js"),
      "dashboard",
      "update",
      dashboardId,
      revisionFile,
      "--if-revision",
      updatedAt,
    ],
    env,
    dir,
    1,
  );
  assert.equal(JSON.parse(conflict.err).error.code, "REVISION_CONFLICT");
  const session = await cli([
    "embed",
    dashboard.id,
    await input("policy", {
      allowedOrigins: ["http://localhost:4173"],
      rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
    }),
  ]);
  const scoped = {
    FLASHBOARD_TOKEN: session.token,
    FLASHBOARD_ORIGIN: "http://localhost:4173",
  };
  assert.equal(
    Number(
      (await cli(["chart", "query", dashboard.id, "total"], scoped)).rows[0]
        .revenue,
    ),
    5400,
  );
  assert.equal(
    Number(
      (
        await cli(
          [
            "chart",
            "query",
            dashboard.id,
            "total",
            await input("filters", [
              { field: "country", op: "eq", value: "US" },
            ]),
          ],
          scoped,
        )
      ).rows[0].revenue,
    ),
    3000,
  );
  const exclusions = await input("exclusions", [
    { field: "country", op: "not_in", value: ["US", null] },
  ]);
  assert.equal(
    Number(
      (await cli(["chart", "query", dashboard.id, "total", exclusions], scoped))
        .rows[0].revenue,
    ),
    2400,
  );
  const exportPath = join(dir, "scoped.csv");
  const exported = await cli(
    ["chart", "export", dashboard.id, "total", exportPath],
    scoped,
  );
  assert.equal(exported.truncated, false);
  assert.equal(exported.rowCount, 1);
  assert.equal(
    await readFile(exportPath, "utf8"),
    '"revenue"\r\n"5400.00"\r\n',
  );
  assert.equal((await stat(exportPath)).mode & 0o777, 0o600);
  const duplicate = await run(
    process.execPath,
    [
      join(dir, "node_modules/@flashboard/cli/dist/index.js"),
      "chart",
      "export",
      dashboard.id,
      "total",
      exportPath,
    ],
    { ...env, ...scoped },
    dir,
    1,
  );
  assert.equal(JSON.parse(duplicate.err).error.code, "OUTPUT_EXISTS");
  assert.equal(
    await readFile(exportPath, "utf8"),
    '"revenue"\r\n"5400.00"\r\n',
  );
  const probe = netServer();
  await new Promise((r) => probe.listen(0, "127.0.0.1", r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  const origin = `http://127.0.0.1:${port}`;
  await writeFile(
    join(dir, "host", ".env"),
    `FLASHBOARD_URL=${base}\nFLASHBOARD_IFRAME_ORIGIN=http://localhost:4173\nFLASHBOARD_ADMIN_TOKEN=${admin}\nFLASHBOARD_DASHBOARD_ID=${dashboard.id}\nFLASHBOARD_ROW_FILTERS=[{"field":"tenant_id","op":"eq","value":"alpha"}]\nHOST_ORIGIN=${origin}\nPORT=${port}\n`,
    { mode: 0o600 },
  );
  host = spawn(process.execPath, ["--env-file=.env", "server.mjs"], {
    cwd: join(dir, "host"),
    env: { PATH: process.env.PATH },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((r, j) => {
    const timeout = setTimeout(
      () => j(new Error("Host startup timeout")),
      5000,
    );
    host.once("exit", () => {
      clearTimeout(timeout);
      j(new Error("Host exited"));
    });
    host.stdout.once("data", () => {
      clearTimeout(timeout);
      r();
    });
  });
  const html = await (await fetch(origin)).text();
  const controller = await fetch(origin + "/session.mjs");
  assert.equal(controller.status, 200);
  assert.match(await controller.text(), /createSessionController/);
  assert.ok(!html.includes(admin));
  const response = await fetch(origin + "/api/session", {
    method: "POST",
    headers: { Origin: origin },
  });
  assert.equal(response.status, 200);
  const signed = await response.json();
  assert.ok(signed.url.includes("/embed/" + dashboard.id));
  assert.ok(!JSON.stringify(signed).includes(admin));
  const token = new URLSearchParams(new URL(signed.url).hash.slice(1)).get(
    "token",
  );
  assert.ok(token);
  const q = await fetch(
    `${base}/api/dashboards/${dashboard.id}/charts/total/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: "http://localhost:4173",
        "Content-Type": "application/json",
      },
      body: "{}",
    },
  );
  assert.equal(Number((await q.json()).rows[0].revenue), 5400);
  assert.equal(
    (
      await fetch(origin + "/api/session", {
        method: "POST",
        headers: { Origin: "https://foreign.invalid" },
      })
    ).status,
    403,
  );
  const revoked = await cli(["dashboard", "revoke-embeds", dashboard.id]);
  assert.equal(revoked.revoked, true);
  const rejectedSession = await run(
    process.execPath,
    [
      join(dir, "node_modules/@flashboard/cli/dist/index.js"),
      "chart",
      "query",
      dashboard.id,
      "total",
    ],
    { ...env, ...scoped },
    dir,
    1,
  );
  assert.equal(JSON.parse(rejectedSession.err).error.code, "FORBIDDEN");
  const reissued = await cli([
    "embed",
    dashboard.id,
    await input("reissued-policy", {
      allowedOrigins: ["http://localhost:4173"],
      rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
    }),
  ]);
  assert.equal(
    Number(
      (
        await cli(["chart", "query", dashboard.id, "total"], {
          ...scoped,
          FLASHBOARD_TOKEN: reissued.token,
        })
      ).rows[0].revenue,
    ),
    5400,
  );
  await cli(["dashboard", "delete", dashboard.id]);
  await cli(["datasets", "delete", ds.id]);
  await cli(["connections", "delete", connected.connection.id]);
  assert.deepEqual(await cli(["dashboard", "list"]), []);
  assert.deepEqual(await cli(["datasets", "list"]), []);
  assert.deepEqual(await cli(["connections", "list"]), []);
  console.log(
    JSON.stringify({
      passed: true,
      checks: [
        ...(process.env.TEST_TRINO_URL
          ? [
              "installed CLI Trino connect/dataset/dashboard/embed/filtered query",
            ]
          : []),
        ...(process.env.TEST_CLICKHOUSE_URL
          ? [
              "installed CLI ClickHouse connect/dataset/dashboard/embed/filtered query",
            ]
          : []),
        "built frontend and API served together",
        "tarballs installed in clean directory",
        "CLI has no workspace source dependency",
        "installed CLI returns safe actionable database diagnostics",
        "init refuses overwrite",
        "setup generates independent secrets and refuses overwrite",
        "compiled server rejects invalid deployment settings before creating state",
        "actual PostgreSQL connect/catalog/dataset/dashboard",
        "scoped CLI chart queries 5400/3000 and exclusion result 2400",
        "generated host starts with only its own .env",
        "host session query succeeds",
        "installed CLI revokes old embeds and reissues a working scoped session",
        "foreign origin denied",
        "no admin secret in HTML or session",
        "installed CLI exports scoped CSV without overwrite",
        "installed CLI removes dashboard/dataset/connection in dependency order",
      ],
      fixtureConfigFilesRead: false,
    }),
  );
} finally {
  if (host) {
    host.kill();
    await new Promise((r) =>
      host.exitCode !== null ? r() : host.once("exit", r),
    );
  }
  await new Promise((r) => server.close(r));
  await rm(dir, { recursive: true, force: true });
}
