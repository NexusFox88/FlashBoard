import { test, expect } from "@playwright/test";
import { once } from "node:events";
import { randomUUID, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import Database from "better-sqlite3";
import { createClient } from "@flash_board/client";
import { createServer } from "../../apps/server/dist/index.js";
import { SQLiteExecutor } from "../../apps/server/dist/data/sqlite.js";
import { databaseSignal } from "../../apps/server/dist/data/execution-context.js";

test("G11: host and server agree on all six terminal outcomes", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "chromium-desktop" ||
      process.env.DATA_EXECUTOR === "upstream",
    "Local SQLite execution controls",
  );
  test.slow();
  const dir = await mkdtemp(join(tmpdir(), "fb-terminals-"));
  const file = join(dir, "sales.db");
  const db = new Database(file);
  db.exec(
    "CREATE TABLE sales(amount INT,tenant TEXT);INSERT INTO sales VALUES(7,'filtered-private-value'),(99,'other')",
  );
  db.close();
  let pause,
    fail = false;
  class ControlledSQLite extends SQLiteExecutor {
    async execute(...args) {
      if (fail) throw new Error("private-driver-detail");
      if (pause) {
        const signal = databaseSignal();
        const gate = pause;
        await new Promise((resolve) => {
          const done = () => {
            signal.removeEventListener("abort", done);
            resolve();
          };
          gate.resume = done;
          signal.addEventListener("abort", done, { once: true });
          if (signal.aborted) done();
        });
        signal.throwIfAborted();
      }
      return super.execute(...args);
    }
  }
  const secret = () => randomBytes(32).toString("hex");
  const adminToken = secret();
  const server = await createServer(
    {
      dataDir: join(dir, "state"),
      adminToken,
      tokenSecret: secret(),
      connectionKey: randomBytes(32).toString("base64"),
      port: 0,
      staticDir: resolve("apps/playground/dist"),
      queryConcurrency: 2,
      queryIdentityConcurrency: 1,
      queryQueueTimeoutMs: 150,
      queryRequestsPerMinute: 2,
    },
    { executor: new ControlledSQLite() },
  );
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseUrl = "http://127.0.0.1:" + server.address().port;
    const admin = createClient({ baseUrl, token: adminToken });
    const conn = await admin.createConnection({
      name: "SQLite",
      connectionString: "sqlite://" + file,
    });
    const dataset = await admin.createDataset({
      name: "Sales",
      connectionId: conn.id,
      schema: "main",
      table: "sales",
      columns: ["amount", "tenant"],
    });
    const board = await admin.createDashboard({
      title: "Runtime",
      charts: [
        {
          id: "total",
          title: "Total",
          type: "metric",
          query: {
            datasetId: dataset.id,
            metrics: [{ op: "sum", field: "amount", as: "total" }],
          },
        },
      ],
    });
    const initial = await admin.listRuns();
    expect(
      initial.runs.every(
        (r) => r.actor === "administrator" && r.status === "completed",
      ),
    ).toBe(true);
    await page.goto(baseUrl + "/api/health");
    await page.evaluate(() => {
      window.notices = [];
      window.addEventListener("message", (event) => {
        if (
          event.origin === location.origin &&
          event.data?.protocol === "flashboard.embed" &&
          event.data.kind === "chart"
        )
          window.notices.push(event.data);
      });
    });
    const channels = new Map();
    const start = async (label, key) => {
      const session = await admin.createEmbed(board.id, {
        allowedOrigins: [baseUrl],
        quotaKey: key,
        expiresIn: 300,
        rowFilters: [
          { field: "tenant", op: "eq", value: "filtered-private-value" },
        ],
      });
      const channel = randomUUID();
      channels.set(label, channel);
      await page.evaluate(
        ({ url, channel }) => {
          const iframe = document.createElement("iframe");
          iframe.src =
            url +
            "&channel=" +
            channel +
            "&parentOrigin=" +
            encodeURIComponent(location.origin);
          document.body.appendChild(iframe);
        },
        {
          url:
            baseUrl +
            "/embed/" +
            board.id +
            "#token=" +
            encodeURIComponent(session.token),
          channel,
        },
      );
    };
    const ids = new Set();
    const verify = async (label, status, code) => {
      const channel = channels.get(label);
      const read = () =>
        page.evaluate(
          (channel) =>
            window.notices.filter(
              (n) => n.channel === channel && n.status !== "loading",
            ),
          channel,
        );
      await expect.poll(async () => (await read()).length).toBe(1);
      const [event] = await read();
      expect(event.status).toBe(status === "completed" ? "success" : "error");
      expect(event.serverRequestId).toMatch(/^[a-f0-9-]{36}$/);
      const run = await admin.getRun(event.serverRequestId);
      expect(run.status).toBe(status);
      expect(run.errorCode).toBe(code);
      expect(run.completedAt).toBeTruthy();
      for (const field of ["totalMs", "queueMs", "executionMs"])
        expect(run[field]).toBeGreaterThanOrEqual(0);
      ids.add(run.requestId);
      return run;
    };
    await start("ok", "first");
    await verify("ok", "completed");
    pause = {};
    await start("slow", "busy");
    await expect.poll(() => !!pause.resume).toBe(true);
    await start("timeout", "busy");
    const timeout = await verify("timeout", "rejected", "QUERY_QUEUE_TIMEOUT");
    expect(timeout.queueMs).toBeGreaterThan(0);
    expect(timeout.executionMs).toBe(0);
    await start("quota", "busy");
    await verify("quota", "rejected", "IDENTITY_QUOTA_EXCEEDED");
    pause.resume();
    pause = undefined;
    expect((await verify("slow", "completed")).executionMs).toBeGreaterThan(
      100,
    );
    fail = true;
    await start("failure", "first");
    await verify("failure", "failed", "DATABASE_ERROR");
    fail = false;
    pause = {};
    await start("manual", "third");
    await expect.poll(() => !!pause.resume).toBe(true);
    const running = (await admin.listRuns()).runs.find(
      (r) => r.status === "running",
    );
    await admin.cancelRun(running.requestId);
    const cancelled = await verify("manual", "cancelled", "QUERY_CANCELLED");
    expect(cancelled.cancellationReason).toBe("manual");
    await admin.cancelRun(cancelled.requestId);
    const notices = await page.evaluate(() => window.notices);
    expect(notices.filter((n) => n.status !== "loading")).toHaveLength(6);
    for (const n of notices.filter((n) => n.status !== "loading"))
      expect(
        notices.filter(
          (l) =>
            l.requestId === n.requestId &&
            l.channel === n.channel &&
            l.status === "loading",
        ),
      ).toHaveLength(1);
    const final = await admin.listRuns();
    const runs = final.runs.filter((r) => r.actor === "embed");
    expect(final.runs.length - initial.runs.length).toBe(6);
    const summary = {
      ...final.summary,
      completed: final.summary.completed - initial.summary.completed,
    };
    expect(ids.size).toBe(6);
    expect(runs).toHaveLength(6);
    expect(new Set(runs.map((r) => r.requestId))).toEqual(ids);
    expect(summary).toEqual({
      active: 0,
      queued: 0,
      completed: 2,
      failed: 1,
      rejected: 2,
      cancelled: 1,
      queueFull: 0,
      queueTimeout: 1,
      rateLimited: 1,
      manual: 1,
      disconnect: 0,
    });
    expect(JSON.stringify({ notices, runs, summary })).not.toMatch(
      /filtered-private-value|private-driver-detail|select |bearer |token|sqlite:|tenant/i,
    );
    console.log("G11 terminal evidence", JSON.stringify({ runs, summary }));
  } finally {
    pause?.resume?.();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await rm(dir, { recursive: true, force: true });
  }
});
