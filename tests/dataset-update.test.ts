import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError } from "@flash_board/client";

const uri = process.env.TEST_DATABASE_URL;
for (const metadataBackend of ["json", "sqlite"] as const)
  test(
    `${metadataBackend}: dataset updates preserve references, validate dependencies and revoke scoped capabilities`,
    { skip: !uri },
    async () => {
      const dataDir = await mkdtemp(
        join(tmpdir(), "flashboard-dataset-update-"),
      );
      const config = {
        dataDir,
        metadataBackend,
        port: 0,
        publicAppUrl: "http://localhost:4173",
        adminToken: randomBytes(32).toString("hex"),
        tokenSecret: randomBytes(32).toString("hex"),
        connectionKey: randomBytes(32).toString("base64"),
      };
      let server = await createServer(config);
      const start = async () => {
        await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
        return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      };
      const close = () => new Promise<void>((r) => server.close(() => r()));
      const code = (value: string) => (e: unknown) =>
        e instanceof ApiError && e.code === value;
      try {
        const baseUrl = await start();
        const client = createClient({ baseUrl, token: config.adminToken });
        const conn = await client.createConnection({
          name: "Source",
          connectionString: uri!,
        });
        const input = {
          name: "Sales",
          connectionId: conn.id,
          schema: "public",
          table: "sales",
          columns: ["country", "revenue", "tenant_id"],
        };
        const ds = await client.createDataset(input);
        const saved = await client.createDashboard({
          title: "Sales",
          filters: [{ field: "country", label: "Country", type: "text" }],
          charts: [
            {
              id: "total",
              title: "Revenue",
              type: "metric",
              query: {
                datasetId: ds.id,
                metrics: [{ field: "revenue", op: "sum", as: "total" }],
              },
            },
          ],
        });
        const session = await client.createEmbed(saved.id, {
          allowedOrigins: [config.publicAppUrl],
          rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
        });
        const viewer = createClient({
          baseUrl,
          token: session.token,
          fetch: (url, init) => {
            const headers = new Headers(init?.headers);
            headers.set("Origin", config.publicAppUrl);
            return fetch(url, { ...init, headers });
          },
        });
        await assert.rejects(
          viewer.updateDataset(ds.id, input, { expectedVersion: 1 }),
          code("FORBIDDEN"),
        );
        await client.updateDataset(
          ds.id,
          { ...input, name: "Renamed sales" },
          {
            expectedVersion: (await client.getAssetRevision("dataset", ds.id))
              .version,
          },
        );
        assert.equal(
          Number((await viewer.queryChart(saved.id, "total")).rows[0].total),
          5400,
        );
        for (const columns of [
          ["country", "tenant_id"],
          ["revenue", "tenant_id"],
        ]) {
          await assert.rejects(
            client.updateDataset(
              ds.id,
              { ...input, columns },
              {
                expectedVersion: (
                  await client.getAssetRevision("dataset", ds.id)
                ).version,
              },
            ),
            (e: unknown) =>
              e instanceof ApiError &&
              e.code === "DATASET_IN_USE" &&
              (e.details as { dashboardIds: string[] }).dashboardIds.includes(
                saved.id,
              ),
          );
        }
        await assert.rejects(
          client.updateDataset(
            ds.id,
            { ...input, columns: ["missing"] },
            {
              expectedVersion: (await client.getAssetRevision("dataset", ds.id))
                .version,
            },
          ),
          code("INVALID_DATASET"),
        );
        await assert.rejects(
          client.updateDataset(
            ds.id,
            {
              ...input,
              columns: ["country", "country"],
            },
            {
              expectedVersion: (await client.getAssetRevision("dataset", ds.id))
                .version,
            },
          ),
          code("INVALID_DATASET"),
        );
        assert.equal((await client.listDatasets())[0].name, "Renamed sales");
        assert.equal(
          (await client.getDashboard(saved.id)).updatedAt,
          saved.updatedAt,
        );
        // tenant_id is used only in signed policies, not stored chart definitions.
        // Removing it is allowed, but old sessions must fail before executing a query.
        const updated = await client.updateDataset(
          ds.id,
          {
            ...input,
            columns: ["country", "revenue"],
          },
          {
            expectedVersion: (await client.getAssetRevision("dataset", ds.id))
              .version,
          },
        );
        assert.equal(updated.id, ds.id);
        await assert.rejects(
          viewer.queryChart(saved.id, "total"),
          code("FORBIDDEN"),
        );
        await assert.rejects(
          client.createEmbed(saved.id, {
            allowedOrigins: [config.publicAppUrl],
            rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
          }),
        );
        const other = await client.createConnection({
          name: "Replacement source",
          connectionString: uri!,
        });
        await client.updateDataset(
          ds.id,
          { ...input, connectionId: other.id },
          {
            expectedVersion: (await client.getAssetRevision("dataset", ds.id))
              .version,
          },
        );
        await client.deleteConnection(conn.id);
        await close();
        server = await createServer(config);
        const restarted = createClient({
          baseUrl: await start(),
          token: config.adminToken,
        });
        assert.equal(
          (await restarted.listDatasets())[0].connectionId,
          other.id,
        );
        assert.equal(
          (await restarted.getDashboard(saved.id)).charts[0].query.datasetId,
          ds.id,
        );
        assert.equal(
          (await restarted.queryChart(saved.id, "total")).rowCount,
          1,
        );
      } finally {
        await close();
        await rm(dataDir, { recursive: true, force: true });
      }
    },
  );
