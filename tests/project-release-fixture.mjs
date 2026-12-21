import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import { createServer } from "../apps/server/dist/index.js";
import { createClient } from "@flash_board/client";

export async function releaseFixture(
  backend = "json",
  staticDir = resolve("apps/playground/dist"),
  secondaryTenant = "beta",
) {
  const dir = await mkdtemp(join(tmpdir(), "fb-review-")),
    file = join(dir, "sales.db"),
    dataDir = join(dir, "state");
  const db = new Database(file);
  db.exec(
    "CREATE TABLE sales(id integer,amount integer,tenant text,day text);INSERT INTO sales VALUES(1,120,'alpha','2026-03-10'),(2,30,'alpha','2026-03-09'),(1,99999,'beta','2026-03-10')",
  );
  db.close();
  const secret = () => randomBytes(32).toString("hex");
  const config = {
    metadataBackend: backend,
    dataDir,
    adminToken: secret(),
    tokenSecret: secret(),
    previousTokenSecrets: [],
    connectionKey: randomBytes(32).toString("base64"),
    staticDir,
  };
  let server;
  async function close() {
    if (server?.listening) {
      server.close();
      await once(server, "close");
    }
  }
  const dispose = async () => {
    await close();
    await rm(dir, { recursive: true, force: true });
  };
  try {
    server = await createServer(config);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = server.address().port,
      baseUrl = "http://127.0.0.1:" + port;
    const admin = createClient({ baseUrl, token: config.adminToken });
    const connectionString = "sqlite://" + file;
    const conn = await admin.createConnection({
      name: "Warehouse",
      connectionString,
    });
    const ds = await admin.createDataset({
      name: "Sales",
      connectionId: conn.id,
      columns: ["id", "amount", "tenant", "day"],
      sql: {
        text: "SELECT id, amount, tenant, day FROM sales WHERE tenant=:tenant",
        parameters: [{ name: "tenant", type: "string", source: "identity" }],
      },
      validation: { identity: { tenant: "alpha" } },
    });
    const view = await admin.createSemanticView({
      name: "Orders",
      datasetId: ds.id,
      grain: { kind: "rows", keys: ["id"] },
      dimensions: [{ field: "tenant", type: "string", label: "Tenant" }],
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
    const secondary = await grant("releases:write");
    const editor = await grant("releases:write"),
      publisher = await grant("releases:publish");
    const policy = {
      allowedOrigins: [baseUrl],
      rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
      identity: { [ds.id]: { tenant: "alpha" } },
      expiresIn: 240,
    };
    await close();
    server = await createServer({
      ...config,
      publicAppUrl: baseUrl,
      projectPreview: [
        {
          credentialId: editor.credential.id,
          tenantField: "tenant",
          connectionIds: [conn.id],
          dashboardId: boards[0].id,
          policy,
        },
        {
          credentialId: secondary.credential.id,
          tenantField: "tenant",
          connectionIds: [conn.id],
          dashboardId: boards[0].id,
          policy: {
            ...policy,
            rowFilters: [{ field: "tenant", op: "eq", value: secondaryTenant }],
            identity: { [ds.id]: { tenant: secondaryTenant } },
          },
        },
      ],
    });
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    const cli = async (token, args, extra = {}) => {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [resolve("packages/cli/dist/index.js"), ...args],
        {
          cwd: dir,
          env: {
            PATH: process.env.PATH,
            FLASHBOARD_URL: baseUrl,
            FLASHBOARD_TEST_CONTEXT: join(dir, "private-context.json"),
            FLASHBOARD_TOKEN: token,
            FLASHBOARD_PROJECT_VALIDATION: JSON.stringify({
              [ds.id]: { identity: { tenant: "alpha" } },
            }),
            ...extra,
          },
        },
      );
      return JSON.parse(stdout);
    };
    const local = (f) => join(dir, "analytics", f);
    await cli(editor.token, ["pull", "test"]);
    const rewrite = async (name, edit) => {
      const f = local(name + ".json");
      const def = JSON.parse(await readFile(f, "utf8"));
      edit(def);
      await writeFile(f, JSON.stringify(def));
    };
    await writeFile(
      local("dataset.sales.sql"),
      "SELECT id, amount * 2 AS amount, tenant, day FROM sales WHERE tenant=:tenant",
    );
    await rewrite("semanticView.orders", (v) => (v.metrics[0].op = "max"));
    for (const name of ["one", "two"])
      await rewrite(
        "dashboard." + name,
        (d) => (d.charts[0].title = "Largest sale"),
      );
    await writeFile(
      local("acceptance.json"),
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
    const preview = async () => {
      const receipt = await cli(editor.token, [
        "preview",
        "test",
        "dashboard.one",
        "review.json",
        "session.json",
      ]);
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
        join(dir, "private-context.json"),
        JSON.stringify({
          environment: "test",
          expected: { fixture: context },
          sessions: {
            primary: {
              context,
              origin: baseUrl,
              token: (await session()).token,
            },
          },
        }),
        { mode: 0o600 },
      );
      return receipt;
    };
    const session = async () =>
      JSON.parse(await readFile(join(dir, "session.json"), "utf8"));
    const viewer = (token) =>
      createClient({
        baseUrl,
        token,
        fetch: (url, init) =>
          fetch(url, {
            ...init,
            headers: {
              ...Object.fromEntries(new Headers(init.headers)),
              Origin: baseUrl,
            },
          }),
      });
    return {
      admin,
      dir,
      editor,
      secondary,
      publisher,
      policy,
      cli,
      session,
      viewer,
      preview,
      dispose,
      baseUrl,
      local,
      conn,
      connectionString,
      ds,
      view,
      boards,
      grant,
      dataDir,
      close,
      async restartFrom(directory, overlap = false) {
        await close();
        server = await createServer({
          ...config,
          dataDir: directory,
          publicAppUrl: baseUrl,
          ...(overlap
            ? {
                tokenSecret: secret(),
                previousTokenSecrets: [
                  {
                    secret: config.tokenSecret,
                    expiresAt: Math.floor(Date.now() / 1000) + 120,
                  },
                ],
              }
            : {}),
        });
        server.listen(port, "127.0.0.1");
        await once(server, "listening");
      },
      connectionKey: config.connectionKey,
    };
  } catch (e) {
    await dispose();
    throw e;
  }
}
