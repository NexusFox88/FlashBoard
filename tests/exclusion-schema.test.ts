import { test } from "node:test";
import assert from "node:assert/strict";
import { filterSchema } from "@flash_board/schema";
import { compileQuery } from "../apps/server/src/data/structured-query.js";

test("exclusion filters require bounded arrays and keep values out of every SQL dialect", () => {
  for (const value of ["x", null, 42, Array(101).fill("x")])
    assert.equal(
      filterSchema.safeParse({ field: "tenant", op: "not_in", value }).success,
      false,
    );
  for (const value of [[], [null], ["x", null]])
    assert.equal(
      filterSchema.safeParse({ field: "tenant", op: "not_in", value }).success,
      true,
    );
  const dataset = {
    id: "d",
    name: "D",
    connectionId: "c",
    schema: "main",
    table: "events",
    columns: ["tenant"],
  };
  for (const dialect of [
    "postgres",
    "duckdb",
    "mysql",
    "clickhouse",
    "trino",
    "sqlite",
  ] as const) {
    const marker = "secret' OR 1=1 --";
    const sql = compileQuery(
      {
        datasetId: "d",
        filters: [{ field: "tenant", op: "not_in", value: [marker, null] }],
      },
      dataset,
      [],
      dialect,
    );
    assert.ok(!sql.text.includes(marker));
    assert.equal(sql.values[0], marker);
    assert.match(sql.text, /AND .* IS NOT NULL/);
    assert.match(
      compileQuery(
        {
          datasetId: "d",
          filters: [{ field: "tenant", op: "not_in", value: [] }],
        },
        dataset,
        [],
        dialect,
      ).text,
      /WHERE TRUE/,
    );
  }
});
