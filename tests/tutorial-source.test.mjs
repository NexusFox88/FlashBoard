import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
test("tutorial source matches documented totals and never overwrites an existing database", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-tutorial-source-"));
  const path = join(dir, "orders.db");
  try {
    const run = () =>
      spawnSync(
        process.execPath,
        [resolve("skills/flashboard/scripts/create-demo-source.mjs"), path],
        { encoding: "utf8" },
      );
    assert.equal(run().status, 0);
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      assert.equal(
        db.prepare("SELECT sum(revenue) AS total FROM orders").get().total,
        13000,
      );
      assert.equal(
        db
          .prepare("SELECT sum(revenue) AS total FROM orders WHERE tenant_id=?")
          .get("acme").total,
        4000,
      );
      assert.equal(
        db
          .prepare(
            "SELECT sum(revenue) AS total FROM orders WHERE tenant_id=? AND country=?",
          )
          .get("acme", "US").total,
        2600,
      );
      assert.equal(
        db
          .prepare("SELECT sum(revenue) AS total FROM orders WHERE tenant_id=?")
          .get("beta").total,
        9000,
      );
    } finally {
      db.close();
    }
    const before = await readFile(path);
    assert.equal(run().status, 1);
    assert.deepEqual(await readFile(path), before);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
