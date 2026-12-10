import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "../apps/server/src/index.ts";
import { createClient, ApiError } from "@flash_board/client";
import { createAuthenticatedSessionHandler } from "../packages/cli/templates/authenticated-session.mjs";

test(
  "authenticated host grants isolate real database rows and recheck login/permissions",
  {
    skip: !process.env.TEST_DATABASE_URL,
  },
  async () => {
    const dataDir = await mkdtemp(
      join(tmpdir(), "flashboard-auth-integration-"),
    );
    const adminToken = randomBytes(32).toString("hex");
    const rendererOrigin = "https://renderer.example";
    let server;
    try {
      server = await createServer({
        port: 0,
        dataDir,
        adminToken,
        publicAppUrl: rendererOrigin,
        tokenSecret: randomBytes(32).toString("hex"),
        connectionKey: randomBytes(32).toString("base64"),
      });
      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      const baseUrl = `http://127.0.0.1:${server.address().port}`;
      const admin = createClient({ baseUrl, token: adminToken });
      const connection = await admin.createConnection({
        name: "Read-only auth fixture",
        connectionString: process.env.TEST_DATABASE_URL,
      });
      const dataset = await admin.createDataset({
        name: "Scoped sales",
        connectionId: connection.id,
        schema: "public",
        table: "sales",
        columns: ["tenant_id", "country", "revenue"],
      });
      const dashboard = await admin.createDashboard({
        title: "Authenticated analytics",
        charts: [
          {
            id: "total",
            title: "Revenue",
            type: "metric",
            y: "revenue",
            query: {
              datasetId: dataset.id,
              metrics: [{ op: "sum", field: "revenue", as: "revenue" }],
            },
          },
        ],
      });
      // Synthetic opaque login sessions: no external identity provider is exercised.
      const logins = new Map([
        ["opaque-alpha", { id: "a" }],
        ["opaque-beta", { id: "b" }],
      ]);
      const permissions = new Map([
        ["a", "alpha"],
        ["b", "beta"],
      ]);
      let issued = 0;
      const handler = createAuthenticatedSessionHandler({
        hostOrigin: "https://app.example",
        authenticate: (request) =>
          logins.get(request.headers.get("Cookie")) ?? null,
        authorize: (user) =>
          permissions.has(user.id)
            ? {
                dashboardId: dashboard.id,
                rowFilters: [
                  {
                    field: "tenant_id",
                    op: "eq",
                    value: permissions.get(user.id),
                  },
                ],
              }
            : null,
        issue: ({ dashboardId, rowFilters }) => {
          issued++;
          return admin.createEmbed(dashboardId, {
            expiresIn: 60,
            allowedOrigins: [rendererOrigin],
            rowFilters,
          });
        },
      });
      const request = (login) =>
        new Request("https://app.example/api/session?tenant=beta", {
          method: "POST",
          headers: { Origin: "https://app.example", Cookie: login },
          body: JSON.stringify({ rowFilters: [], dashboardId: "unauthorized" }),
        });
      for (const [login, total] of [
        ["opaque-alpha", 5400],
        ["opaque-beta", 99700],
      ]) {
        const response = await handler(request(login));
        assert.equal(response.status, 200);
        const session = await response.json();
        const token = new URLSearchParams(
          new URL(session.url).hash.slice(1),
        ).get("token");
        const viewer = createClient({
          baseUrl,
          token,
          fetch: (url, init) => {
            const headers = new Headers(init.headers);
            headers.set("Origin", rendererOrigin);
            return fetch(url, { ...init, headers });
          },
        });
        const result = await viewer.queryChart(dashboard.id, "total");
        assert.equal(Number(result.rows[0].revenue), total);
        await assert.rejects(
          viewer.listConnections(),
          (error) => error instanceof ApiError && error.status === 403,
        );
        assert.ok(!JSON.stringify(session).includes(adminToken));
        assert.ok(
          !JSON.stringify(session).includes(process.env.TEST_DATABASE_URL),
        );
      }
      permissions.delete("a");
      assert.equal((await handler(request("opaque-alpha"))).status, 403);
      logins.delete("opaque-beta");
      assert.equal((await handler(request("opaque-beta"))).status, 401);
      assert.equal(issued, 2);
    } finally {
      if (server?.listening) {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
      }
      await rm(dataDir, { recursive: true, force: true });
    }
  },
);
