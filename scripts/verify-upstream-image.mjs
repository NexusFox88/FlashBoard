import { connectorFixture } from "../apps/connectors/test-fixtures.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
const fixture = connectorFixture();
const credential = fixture.credential;
if (!credential) throw new Error("Selected dedicated fixture URL required");
const image = process.env.UPSTREAM_TEST_IMAGE ?? "flashboard-upstream:test";
const name = "flashboard-upstream-" + randomBytes(6).toString("hex");
let admin = randomBytes(32).toString("hex");
let tokenSecret = randomBytes(32).toString("hex");
const connectionKey = randomBytes(32).toString("base64");
const volume = name + "-metadata";
const base = "http://127.0.0.1:4179";
async function docker(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        ADMIN_TOKEN: admin,
        TOKEN_SECRET: tokenSecret,
        CONNECTION_KEY: connectionKey,
      },
    });
    let stdout = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.resume();
    child.on("error", () => reject(new Error("Docker invocation failed")));
    child.on("close", (code) =>
      code === 0
        ? resolve(stdout.trim())
        : reject(
            new Error("Docker command failed; diagnostic output withheld"),
          ),
    );
  });
}
async function start(dataDir) {
  // Linux CI host networking lets the container reach the isolated PG service.
  await docker([
    "run",
    "-d",
    "--name",
    name,
    "--mount",
    `type=volume,src=${volume},dst=/data`,
    "-e",
    `DATA_DIR=${dataDir}`,
    "--network",
    "host",
    "-e",
    "ADMIN_TOKEN",
    "-e",
    "TOKEN_SECRET",
    "-e",
    "CONNECTION_KEY",
    "-e",
    "PORT=4179",
    "-e",
    "PUBLIC_APP_URL=http://127.0.0.1:4179",
    "-e",
    `UPSTREAM_SCHEMAS=${JSON.stringify([fixture.schema])}`,
    image,
  ]);
  let healthy = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if (
        (
          await fetch(base + "/api/health", {
            signal: AbortSignal.timeout(1000),
          })
        ).ok
      ) {
        healthy = true;
        break;
      }
    } catch {}
    if (
      (await docker(["inspect", "--format", "{{.State.Running}}", name])) !==
      "true"
    )
      throw new Error("Upstream image exited before readiness");
    await delay(500);
  }
  assert.ok(healthy, "Image did not become ready");
}
async function maintenance(args) {
  return docker([
    "run",
    "--rm",
    "--mount",
    `type=volume,src=${volume},dst=/data`,
    "-e",
    "CONNECTION_KEY",
    image,
    "node",
    ...args,
  ]);
}
try {
  await start("/data");
  const api = async (path, input, token = admin) => {
    const response = await fetch(base + path, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: base,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(45000),
    });
    assert.ok(
      [200, 201].includes(response.status),
      "Container API operation failed",
    );
    return response.json();
  };
  const connection = await api("/api/connections", {
    name: "Image fixture",
    connectionString: credential,
  });
  await api(`/api/connections/${connection.id}/test`, {});
  if (fixture.backend === "postgresql") {
    const input = {
      connectionId: connection.id,
      sql: {
        text: `WITH scoped AS (SELECT ${fixture.amount} AS amount FROM ${fixture.schema}.${fixture.table} WHERE ${fixture.tenant}=:tenant) SELECT SUM(amount) AS total FROM scoped WHERE amount>=:minimum`,
        parameters: [
          { name: "tenant", type: "string", source: "identity" },
          { name: "minimum", type: "number", source: "user" },
        ],
      },
    };
    assert.equal(
      (await api("/api/sql/validate", input)).databaseExecuted,
      false,
    );
    const preview = await api("/api/sql/preview", {
      ...input,
      identity: { tenant: "alpha" },
      values: { minimum: 0 },
    });
    assert.equal(preview.rows[0].total, fixture.total);
    assert.equal(preview.fields[0].databaseType, "numeric");
  }
  const dataset = await api("/api/datasets", {
    name: "Sales",
    connectionId: connection.id,
    schema: fixture.schema,
    table: fixture.table,
    columns: [fixture.tenant, fixture.amount],
  });
  const result = await api("/api/query", {
    datasetId: dataset.id,
    metrics: [{ op: "sum", field: fixture.amount, as: "total" }],
    filters: [{ field: fixture.tenant, op: "eq", value: "alpha" }],
  });
  assert.equal(result.rows[0].total, fixture.total);
  assert.equal(await docker(["exec", name, "id", "-u"]), "1000");
  const dashboard = await api("/api/dashboards", {
    title: "Recovery fixture",
    charts: [
      {
        id: "total",
        title: "Revenue",
        type: "metric",
        query: {
          datasetId: dataset.id,
          metrics: [{ op: "sum", field: fixture.amount, as: "total" }],
        },
      },
    ],
  });
  const session = await api(`/api/dashboards/${dashboard.id}/embed`, {
    allowedOrigins: [base],
    rowFilters: [{ field: fixture.tenant, op: "eq", value: "alpha" }],
    expiresIn: 900,
  });
  const scopedPath = `/api/dashboards/${dashboard.id}/charts/total/query`;
  assert.equal(
    (await api(scopedPath, {}, session.token)).rows[0].total,
    fixture.total,
  );
  await docker(["stop", "--time", "30", name]);
  await maintenance([
    "scripts/backup.mjs",
    "create",
    "/data",
    "/data/snapshot.json",
  ]);
  const restored = JSON.parse(
    await maintenance([
      "scripts/backup.mjs",
      "restore",
      "/data/snapshot.json",
      "/data/restored",
    ]),
  );
  assert.equal(restored.credentialsVerified, true);
  assert.equal(restored.discardedEmbedSessions, 1);
  assert.equal(restored.disabledServiceCredentials, 0);
  const inspected = JSON.parse(
    await maintenance([
      "scripts/metadata.mjs",
      "inspect",
      "/data/restored",
      "--verify-key",
    ]),
  );
  assert.equal(inspected.inspected, true);
  assert.equal(inspected.credentialsVerified, true);
  assert.deepEqual(inspected.counts, {
    connections: 1,
    datasets: 1,
    dashboards: 1,
  });
  await docker(["rm", name]);
  tokenSecret = randomBytes(32).toString("hex");
  admin = randomBytes(32).toString("hex");
  await start("/data/restored");
  await api(`/api/connections/${connection.id}/test`, {});
  const denied = await fetch(base + scopedPath, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.token}`,
      Origin: base,
      "Content-Type": "application/json",
    },
    body: "{}",
    signal: AbortSignal.timeout(10000),
  });
  assert.ok([401, 403].includes(denied.status));
  await denied.arrayBuffer();
  const renewed = await api(`/api/dashboards/${dashboard.id}/embed`, {
    allowedOrigins: [base],
    rowFilters: [{ field: fixture.tenant, op: "eq", value: "alpha" }],
    expiresIn: 900,
  });
  assert.equal(
    (await api(scopedPath, {}, renewed.token)).rows[0].total,
    fixture.total,
  );

  console.log(
    JSON.stringify({
      backend: fixture.backend,
      passed: [
        "non-root upstream image readiness",
        "real database connection and catalog",
        "structured query fixture result",
        ...(fixture.backend === "postgresql"
          ? ["compiled SQL preview with bound user and identity parameters"]
          : []),
        "offline volume snapshot and restore with credential verification",
        "restored saved dashboard rejects the old session and accepts a newly authorized viewer",
      ],
      published: false,
    }),
  );
} finally {
  try {
    await docker(["rm", "-f", name]);
  } finally {
    await docker(["volume", "rm", "-f", volume]);
  }
}
