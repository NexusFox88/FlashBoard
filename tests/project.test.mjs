import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  mkdtemp,
  rm,
  readFile,
  writeFile,
  readdir,
  rename,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "../apps/server/dist/index.js";
import { createClient } from "@flash_board/client";

test("G08: two environments, offline checks, deterministic read-only impact and no silent overwrites", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "fb-project-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "orders.db");
  const db = new Database(file);
  db.exec(
    "CREATE TABLE sales(id integer, amount integer); INSERT INTO sales VALUES(1,120)",
  );
  db.close();
  async function seed(name) {
    const adminToken = randomBytes(32).toString("hex");
    const server = await createServer({
      dataDir: join(dir, name),
      port: 0,
      publicAppUrl: "https://app.example",
      adminToken,
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(async () => {
      server.close();
      await once(server, "close");
    });
    const baseUrl = "http://127.0.0.1:" + server.address().port;
    const api = createClient({ baseUrl, token: adminToken });
    const c = await api.createConnection({
      name: "Warehouse",
      connectionString: "sqlite://" + file,
    });
    const ds = await api.createDataset({
      name: "Sales",
      connectionId: c.id,
      columns: ["id", "amount"],
      ...(process.env.SQL_PYTHON
        ? { sql: { text: "SELECT id, amount FROM sales" } }
        : { schema: "main", table: "sales" }),
    });
    const v = await api.createSemanticView({
      name: "Orders",
      datasetId: ds.id,
      grain: { kind: "rows", keys: ["id"] },
      dimensions: [{ field: "id", type: "number", label: "ID" }],
      metrics: [
        {
          kind: "aggregate",
          id: "revenue",
          label: "Revenue",
          op: "sum",
          field: "amount",
        },
      ],
    });
    for (const title of ["One", "Two"])
      await api.createDashboard({
        title,
        charts: [
          {
            id: "total",
            title: "Total",
            type: "metric",
            y: "revenue",
            query: {
              datasetId: ds.id,
              semantic: { viewId: v.id, metrics: ["revenue"] },
            },
          },
        ],
      });
    return {
      api,
      env: { FLASHBOARD_URL: baseUrl, FLASHBOARD_TOKEN: adminToken },
      v,
      c,
    };
  }
  const cli = async (env, ...args) =>
    JSON.parse(
      (
        await promisify(execFile)(
          process.execPath,
          [resolve("packages/cli/dist/index.js"), ...args],
          { cwd: dir, env: { PATH: process.env.PATH, ...env } },
        )
      ).stdout,
    );
  const a = await seed("a"),
    b = await seed("b");
  assert.notEqual(a.v.id, b.v.id);
  const root = join(dir, "analytics");
  const snapshot = async () =>
    Promise.all(
      (await readdir(root))
        .sort()
        .map(async (name) => [name, await readFile(join(root, name), "utf8")]),
    );
  await cli(a.env, "pull", "dev");
  const initial = await snapshot();
  await promisify(execFile)("git", ["init", "--quiet"], { cwd: dir });
  await promisify(execFile)("git", ["add", "analytics"], { cwd: dir });
  await cli(a.env, "pull", "dev");
  assert.deepEqual(await snapshot(), initial);
  assert.equal(
    (
      await promisify(execFile)(
        "git",
        ["status", "--porcelain", "--untracked-files=all", "--", "analytics"],
        { cwd: dir },
      )
    ).stdout
      .split("\n")
      .filter(Boolean)
      .every((line) => line.startsWith("A  ")),
    true,
  );
  assert.deepEqual((await cli(a.env, "plan", "dev")).modified, []);
  assert.ok(!JSON.stringify(initial).includes(a.env.FLASHBOARD_TOKEN));
  assert.ok(!JSON.stringify(initial).includes(file));
  if (process.env.SQL_PYTHON)
    assert.match(
      await readFile(join(root, "dataset.sales.sql"), "utf8"),
      /SELECT/,
    );
  await cli(b.env, "pull", "test");
  assert.deepEqual(
    (await snapshot()).filter(([f]) => f !== "map.test.json"),
    initial,
  );
  assert.equal((await cli({}, "validate")).databaseChecked, false);
  const view = join(root, "semanticView.orders.json");
  const original = JSON.parse(await readFile(view, "utf8"));
  const update = async (value) => writeFile(view, JSON.stringify(value));
  const invalid = (code) => (e) => {
    const error = JSON.parse(e.stderr).error;
    assert.equal(error.code, code);
    assert.ok(error.details.file && error.details.path && error.details.hint);
    assert.doesNotMatch(e.stderr, /privateExampleValue/);
    return true;
  };
  for (const [patch, code] of [
    [{ datasetId: "gone" }, "MISSING_REFERENCE"],
    [{ metrics: [...original.metrics, ...original.metrics] }, "DUPLICATE_NAME"],
    [
      {
        metrics: [
          {
            kind: "ratio",
            id: "revenue",
            label: "Revenue",
            numerator: "revenue",
            denominator: "revenue",
          },
        ],
      },
      "DEPENDENCY_CYCLE",
    ],
    [
      { description: "postgres://user:privateExampleValue@db/name" },
      "PRIVATE_INPUT",
    ],
  ]) {
    await update({ ...original, ...patch });
    await assert.rejects(cli({}, "validate"), invalid(code));
  }
  await update(original);
  const one = join(root, "dashboard.one.json");
  const chart = JSON.parse(await readFile(one, "utf8"));
  const bad = structuredClone(chart);
  bad.charts[0].drilldown = { dimensions: ["missing"] };
  await writeFile(one, JSON.stringify(bad));
  await assert.rejects(cli({}, "validate"), invalid("INVALID_DRILL"));
  await writeFile(one, JSON.stringify(chart));
  const edited = structuredClone(original);
  edited.metrics[0].op = "max";
  await update(edited);
  const before = await snapshot();
  await assert.rejects(cli(a.env, "pull", "dev"), invalid("LOCAL_CHANGES"));
  assert.deepEqual(await snapshot(), before);
  const revision = await a.api.getAssetRevision("semanticView", a.v.id);
  const plan = await cli(a.env, "plan", "dev");
  assert.deepEqual(plan, await cli(a.env, "plan", "dev"));
  assert.deepEqual(plan.modified, ["semanticView.orders"]);
  assert.deepEqual(plan.affected, ["dashboard.one", "dashboard.two"]);
  assert.deepEqual(plan.proposedDeletes, []);
  assert.deepEqual(await a.api.listDrafts(), []);
  assert.deepEqual(
    await a.api.getAssetRevision("semanticView", a.v.id),
    revision,
  );
  await rename(one, join(dir, "removed.json"));
  assert.deepEqual((await cli(a.env, "plan", "dev")).proposedDeletes, [
    "dashboard.one",
  ]);
  assert.equal((await a.api.listDashboards()).length, 2);
  await assert.rejects(
    cli(b.env, "plan", "dev"),
    invalid("ENVIRONMENT_MISMATCH"),
  );
  const { id, ...definition } = a.v;
  await a.api.updateSemanticView(
    id,
    { ...definition, description: "Edited on server" },
    { expectedVersion: revision.version },
  );
  await assert.rejects(cli(a.env, "plan", "dev"), invalid("REMOTE_CHANGED"));
});
