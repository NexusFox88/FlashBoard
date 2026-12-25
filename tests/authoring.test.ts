import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createServer } from "../apps/server/src/index.js";
import { compileQuery } from "../apps/server/src/data/structured-query.js";
import { createClient, ApiError } from "@flash_board/client";

test("authoring schema discovery and preflight use live metadata without database execution or asset writes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-authoring-"));
  const token = randomBytes(32).toString("hex");
  let databaseCalls = 0;
  const server = await createServer(
    {
      dataDir: dir,
      port: 0,
      adminToken: token,
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
      publicAppUrl: "http://localhost:4173",
    },
    {
      adapters: [
        {
          id: "fixture",
          schemes: ["fixture"],
          capabilities: {
            aggregates: ["sum"],
            timeGrains: [],
            filterOperators: ["eq"],
            maxRows: 1000,
          },
          executor: {
            validateConnection() {},
            validateQuery(query, dataset, filters) {
              compileQuery(query, dataset, filters);
            },
            async test() {
              databaseCalls++;
            },
            async catalog() {
              databaseCalls++;
              return {
                tables: [
                  {
                    schema: "main",
                    name: "sales",
                    columns: [
                      { name: "amount", type: "number" },
                      { name: "tenant", type: "text" },
                    ],
                  },
                ],
              };
            },
            async execute() {
              databaseCalls++;
              throw new Error("Preflight must not execute a query");
            },
          },
        },
      ],
    },
  );
  try {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const client = createClient({ baseUrl, token });
    const connection = await client.createConnection({
      name: "Source",
      connectionString: "fixture://private-credential",
    });
    const dataset = await client.createDataset({
      name: "Sales",
      connectionId: connection.id,
      schema: "main",
      table: "sales",
      columns: ["amount", "tenant"],
    });
    const query = {
      datasetId: dataset.id,
      metrics: [{ field: "amount", op: "sum" as const, as: "revenue" }],
    };
    const dashboard = {
      title: "Sales",
      charts: [
        {
          id: "total",
          title: "Revenue",
          type: "metric" as const,
          y: "revenue",
          query,
        },
      ],
    };
    const saved = await client.createDashboard(dashboard);
    const session = await client.createEmbed(saved.id, {
      allowedOrigins: ["http://localhost:4173"],
    });
    const before = await readFile(join(dir, "metadata.json"), "utf8");
    const count = databaseCalls;
    for (const name of (await client.listInputSchemas()).names) {
      const document = await client.getInputSchema(name);
      assert.equal(document.name, name);
      assert.equal(document.requiresServerValidation, true);
      if (name === "dataset") {
        const branches = document.schema.anyOf as Record<string, unknown>[];
        assert.equal(branches.length, 2);
        for (const branch of branches) {
          assert.equal(branch.type, "object");
          assert.equal(branch.additionalProperties, false);
        }
        assert.ok((branches[0].required as string[]).includes("table"));
        assert.ok((branches[1].required as string[]).includes("sql"));
      } else {
        assert.equal(document.schema.type, "object");
        assert.equal(document.schema.additionalProperties, false);
      }
      assert.ok(!JSON.stringify(document).includes("private-credential"));
    }
    assert.deepEqual(await client.validateQuery(query), {
      valid: true,
      datasetId: dataset.id,
      outputFields: ["revenue"],
      databaseExecuted: false,
    });
    assert.deepEqual(await client.validateDashboard(dashboard), {
      valid: true,
      charts: [
        { id: "total", datasetId: dataset.id, outputFields: ["revenue"] },
      ],
      databaseExecuted: false,
    });
    const code = (expected: string) => (e: unknown) =>
      e instanceof ApiError && e.code === expected;
    await assert.rejects(
      client.validateQuery({ ...query, datasetId: "missing" }),
      code("NOT_FOUND"),
    );
    await assert.rejects(
      client.validateQuery({
        ...query,
        metrics: [{ field: "amount", op: "avg", as: "revenue" }],
      }),
      code("UNSUPPORTED_QUERY"),
    );
    await assert.rejects(
      client.validateQuery({
        datasetId: dataset.id,
        dimensions: ["unregistered"],
      }),
      code("INVALID_COLUMN"),
    );
    await assert.rejects(
      client.validateDashboard({
        ...dashboard,
        filters: [
          { field: "amount", label: "Minimum", type: "number", op: "gte" },
        ],
      }),
      code("UNSUPPORTED_QUERY"),
    );
    await assert.rejects(
      client.validateQuery({
        ...query,
        aggregateFilters: [{ field: "amount", op: "gt", value: 10 }],
      }),
      code("VALIDATION_ERROR"),
    );
    await assert.rejects(
      client.validateQuery({
        ...query,
        aggregateFilters: [{ field: "revenue", op: "eq", value: 10 }],
      }),
      code("UNSUPPORTED_QUERY"),
    );
    await assert.rejects(
      client.validateQuery({
        datasetId: dataset.id,
        metrics: [{ op: "count_distinct", as: "unique" }],
      }),
      code("VALIDATION_ERROR"),
    );
    await assert.rejects(
      client.validateQuery({
        datasetId: dataset.id,
        metrics: [{ op: "sum", as: "missing" }],
      }),
      (error: unknown) =>
        error instanceof ApiError &&
        error.validationIssues?.[0].pointer === "/metrics/0/field",
    );
    const badShape = await fetch(baseUrl + "/api/query/validate", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        datasetId: dataset.id,
        "never-return-secret-key": "never-return-secret-value",
      }),
    });
    assert.equal(badShape.status, 400);
    const badBody = await badShape.text();
    assert.ok(!badBody.includes("never-return-secret"));
    assert.equal(
      JSON.parse(badBody).error.details[0].code,
      "unrecognized_keys",
    );
    const invalid = {
      ...dashboard,
      charts: [{ ...dashboard.charts[0], y: "missing" }],
    };
    await assert.rejects(
      client.validateDashboard(invalid),
      code("INVALID_COLUMN"),
    );
    await assert.rejects(
      client.createDashboard(invalid),
      code("INVALID_COLUMN"),
    );
    const viewer = createClient({ baseUrl, token: session.token });
    await assert.rejects(viewer.getInputSchema("query"), code("FORBIDDEN"));
    await assert.rejects(viewer.validateQuery(query), code("FORBIDDEN"));
    await assert.rejects(
      viewer.validateDashboard(dashboard),
      code("FORBIDDEN"),
    );
    assert.equal(databaseCalls, count);
    const afterState = JSON.parse(
      await readFile(join(dir, "metadata.json"), "utf8"),
    );
    const { audit: beforeAudit, ...beforeAssets } = JSON.parse(before);
    const { audit: afterAudit, ...afterAssets } = afterState;
    assert.deepEqual(afterAssets, beforeAssets);
    assert.ok(
      afterAudit.events
        .filter(
          (e: { sequence: number }) => e.sequence >= beforeAudit.nextSequence,
        )
        .every((e: { action: string }) => ["access.denied"].includes(e.action)),
    );
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});
