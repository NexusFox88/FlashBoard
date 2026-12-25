import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";

export async function verifyProjectInstall({
  dir,
  admin,
  origin,
  hostOrigin,
  browser,
  expect,
  connectionString,
  restart,
  metadataBackend,
}) {
  // A separate connection keeps the scoped developer's pull limited to four assets.
  const conn = await admin.createConnection({
    name: "Review warehouse",
    connectionString,
  });
  const validation = { identity: { tenant: "alpha" } };
  const sql =
    "SELECT segment AS id, amount, tenant FROM public.comparison_sales WHERE tenant=:tenant AND segment IN ('US','NEW') AND occurred_at = '2026-03-10T12:00:00Z'";
  const ds = await admin.createDataset({
    name: "Sales review",
    connectionId: conn.id,
    columns: ["id", "amount", "tenant"],
    sql: {
      text: sql,
      parameters: [{ name: "tenant", type: "string", source: "identity" }],
    },
    validation,
  });
  const view = await admin.createSemanticView({
    name: "Orders",
    datasetId: ds.id,
    grain: { kind: "rows", keys: ["id"] },
    dimensions: [{ field: "tenant", label: "Tenant", type: "string" }],
    metrics: [
      {
        id: "revenue",
        kind: "aggregate",
        label: "Revenue",
        op: "sum",
        field: "amount",
      },
    ],
  });
  const boards = [];
  for (const title of ["One", "Two"])
    boards.push(
      await admin.createDashboard({
        title,
        charts: [
          {
            id: "total",
            title: "Sales total",
            type: "metric",
            y: "revenue",
            query: {
              datasetId: ds.id,
              semantic: { viewId: view.id, metrics: ["revenue"] },
            },
          },
        ],
      }),
    );
  const grant = (scope) =>
    admin.createServiceCredential({
      name: scope,
      scopes: [
        "catalog:read",
        "datasets:read",
        "dashboards:read",
        "queries:execute",
        "releases:read",
        scope,
      ],
      connectionIds: [conn.id],
      expiresIn: 900,
    });
  const editor = await grant("releases:write"),
    publisher = await grant("releases:publish");
  const policy = {
    allowedOrigins: [origin],
    rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
    identity: { [ds.id]: validation.identity },
    expiresIn: 240,
  };
  await restart([
    {
      credentialId: editor.credential.id,
      tenantField: "tenant",
      connectionIds: [conn.id],
      dashboardId: boards[0].id,
      policy,
    },
  ]);
  const cwd = join(dir, "review");
  await mkdir(cwd, { mode: 0o700 });
  const cli = async (token, args, denied) => {
    let out;
    try {
      out = await promisify(execFile)(
        process.execPath,
        [join(dir, "node_modules/@flash_board/cli/dist/index.js"), ...args],
        {
          cwd,
          timeout: 45000,
          env: {
            PATH: process.env.PATH,
            ...(token
              ? {
                  FLASHBOARD_URL: origin,
                  FLASHBOARD_TEST_CONTEXT: join(cwd, "private-context.json"),
                  FLASHBOARD_TOKEN: token,
                  FLASHBOARD_PROJECT_VALIDATION: JSON.stringify({
                    [ds.id]: validation,
                  }),
                }
              : {}),
          },
        },
      );
    } catch (e) {
      let code;
      try {
        code = JSON.parse(e.stderr).error.code;
      } catch {}
      if (denied && code === denied) return;
      throw new Error("Project " + args[0] + " failed: " + (code || "unknown"));
    }
    assert.ok(!denied, "Expected a rejected " + args[0]);
    return JSON.parse(out.stdout);
  };
  const pull = () => cli(editor.token, ["pull", "test"]);
  assert.equal((await pull()).assets, 4);
  assert.equal((await pull()).created, 0);
  const file = (name) => join(cwd, "analytics", name);
  const edit = async (name, fn) => {
    const path = file(name + ".json"),
      body = JSON.parse(await readFile(path, "utf8"));
    fn(body);
    await writeFile(path, JSON.stringify(body));
  };
  await edit("semanticView.orders", (v) => (v.metrics[0].op = "max"));
  assert.equal((await cli(null, ["validate"])).databaseChecked, false);
  const plan = await cli(editor.token, ["plan", "test"]);
  assert.deepEqual(plan, await cli(editor.token, ["plan", "test"]));
  assert.deepEqual(plan.modified, ["semanticView.orders"]);
  assert.deepEqual(plan.affected, ["dashboard.one", "dashboard.two"]);
  assert.deepEqual(plan.proposedDeletes, []);
  assert.equal(plan.readOnly, true);
  const sqlPath = file("dataset.sales-review.sql"),
    changed = sql.replace("amount,", "amount * 2 AS amount,");
  await writeFile(sqlPath, changed);
  for (const name of ["one", "two"])
    await edit(
      "dashboard." + name,
      (d) => (d.charts[0].title = "Largest sale"),
    );
  // Later author CLIs require an independent assertion in the reviewed project.
  // The 0.4.0 CLI refuses unknown project files, including acceptance.json.
  const suites = (await cli(null, ["help"])).commands.includes(
    "test [directory]",
  );
  if (suites)
    await writeFile(
      file("acceptance.json"),
      JSON.stringify({
        version: 1,
        cases: [
          {
            id: "draft-total",
            asset: "dashboard.one",
            chart: "total",
            session: "primary",
            context: "fixture",
            kind: "amount",
            field: "revenue",
            expected: "240",
          },
        ],
      }),
    );
  const before = (await admin.listReleases()).length;
  const receipt = await cli(editor.token, [
    "preview",
    "test",
    "dashboard.one",
    "review.json",
    "session.json",
  ]);
  const path = join(cwd, "session.json");
  assert.equal((await stat(path)).mode & 0o077, 0);
  const preview = JSON.parse(await readFile(path, "utf8"));
  assert.ok(!JSON.stringify(receipt).includes(preview.url));
  if (suites) {
    const context = {
      snapshot: "sales-v1",
      tenant: "alpha",
      identity: "viewer",
      currency: "USD",
      timezone: "UTC",
      window: "all",
      grain: "total",
    };
    await writeFile(
      join(cwd, "private-context.json"),
      JSON.stringify({
        environment: "test",
        expected: { fixture: context },
        sessions: { primary: { context, origin, token: preview.token } },
      }),
      { mode: 0o600 },
    );
  }
  const args = ["test", "review.json", receipt.sha256];
  const apply = ["apply", ...args];
  await cli(editor.token, apply, "INSUFFICIENT_SCOPE");
  await writeFile(sqlPath, changed + " ");
  await cli(publisher.token, apply, "PROJECT_CHANGED");
  await writeFile(sqlPath, changed);
  assert.equal((await admin.listReleases()).length, before);
  const pages = [];
  const check = async (page, id, amount, session) => {
    const { url } = session ?? (await admin.createEmbed(boards[0].id, policy));
    await page.evaluate(
      ({ url, id }) => {
        document.getElementById(id)?.remove();
        const frame = document.createElement("iframe");
        frame.id = id;
        frame.style.cssText = "width:100%;height:600px";
        frame.src = url;
        document.body.append(frame);
      },
      { url, id },
    );
    const frame = page.frameLocator("#" + id);
    if (session) await expect(frame.getByText(/Draft preview/)).toBeVisible();
    await expect(frame.locator(".fb-metric")).toContainText(String(amount));
  };
  try {
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      pages.push(page);
      await page.goto(hostOrigin + "/health");
      await check(page, "live", 150);
      await check(page, "draft", 240, preview);
    }
    assert.equal((await cli(publisher.token, apply)).status, "published");
    assert.equal((await cli(publisher.token, apply)).status, "unchanged");
    assert.equal((await admin.listReleases()).length, before + 1);
    for (const page of pages) await check(page, "live", 240);
    assert.equal(
      (await cli(publisher.token, ["rollback", ...args])).status,
      "rolledBack",
    );
    for (const page of pages) await check(page, "live", 150);
    return {
      metadataBackend,
      assets: 4,
      secondPullChanges: 0,
      offline: true,
      modified: 1,
      affected: 2,
      deletions: 0,
      developerDenied: true,
      driftDenied: true,
      retry: "unchanged",
      widths: [1280, 390],
      live: 150,
      draft: 240,
      published: 240,
      rollback: 150,
    };
  } finally {
    for (const page of pages) await page.close();
  }
}
