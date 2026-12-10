import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createClient } from "@flash_board/client";
const python = process.env.CONNECTOR_PYTHON;
const credential = process.env.TEST_DATABASE_URL;
if (!python || !credential)
  throw new Error("Set CONNECTOR_PYTHON and dedicated TEST_DATABASE_URL");

test("standard compiled entry starts upstream execution from portable environment configuration", async () => {
  const directory = await mkdtemp(
    join(tmpdir(), "flashboard-standard-upstream-"),
  );
  const token = randomBytes(32).toString("hex");
  const child = spawn(process.execPath, ["apps/server/dist/index.js"], {
    env: {
      ...process.env,
      DATA_EXECUTOR: "upstream",
      UPSTREAM_PYTHON: python,
      UPSTREAM_SCHEMAS: '["public"]',
      UPSTREAM_TIMEOUT_MS: "30000",
      ADMIN_TOKEN: token,
      TOKEN_SECRET: randomBytes(32).toString("hex"),
      PREVIOUS_TOKEN_SECRETS: "[]",
      CONNECTION_KEY: randomBytes(32).toString("base64"),
      DATA_DIR: directory,
      PORT: "0",
      STATIC_DIR: "",
      PUBLIC_APP_URL: "http://localhost:4173",
      EMBED_PARENT_ORIGINS: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = once(child, "close");
  let logs = "";
  child.stderr.on("data", (chunk) => {
    logs += chunk;
  });
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("Startup timeout"));
      }, 45000);
      let output = "";
      child.stdout.on("data", (chunk) => {
        output += chunk;
        const match = output.match(/API listening on (\d+)/);
        if (match) {
          clearTimeout(timer);
          resolve(Number(match[1]));
        }
      });
      child.once("exit", () => {
        clearTimeout(timer);
        reject(new Error("Startup failed"));
      });
    });
    const client = createClient({ baseUrl: `http://127.0.0.1:${port}`, token });
    const connection = await client.createConnection({
      name: "Standard upstream",
      connectionString: credential,
    });
    const dataset = await client.createDataset({
      name: "Sales",
      connectionId: connection.id,
      schema: "public",
      table: "sales",
      columns: ["tenant_id", "revenue"],
    });
    const result = await client.query({
      datasetId: dataset.id,
      metrics: [{ field: "revenue", op: "sum", as: "total" }],
      filters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
    });
    assert.equal(result.rows[0].total, "5400.00");
    assert.equal(logs.includes(credential), false);
  } finally {
    child.kill("SIGTERM");
    const kill = setTimeout(() => child.kill("SIGKILL"), 10000);
    await closed;
    clearTimeout(kill);
    await rm(directory, { recursive: true, force: true });
  }
});
