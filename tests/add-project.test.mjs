import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  mkdir,
  writeFile,
  readFile,
  mkdtemp,
  rm,
  symlink,
  readdir,
  realpath,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:net";
import { inspect, parseAdd } from "../packages/cli/dist/add-plan.js";
const cli = resolve("packages/cli/dist/index.js");
const sentinel = "private-example-not-for-output";
async function fixture(t) {
  const home = await realpath(await mkdtemp(join(tmpdir(), "fb-add-")));
  t.after(() => rm(home, { recursive: true, force: true }));
  const root = join(home, "project");
  const file = async (p, text = "") => {
    await mkdir(join(root, p, ".."), { recursive: true });
    await writeFile(join(root, p), text);
  };
  const pkg = async (obj) => file("package.json", JSON.stringify(obj));
  await pkg({
    dependencies: { next: "16", react: "19" },
    description: sentinel,
  });
  await file("app/page.jsx", "export default function Page() {}");
  await file("package-lock.json", "{}");
  await file(".env", sentinel);
  const bin = join(home, "bin");
  await mkdir(bin);
  const stub = async (name, body) =>
    writeFile(join(bin, name), "#!/bin/sh\n" + body, { mode: 0o700 });
  // Exercise the CLI boundary with no network or access to a developer's Docker.
  await stub(
    "npm",
    "mkdir node_modules && echo dependency > node_modules/installed",
  );
  await stub("docker", "exit 1");
  const run = async (args, code) => {
    const env = {
      HOME: home,
      PATH: bin + ":" + process.env.PATH,
      FLASHBOARD_TOKEN: sentinel,
    };
    try {
      const { stdout, stderr } = await promisify(execFile)(
        process.execPath,
        [cli, ...args],
        { cwd: root, env },
      );
      assert.ok(!code);
      assert.ok(!(stdout + stderr).includes(sentinel));
      return JSON.parse(stdout);
    } catch (e) {
      if (!code || !e.stderr) throw e;
      assert.ok(!e.stderr.includes(sentinel));
      const failure = JSON.parse(e.stderr).error;
      assert.equal(failure.code, code);
      return failure;
    }
  };
  return { root, home, file, pkg, stub, run };
}
test("Identify layouts and lock types without writing or consulting a service", async (t) => {
  const { root, file, pkg, home, run } = await fixture(t);
  const original = await readdir(root);
  const a = await run(["add", "chart", "--dry-run"]);
  assert.deepEqual(a, await run(["add", "chart", "--json"]));
  assert.equal(a.framework, "next");
  assert.equal(a.directory, "app");
  assert.equal(a.lock, "npm");
  assert.deepEqual(await readdir(root), original);
  assert.deepEqual((await readdir(home)).sort(), ["bin", "project"]);
  await rm(join(root, "app"), { recursive: true });
  await file("src/app/layout.tsx");
  const src = await inspect(root);
  assert.deepEqual(src.entries, [
    "src/app/analytics/page.jsx",
    "src/app/api/flashboard/route.js",
  ]);
  await file("app/page.jsx");
  assert.equal((await inspect(root)).framework, "ambiguous");
  await pkg({ dependencies: { react: "19", vite: "7" } });
  await file("index.html");
  assert.equal((await inspect(root)).framework, "vite");
  await rm(join(root, "package-lock.json"));
  await file("pnpm-lock.yaml");
  const manual = await run(["add"]);
  assert.equal(manual.lock, "pnpm");
  assert.equal(manual.automatic, false);
  await run(["add", "--apply", manual.approval], "MANUAL_INSTALL");
  assert.ok(!(await readdir(root)).includes("package-lock.json"));
  await pkg({});
  const plain = await run(["add"]);
  assert.equal(plain.framework, "web");
  assert.match(plain.next, /iframe.*POST/);
  await rm(join(root, "index.html"));
  assert.equal((await run(["add"])).framework, "unsupported");
  await pkg({ workspaces: ["apps/*"] });
  await file("apps/two/package.json", "{}");
  await file("apps/one/package.json", "{}");
  assert.deepEqual((await run(["add"])).candidates, ["apps/one", "apps/two"]);
  for (const argv of [
    ["add", "ai-tools"],
    ["add", "metric-tests"],
    ["undo", "--demo"],
    ["add", "--apply", "yes"],
    ["add", "--port", "3000"],
    ["run-app", "--apply", "0".repeat(64)],
  ])
    assert.throws(() => parseAdd(argv));
});
test("Existing routes, stale inputs and links block changes before installation", async (t) => {
  const { root, file, run, home } = await fixture(t);
  const { approval } = await run(["add"]);
  await file("app/page.jsx", "changed");
  await run(["add", "--apply", approval], "STALE_PLAN");
  await file("app/analytics/page.tsx", "mine");
  await run(["add", "--apply", approval], "FILE_CONFLICT");
  assert.equal(
    await readFile(join(root, "app/analytics/page.tsx"), "utf8"),
    "mine",
  );
  await symlink(home, join(root, "app/api"), "dir");
  await run(["add"], "UNSAFE_PATH");
  assert.deepEqual((await readdir(home)).sort(), ["bin", "project"]);
});
test("Interruptions, unavailable Docker and port collisions leave the original tree intact", async (t) => {
  const { run, stub, root } = await fixture(t);
  const original = await readdir(root);
  const add = ["add", "--demo", "--port", "3973"];
  const preview = await run(add);
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const taken = ["add", "--demo", "--port", String(server.address().port)];
    const plan = await run(taken);
    await run([...taken, "--apply", plan.approval], "PORT_IN_USE");
  } finally {
    server.close();
  }
  const attempt = [...add, "--apply", preview.approval];
  assert.match((await run(attempt, "ADD_FAILED")).message, /docker info/);
  await stub("npm", "mkdir node_modules; kill -TERM $$");
  await run(attempt, "ADD_FAILED");
  assert.deepEqual(await readdir(root), original);
  assert.equal((await run(["undo"])).action, "unchanged");
});
test("Install twice and undo only unchanged outputs, including the isolated dependencies", async (t) => {
  const { root, run, file } = await fixture(t);
  const a = ["add", "analytics-api"];
  const p = await run(a);
  const execute = [...a, "--apply", p.approval];
  assert.equal((await run(execute)).action, "installed");
  assert.deepEqual((await run(execute)).files, []);
  const undo = await run(["undo"]);
  await file("flashboard/identity.mjs", "my login");
  await file("flashboard/custom.js", "custom logic");
  await run(["undo", "--apply", undo.approval], "STALE_PLAN");
  await run(execute, "PROJECT_CHANGED");
  const reviewed = await run(["undo"]);
  assert.deepEqual(reviewed.conflicts, ["flashboard/identity.mjs"]);
  const result = await run(["undo", "--apply", reviewed.approval]);
  assert.deepEqual(result.conflicts, reviewed.conflicts);
  assert.deepEqual((await readdir(join(root, "flashboard"))).sort(), [
    "custom.js",
    "identity.mjs",
  ]);
  assert.equal(
    await readFile(join(root, "flashboard/identity.mjs"), "utf8"),
    "my login",
  );
  assert.equal(await readFile(join(root, "package-lock.json"), "utf8"), "{}");
  assert.deepEqual(await readdir(join(root, "app")), ["page.jsx"]);
});

test("Business presets bind the reviewed scenario to preview, installation and undo", async (t) => {
  const { root, run } = await fixture(t);
  const scenarios = [
    ["ai-usage", "model", "output_tokens"],
    ["customer-analytics", "feature", "events"],
    ["revenue", "plan", "net_usd"],
    ["tenant-dashboard", "project", "requests"],
  ];
  for (const [target, dimension, field] of scenarios) {
    const p = await run(["add", target, "--diff"]);
    assert.equal(p.target, target);
    assert.equal(p.contract.sum, field);
    assert.equal(p.contract.groupBy, dimension);
    assert.deepEqual(p.contract.columns, [
      "id",
      "tenant_id",
      "day",
      dimension,
      field,
    ]);
    assert.equal(p.contract.sessionFilter, "tenant_id");
    assert.equal(p.route, "/analytics");
    assert.deepEqual(p.conflicts, []);
    const def = JSON.parse(p.contents["flashboard/definition.json"]);
    assert.equal(def.filters[0].field, dimension);
    assert.equal(def.charts[0].query.metrics[0].field, field);
    assert.ok(def.charts.every((c) => c.query.datasetId === "activity"));
    assert.ok(p.contents["flashboard/README.md"].includes(field));
    assert.ok(!p.contents["flashboard/README.md"].includes("{{"));
    await run(["add", "chart", "--apply", p.approval], "STALE_PLAN");
    assert.equal((await run(p.confirm)).action, "installed");
    assert.equal(
      await readFile(join(root, "flashboard/definition.json"), "utf8"),
      p.contents["flashboard/definition.json"],
    );
    await run(["add", "chart"], "PROJECT_CHANGED");
    const undo = await run(["undo"]);
    assert.deepEqual(undo.conflicts, []);
    assert.equal((await run(undo.confirm)).action, "undone");
    assert.ok(!(await readdir(root)).includes("flashboard"));
  }
});

test("Dashboard presets execute against SQLite with signed tenant and dimension filters", async (t) => {
  const {
    scenarioFor,
    scenarioDashboard,
    columnsFor,
    createScenarioSource,
    scenarioContract,
  } = await import("../packages/cli/dist/add-scenarios.js");
  const { createServer: start } = await import("../apps/server/dist/index.js");
  const { createClient } = await import("@flash_board/client");
  const { randomBytes } = await import("node:crypto");
  const dataDir = await mkdtemp(join(tmpdir(), "fb-preset-"));
  const key = () => randomBytes(32);
  const origin = "https://app.example";
  const token = key().toString("hex");
  const server = await start({
    port: 0,
    dataDir,
    adminToken: token,
    publicAppUrl: origin,
    tokenSecret: key().toString("hex"),
    connectionKey: key().toString("base64"),
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    await rm(dataDir, { recursive: true, force: true });
  });
  const baseUrl = "http://127.0.0.1:" + server.address().port;
  const admin = createClient({ baseUrl, token });
  for (const [target, acme, filtered, beta] of [
    ["ai-usage", 42000, 28000, 90000],
    ["customer-analytics", 54, 42, 100],
    ["revenue", 3500, 500, 7000],
    ["tenant-dashboard", 2500, 1250, 4000],
  ]) {
    const scenario = scenarioFor(target);
    const { first, filter, second } = scenarioContract(target).example;
    assert.deepEqual(
      [first.total, filter.total, second.total],
      [acme, filtered, beta],
    );
    const path = join(dataDir, target + ".db");
    await createScenarioSource(target, path);
    await assert.rejects(createScenarioSource(target, path), {
      code: "EEXIST",
    });
    const source = await admin.createConnection({
      name: target,
      connectionString: "sqlite://" + path,
    });
    const dataset = await admin.createDataset({
      name: target,
      connectionId: source.id,
      schema: "main",
      table: "activity",
      columns: columnsFor(scenario),
    });
    const dashboard = await admin.createDashboard(
      scenarioDashboard(scenario, dataset.id),
    );
    for (const [tenant, amount] of [
      ["acme", acme],
      ["beta", beta],
    ]) {
      const session = await admin.createEmbed(dashboard.id, {
        expiresIn: 90,
        allowedOrigins: [origin],
        permissions: { filters: true },
        rowFilters: [{ field: "tenant_id", op: "eq", value: tenant }],
      });
      const viewer = createClient({
        baseUrl,
        token: session.token,
        fetch: (url, init) =>
          fetch(url, { ...init, headers: { ...init.headers, Origin: origin } }),
      });
      for (const chart of dashboard.charts) {
        const result = await viewer.queryChart(dashboard.id, chart.id);
        assert.equal(
          result.rows.reduce(
            (total, row) => total + Number(row[scenario.field]),
            0,
          ),
          amount,
        );
      }
      if (tenant === "acme") {
        const result = await viewer.queryChart(dashboard.id, "total", [
          {
            field: scenario.dimension,
            op: "eq",
            value: scenario.categories[0],
          },
        ]);
        assert.equal(Number(result.rows[0][scenario.field]), filtered);
      }
    }
  }
});
