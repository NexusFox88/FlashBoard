import { test } from "node:test";
import assert from "node:assert/strict";
import { dashboardInputSchema } from "@flash_board/schema";
import { dashboard, sampleClient } from "../apps/showcase/src/sample.js";
test("public showcase uses a valid dashboard and recomputes sample totals after filtering", async () => {
  const { id, createdAt, updatedAt, ...input } = dashboard;
  dashboardInputSchema.parse(input);
  assert.equal(
    (await sampleClient.queryChart(id, "revenue")).rows[0].revenue,
    280200,
  );
  const filters = [{ field: "country", op: "eq" as const, value: "US" }];
  assert.equal(
    (await sampleClient.queryChart(id, "revenue", filters)).rows[0].revenue,
    105900,
  );
  assert.equal(
    (await sampleClient.queryChart(id, "markets", filters)).rows[0].markets,
    1,
  );
  assert.deepEqual(
    (await sampleClient.queryChart(id, "market", filters)).rows,
    [{ country: "US", revenue: 105900 }],
  );
  assert.equal(
    (await sampleClient.queryChart(id, "trend", filters)).rowCount,
    6,
  );
  assert.equal(
    (
      await sampleClient.queryChart(id, "market", [
        { ...filters[0], value: "missing" },
      ])
    ).rowCount,
    0,
  );
  await assert.rejects(sampleClient.queryChart("private-dashboard", "revenue"));
  await assert.rejects(
    sampleClient.queryChart(id, "revenue", [
      { field: "tenant_id", op: "eq", value: "private" },
    ]),
  );
});
