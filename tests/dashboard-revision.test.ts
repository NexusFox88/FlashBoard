import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createServer } from "../apps/server/src/index.js";
import { readMetadataBytes } from "../apps/server/src/metadata-snapshot.js";
import { parseMetadata } from "../apps/server/src/metadata.js";
import { createClient, ApiError } from "@flash_board/client";

for (const metadataBackend of ["json", "sqlite"] as const)
  test(`${metadataBackend}: conditional dashboard updates allow one concurrent writer and preserve the winner on conflict`, async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "flashboard-revisions-"));
    const admin = randomBytes(32).toString("hex");
    const server = await createServer(
      {
        dataDir,
        metadataBackend,
        port: 0,
        adminToken: admin,
        tokenSecret: randomBytes(32).toString("hex"),
        connectionKey: randomBytes(32).toString("base64"),
        publicAppUrl: "http://localhost:4173",
      },
      {
        executor: {
          validateConnection() {},
          validateQuery() {},
          async test() {},
          async catalog() {
            return {
              tables: [
                {
                  schema: "main",
                  name: "events",
                  columns: [{ name: "amount", type: "number" }],
                },
              ],
            };
          },
          async execute() {
            return {
              columns: ["amount"],
              rows: [],
              rowCount: 0,
              truncated: false,
            };
          },
        },
      },
    );
    try {
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const client = createClient({ baseUrl, token: admin });
      const connection = await client.createConnection({
        name: "Source",
        connectionString: "fixture://private",
      });
      const dataset = await client.createDataset({
        name: "Events",
        connectionId: connection.id,
        schema: "main",
        table: "events",
        columns: ["amount"],
      });
      const definition = {
        title: "Original",
        charts: [
          {
            id: "table",
            title: "Events",
            type: "table" as const,
            query: { datasetId: dataset.id },
          },
        ],
      };
      const original = await client.createDashboard(definition);
      const read = await fetch(baseUrl + "/api/dashboards/" + original.id, {
        headers: {
          Authorization: `Bearer ${admin}`,
          Origin: "http://localhost:4173",
        },
      });
      assert.equal(
        read.headers.get("etag"),
        JSON.stringify(original.updatedAt),
      );
      assert.equal(
        read.headers.get("access-control-expose-headers"),
        "ETag, X-Request-Id, Retry-After",
      );
      await read.arrayBuffer();
      const preflight = await fetch(
        baseUrl + "/api/dashboards/" + original.id,
        {
          method: "OPTIONS",
          headers: {
            Origin: "http://localhost:4173",
            "Access-Control-Request-Headers": "If-Match",
          },
        },
      );
      assert.ok(
        preflight.headers
          .get("access-control-allow-headers")
          ?.includes("If-Match"),
      );
      const outcomes = await Promise.allSettled(
        ["Agent A", "Agent B"].map((title) =>
          client.updateDashboard(
            original.id,
            { ...definition, title },
            { expectedRevision: original.updatedAt },
          ),
        ),
      );
      assert.equal(outcomes.filter((r) => r.status === "fulfilled").length, 1);
      const rejection = outcomes.find(
        (r) => r.status === "rejected",
      ) as PromiseRejectedResult;
      assert.ok(rejection.reason instanceof ApiError);
      assert.equal(rejection.reason.status, 412);
      assert.equal(rejection.reason.code, "REVISION_CONFLICT");
      const winner = await client.getDashboard(original.id);
      assert.equal(
        (rejection.reason.details as { currentRevision: string })
          .currentRevision,
        winner.updatedAt,
      );
      const session = await client.createEmbed(winner.id, {
        allowedOrigins: ["http://localhost:4173"],
      });
      const viewer = createClient({
        baseUrl,
        token: session.token,
        fetch: (url, init) => {
          const headers = new Headers(init?.headers);
          headers.set("Origin", "http://localhost:4173");
          return fetch(url, { ...init, headers });
        },
      });
      const before = (await readMetadataBytes(dataDir)).toString("utf8");
      await assert.rejects(
        client.updateDashboard(winner.id, definition, {
          expectedRevision: original.updatedAt,
        }),
        (e: unknown) => e instanceof ApiError && e.code === "REVISION_CONFLICT",
      );
      assert.equal((await readMetadataBytes(dataDir)).toString("utf8"), before);
      assert.equal((await viewer.getDashboard(winner.id)).title, winner.title);
      for (const header of [
        "*",
        winner.updatedAt,
        `W/"${winner.updatedAt}"`,
        `"${winner.updatedAt}","${winner.updatedAt}"`,
      ]) {
        const response = await fetch(baseUrl + "/api/dashboards/" + winner.id, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${admin}`,
            "Content-Type": "application/json",
            "If-Match": header,
          },
          body: JSON.stringify(definition),
        });
        assert.equal(response.status, 400);
        assert.equal(
          (await response.json()).error.code,
          "INVALID_PRECONDITION",
        );
      }
      await assert.rejects(
        client.updateDashboard(
          winner.id,
          {
            ...definition,
            charts: definition.charts.map((chart) => ({
              ...chart,
              layout: { span: 13 },
            })),
          },
          {
            expectedVersion: (
              await client.getAssetRevision("dashboard", winner.id)
            ).version,
          },
        ),
        (e: unknown) => e instanceof ApiError && e.code === "VALIDATION_ERROR",
      );
      assert.equal((await readMetadataBytes(dataDir)).toString("utf8"), before);
      assert.equal(
        (await viewer.getDashboard(winner.id)).updatedAt,
        winner.updatedAt,
      );
      const merged = await client.updateDashboard(
        winner.id,
        {
          ...definition,
          title: winner.title,
          charts: definition.charts.map((chart) => ({
            ...chart,
            layout: { span: 12, newRow: true },
          })),
        },
        { expectedRevision: winner.updatedAt },
      );
      assert.ok(merged.updatedAt > winner.updatedAt);
      const persisted = parseMetadata(
        JSON.parse((await readMetadataBytes(dataDir)).toString("utf8")),
      );
      assert.deepEqual(persisted.dashboards[0].charts[0].layout, {
        span: 12,
        newRow: true,
      });
      assert.deepEqual(merged.charts[0].query, winner.charts[0].query);
      await assert.rejects(
        viewer.getDashboard(winner.id),
        (e: unknown) => e instanceof ApiError && e.code === "FORBIDDEN",
      );
      await client.updateConnection(connection.id, {
        connectionString: "fixture://replacement",
      });
      await assert.rejects(
        client.updateDashboard(winner.id, definition, {
          expectedRevision: merged.updatedAt,
        }),
        (e: unknown) => e instanceof ApiError && e.code === "REVISION_CONFLICT",
      );
      // Migrated integrations supply the version they inspected; no unconditional fallback.
      assert.equal(
        (
          await client.updateDashboard(winner.id, definition, {
            expectedVersion: (
              await client.getAssetRevision("dashboard", winner.id)
            ).version,
          })
        ).title,
        "Original",
      );
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
      await rm(dataDir, { recursive: true, force: true });
    }
  });
