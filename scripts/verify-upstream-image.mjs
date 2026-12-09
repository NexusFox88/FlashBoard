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
const admin = randomBytes(32).toString("hex");
async function docker(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        ADMIN_TOKEN: admin,
        TOKEN_SECRET: randomBytes(32).toString("hex"),
        CONNECTION_KEY: randomBytes(32).toString("base64"),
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
try {
  // Linux CI host networking lets the container reach the isolated PG service.
  await docker([
    "run",
    "-d",
    "--name",
    name,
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
  const base = "http://127.0.0.1:4179";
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
  const api = async (path, input) => {
    const response = await fetch(base + path, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${admin}`,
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
  console.log(
    JSON.stringify({
      backend: fixture.backend,
      passed: [
        "non-root upstream image readiness",
        "real database connection and catalog",
        "structured query fixture result",
      ],
      published: false,
    }),
  );
} finally {
  await docker(["rm", "-f", name]);
}
