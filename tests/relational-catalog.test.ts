import { test } from "node:test";
import assert from "node:assert/strict";
import type { Catalog } from "@flash_board/schema";
import { inspectDatasetCatalog } from "../apps/server/src/data/dataset-catalog.js";
import {
  resolveDatasetRelations,
  type DatasetRelations,
} from "../apps/server/src/data/relations.js";
const dataset: DatasetRelations = {
  schema: "main",
  table: "orders",
  columns: ["tenant", "amount", "category"],
  joins: [
    {
      type: "left",
      schema: "lookup",
      table: "labels",
      on: [
        { base: "label_id", joined: "id" },
        { base: "tenant", joined: "tenant" },
      ],
      columns: [{ field: "label", as: "category" }],
    },
  ],
};
const catalog: Catalog = {
  tables: [
    {
      schema: "main",
      name: "orders",
      columns: [
        { name: "tenant", type: "text" },
        { name: "amount", type: "decimal" },
        { name: "label_id", type: "int" },
        { name: "unused", type: "text" },
      ],
    },
    {
      schema: "lookup",
      name: "labels",
      columns: [
        { name: "tenant", type: "text" },
        { name: "id", type: "int" },
        { name: "label", type: "varchar" },
      ],
    },
  ],
};
test("catalog and compiler share exact physical dependencies without exposing ON keys", () => {
  const plan = resolveDatasetRelations(dataset);
  assert.deepEqual(
    [...plan.sources[0].requiredColumns],
    ["tenant", "amount", "label_id"],
  );
  assert.deepEqual(
    [...plan.sources[1].requiredColumns],
    ["label", "id", "tenant"],
  );
  assert.equal(plan.fields.has("label_id"), false);
  const report = inspectDatasetCatalog(dataset, catalog);
  assert.equal(report.status, "ok");
  assert.deepEqual(report.availableColumns, [
    { name: "tenant", type: "text" },
    { name: "amount", type: "decimal" },
    { name: "category", type: "varchar" },
  ]);
  assert.deepEqual(report.missingColumns, []);
  assert.deepEqual(report.unregisteredColumns, []);
  assert.equal(report.relations?.length, 2);
  // Responses own their containers; callers cannot mutate a retained catalog snapshot.
  report.availableColumns[0].name = "changed";
  assert.equal(catalog.tables[0].columns[0].name, "tenant");
});
test("loss of either physical join key is drift even while all exposed columns remain available", () => {
  for (const [index, key] of [
    [0, "label_id"],
    [1, "id"],
    [1, "tenant"],
  ] as const) {
    const current = structuredClone(catalog);
    current.tables[index].columns = current.tables[index].columns.filter(
      (c) => c.name !== key,
    );
    const report = inspectDatasetCatalog(dataset, current);
    assert.equal(report.status, "drifted");
    assert.equal(report.relationAvailable, true);
    assert.deepEqual(report.missingColumns, []);
    assert.deepEqual(report.relations![index].missingColumns, [key]);
  }
});
test("joined column and relation drift report public aliases and physical dependencies separately", () => {
  const current = structuredClone(catalog);
  current.tables[1].columns = current.tables[1].columns.filter(
    (c) => c.name !== "label",
  );
  let report = inspectDatasetCatalog(dataset, current);
  assert.deepEqual(report.missingColumns, ["category"]);
  assert.deepEqual(report.relations![1].missingColumns, ["label"]);
  current.tables[1].schema = "other";
  report = inspectDatasetCatalog(dataset, current);
  assert.equal(report.relationAvailable, false);
  assert.deepEqual(report.relations![1].missingColumns, [
    "label",
    "id",
    "tenant",
  ]);
  assert.deepEqual(report.missingColumns, ["category"]);
  const absent = inspectDatasetCatalog(dataset, { tables: [] });
  assert.equal(absent.status, "drifted");
  assert.deepEqual(absent.missingColumns, dataset.columns);
});
test("single-table catalog diagnostics retain unregistered physical fields and do not mutate input", () => {
  const source: DatasetRelations = {
    schema: "main",
    table: "orders",
    columns: ["amount"],
  };
  const before = JSON.stringify(catalog);
  const report = inspectDatasetCatalog(source, catalog);
  assert.equal(report.status, "ok");
  assert.equal("relations" in report, false);
  assert.deepEqual(report.unregisteredColumns, [
    "tenant",
    "label_id",
    "unused",
  ]);
  report.availableColumns[0].type = "changed";
  assert.equal(JSON.stringify(catalog), before);
  assert.throws(
    () =>
      inspectDatasetCatalog(
        { ...source, columns: ["amount", "amount"] },
        catalog,
      ),
    /unique/,
  );
});
test("repeated source relations retain independent maps and detect malformed aliases before catalog lookup", () => {
  const repeated = structuredClone(dataset);
  repeated.columns.push("second");
  repeated.joins!.push({
    ...structuredClone(dataset.joins![0]),
    columns: [{ field: "id", as: "second" }],
  });
  const report = inspectDatasetCatalog(repeated, catalog);
  assert.equal(report.relations!.length, 3);
  assert.deepEqual(report.availableColumns.at(-1), {
    name: "second",
    type: "int",
  });
  repeated.joins![1].columns[0].as = "category";
  assert.throws(
    () => inspectDatasetCatalog(repeated, catalog),
    /unique registered aliases/,
  );
});
