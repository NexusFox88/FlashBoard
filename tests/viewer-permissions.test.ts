import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import Database from "better-sqlite3";
import { createClient, ApiError } from "@flash_board/client";
import { embedInputSchema, type DashboardInput } from "@flash_board/schema";
import { previewTenantScope } from "../apps/server/src/viewer-permissions.js";
import { createServer } from "../apps/server/src/index.js";
import { SQLiteExecutor } from "../apps/server/src/data/sqlite.js";

test("G10: tenant markers are local to a dashboard revision and require one unambiguous equality", () => {
  const secret = randomBytes(32).toString("hex");
  const draft = { draftId: "first", draftVersion: 1 };
  const policy = {
    allowedOrigins: ["https://app.example"],
    rowFilters: [{ field: "tenant", op: "eq" as const, value: 7 }],
  };
  const scope = (revision = draft, board = "board") =>
    previewTenantScope(secret, revision, board, "tenant", policy)!;
  const a = scope();
  assert.deepEqual(a, scope());
  for (const b of [
    scope({ ...draft, draftId: "second" }),
    scope({ ...draft, draftVersion: 2 }),
    scope(draft, "other"),
  ]) {
    assert.notEqual(a.dimension, b.dimension);
    assert.notEqual(a.member, b.member);
  }
  const [filter] = policy.rowFilters;
  for (const key of ["region", "tenant"]) {
    const b = previewTenantScope(secret, draft, "board", key, {
      ...policy,
      rowFilters: [
        { ...filter, field: key, value: key === "region" ? 7 : "7" },
      ],
    })!;
    assert.notEqual(a.dimension, b.dimension);
  }
  assert.equal(
    previewTenantScope(secret, draft, "board", "tenant", {
      ...policy,
      rowFilters: [filter, filter],
    }),
    undefined,
  );
});

test("G01: permissions are closed by default only after explicit opt-in", () => {
  assert.equal(
    embedInputSchema.safeParse({
      allowedOrigins: ["https://app.example"],
      permissions: { typo: true },
    }).success,
    false,
  );
  assert.equal(
    embedInputSchema.safeParse({
      allowedOrigins: ["https://app.example"],
      permissions: {},
    }).success,
    true,
  );
});
test("G01: two tenants × live/draft × three policies, client, export and direct chart requests", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "fb-grants-"));
  const file = join(dir, "orders.db");
  const db = new Database(file);
  db.exec(
    "CREATE TABLE sales(tenant TEXT,country TEXT,amount INTEGER); INSERT INTO sales VALUES ('alpha','US',120),('alpha','EU',50),('beta','US',99999); ALTER TABLE sales ADD COLUMN day TEXT DEFAULT '2026-03-10'",
  );
  db.close();
  const executor = new SQLiteExecutor();
  let calls = 0;
  const execute = executor.executeStatement.bind(executor);
  executor.executeStatement = (...args) => {
    calls++;
    return execute(...args);
  };
  const origin = "https://host.example";
  const adminToken = randomBytes(32).toString("hex");
  const server = await createServer(
    {
      dataDir: dir,
      port: 0,
      publicAppUrl: origin,
      adminToken,
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
    },
    { executor },
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await once(server, "close");
    await rm(dir, { recursive: true, force: true });
  });
  const baseUrl =
    "http://127.0.0.1:" + (server.address() as { port: number }).port;
  const admin = createClient({ baseUrl, token: adminToken });
  const viewer = (token: string) =>
    createClient({
      baseUrl,
      token,
      fetch: (url, init) =>
        fetch(url, {
          ...init,
          headers: {
            ...Object.fromEntries(new Headers(init?.headers)),
            Origin: origin,
          },
        }),
    });
  const con = await admin.createConnection({
    name: "Orders",
    connectionString: "sqlite://" + file,
  });
  const ds = await admin.createDataset({
    name: "Sales",
    connectionId: con.id,
    schema: "main",
    table: "sales",
    columns: ["country", "amount", "tenant", "day"],
  });
  const range = {
    kind: "absolute" as const,
    start: "2026-03-01",
    end: "2026-04-01",
  };
  const definition: DashboardInput = {
    title: "Orders",
    filters: [{ field: "country", type: "text", label: "Country" }],
    dateFilters: [
      {
        id: "window",
        label: "Compare",
        defaultRange: range,
        comparison: { baseline: "previous_period" },
        targets: [{ chartId: "paired", field: "day", type: "date" }],
      },
    ],
    charts: [
      {
        id: "paired",
        title: "Comparison",
        type: "metric",
        y: "revenue",
        query: {
          datasetId: ds.id,
          metrics: [{ field: "amount", op: "sum", as: "revenue" }],
          comparison: {
            range: { field: "day", type: "date", range },
            baseline: "previous_period",
          },
        },
      },
      {
        id: "sales",
        title: "Sales",
        type: "bar",
        x: "country",
        y: "revenue",
        showExplanation: true,
        query: {
          datasetId: ds.id,
          metrics: [{ field: "amount", op: "sum", as: "revenue" }],
          dimensions: ["country"],
        },
        drilldown: {
          dimensions: ["tenant"],
          details: {
            columns: ["country", "amount"],
            orderBy: [{ field: "amount", direction: "asc" }],
          },
        },
      },
      {
        id: "rows",
        title: "Source rows",
        type: "table",
        query: { datasetId: ds.id, dimensions: ["country", "amount"] },
      },
    ],
  };
  const { id } = await admin.createDashboard(definition);
  const draft = await admin.createDraft({
    name: "Review",
    assets: [
      {
        kind: "dashboard",
        id,
        expectedVersion: 1,
        definition: { ...definition, title: "Review" },
      },
    ],
  });
  const analyst = {
    filters: true,
    comparison: true,
    drill: true,
    explain: true,
  };
  const finance = { ...analyst, details: true, exportCsv: true };
  for (const tenant of ["alpha", "beta"])
    for (const preview of [false, true])
      for (const [role, permissions] of Object.entries({
        guest: {},
        analyst,
        finance,
      })) {
        await t.test(
          [tenant, preview ? "draft" : "live", role].join("/"),
          async () => {
            const policy = {
              allowedOrigins: [origin],
              rowFilters: [
                { field: "tenant", op: "eq" as const, value: tenant },
              ],
              permissions,
            };
            const session = preview
              ? await admin.createDraftEmbed(draft.id, {
                  dashboardId: id,
                  expectedVersion: 1,
                  policy,
                })
              : await admin.createEmbed(id, policy);
            const client = viewer(session.token);
            const dashboard = await client.getDashboard(id);
            assert.equal(dashboard.title, preview ? "Review" : "Orders");
            assert.equal(
              dashboard.charts.some((c) => c.id === "rows"),
              role === "finance",
            );
            const start = calls;
            const data = await client.queryChart(id, "sales");
            assert.ok(calls > start);
            assert.equal(
              data.rows.find((r) => r.country === "US")?.revenue,
              tenant === "alpha" ? 120 : 99999,
            );
            const denied = async (action: () => Promise<unknown>) => {
              const before = calls;
              await assert.rejects(
                action(),
                (e) =>
                  e instanceof ApiError &&
                  e.status === 403 &&
                  e.code === "VIEWER_OPERATION_DENIED",
              );
              assert.equal(calls, before);
            };
            const filter = () =>
              client.queryChart(id, "sales", [
                { field: "country", op: "eq", value: "US" },
              ]);
            const explain = () =>
              client.queryChart(id, "sales", [], { explain: true });
            const drill = () =>
              client.queryChart(id, "sales", [], { drill: { values: ["US"] } });
            const details = () =>
              client.queryChart(id, "sales", [], {
                drill: { values: ["US", tenant], details: true },
              });
            const rows = () => client.queryChart(id, "rows");
            if (role === "guest") {
              await denied(filter);
              await denied(explain);
              await denied(drill);
            } else {
              assert.equal((await filter()).rows.length, 1);
              await explain();
              await drill();
            }
            if (role !== "finance") {
              await denied(details);
              await denied(rows);
              await denied(() => client.exportChart(id, "sales"));
            } else {
              await details();
              await rows();
              assert.match(
                (await client.exportChart(id, "sales")).content,
                /US/,
              );
            }
          },
        );
      }
  const paired = viewer(
    (
      await admin.createEmbed(id, {
        allowedOrigins: [origin],
        permissions: { ...finance, comparison: false },
        rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
      })
    ).token,
  );
  assert.equal((await paired.getDashboard(id)).dateFilters?.length, 0);
  assert.equal(
    Number((await paired.queryChart(id, "paired")).rows[0].revenue),
    170,
  );
  const before = calls;
  await assert.rejects(
    paired.queryChart(id, "paired", [], {
      dateFilters: {
        window: { kind: "comparison", range, baseline: "previous_year" },
      },
    }),
    (e) =>
      e instanceof ApiError &&
      e.status === 403 &&
      e.code === "VIEWER_OPERATION_DENIED",
  );
  assert.equal(calls, before);
  for (const preview of [false, true]) {
    const issue = async (
      permissions: typeof finance | {},
      accessKey = "login-one",
    ) => {
      const policy = {
        permissions,
        allowedOrigins: [origin],
        accessKey,
        rowFilters: [{ field: "tenant", op: "eq" as const, value: "alpha" }],
      };
      return viewer(
        (preview
          ? await admin.createDraftEmbed(draft.id, {
              policy,
              expectedVersion: draft.version,
              dashboardId: id,
            })
          : await admin.createEmbed(id, policy)
        ).token,
      );
    };
    const old = await issue(finance);
    const renewed = await issue(finance);
    const other = await issue(finance, "login-two");
    assert.equal(
      (await old.getDashboard(id)).viewerScope,
      (await renewed.getDashboard(id)).viewerScope,
    );
    const restricted = await issue({});
    const count = calls;
    for (const prior of [old, renewed])
      await assert.rejects(
        prior.queryChart(id, "rows"),
        (e) => e instanceof ApiError && e.status === 403,
      );
    assert.equal(calls, count);
    await restricted.queryChart(id, "sales");
    await other.queryChart(id, "rows");
  }
  assert.equal(
    embedInputSchema.safeParse({
      allowedOrigins: [origin],
      permissions: { actions: ["unregistered"] },
    }).success,
    false,
  );
  const constrained = await admin.createDashboard({
    ...definition,
    permissions: {
      filters: true,
      stateControls: ["country"],
      actions: ["openOrder"],
    },
  });
  const allowed = viewer(
    (
      await admin.createEmbed(constrained.id, {
        allowedOrigins: [origin],
        permissions: {
          filters: true,
          details: true,
          stateControls: ["country", "window", "unknown"],
          statePaths: true,
          actions: ["openOrder"],
        },
      })
    ).token,
  );
  const visible = await allowed.getDashboard(constrained.id);
  assert.deepEqual(visible.permissions?.stateControls, ["country"]);
  assert.equal(visible.permissions?.statePaths, false);
  assert.deepEqual(visible.permissions?.actions, []);
  assert.equal(visible.permissions?.details, false);
  const limited = viewer(
    (await admin.createEmbed(constrained.id, { allowedOrigins: [origin] }))
      .token,
  );
  const defaults = (await limited.getDashboard(constrained.id)).permissions;
  assert.deepEqual(defaults?.stateControls, []);
  assert.deepEqual(defaults?.actions, []);
  const old = viewer(
    (await admin.createEmbed(id, { allowedOrigins: [origin] })).token,
  );
  assert.equal((await old.getDashboard(id)).charts.length, 3);
  const capped = await admin.createDashboard({
    ...definition,
    permissions: { filters: true },
  });
  const grant = viewer(
    (
      await admin.createEmbed(capped.id, {
        allowedOrigins: [origin],
        permissions: finance,
      })
    ).token,
  );
  assert.equal((await grant.getDashboard(capped.id)).charts.length, 2);
  await assert.rejects(
    grant.queryChart(capped.id, "rows"),
    (e) => e instanceof ApiError && e.status === 403,
  );
});
