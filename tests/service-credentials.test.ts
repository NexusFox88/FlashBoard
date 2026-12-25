import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { request } from "node:http";
import Database from "better-sqlite3";
import { createServer } from "../apps/server/src/index.js";
import { createClient, ApiError } from "@flash_board/client";
import { serviceScopeSchema } from "@flash_board/schema";
import {
  authenticateService,
  issueServiceCredential,
  requiredServiceScopes,
} from "../apps/server/src/service-credentials.js";
import { parseMetadata } from "../apps/server/src/metadata.js";
import { readMetadataSnapshot } from "../apps/server/src/metadata-snapshot.js";

const execute = promisify(execFile);
const denied = (code: string) => (e: unknown) =>
  e instanceof ApiError && e.code === code;
for (const metadataBackend of ["json", "sqlite"] as const)
  test(`${metadataBackend}: service grants enforce source boundaries, expiry, revocation and private CLI output`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "fb-service-credentials-"));
    const config = {
      dataDir: join(dir, "metadata"),
      metadataBackend,
      adminToken: "synthetic-bootstrap-token-credentials",
      tokenSecret: "synthetic-signing-key-credentials-32",
      connectionKey: Buffer.alloc(32, 8).toString("base64"),
      port: 0,
    };
    let server = await createServer(config);
    const start = async () => {
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    };
    const stop = async () => {
      server.close();
      await once(server, "close");
    };
    try {
      let baseUrl = await start();
      let admin = createClient({ baseUrl, token: config.adminToken });
      const dbfile = join(dir, "source.db");
      const db = new Database(dbfile);
      db.exec(
        "CREATE TABLE sales (amount INTEGER, tenant_id TEXT); INSERT INTO sales VALUES (42,'alpha'),(99,'beta')",
      );
      db.close();
      const a = await admin.createConnection({
        name: "Allowed",
        connectionString: `sqlite://${dbfile}`,
      });
      const b = await admin.createConnection({
        name: "Private",
        connectionString: `sqlite://${dbfile}`,
      });
      const input = {
        name: "Agent",
        scopes: serviceScopeSchema.options.filter(
          (s) => s !== "connections:write" && s !== "operations:read",
        ),
        connectionIds: [a.id],
        expiresIn: 3600,
      };
      for (const invalid of [
        { ...input, scopes: ["operations:read"] as const },
        {
          ...input,
          connectionIds: "*" as const,
          scopes: ["operations:read", "catalog:read"] as const,
        },
      ]) {
        await assert.rejects(
          admin.createServiceCredential({
            ...invalid,
            scopes: [...invalid.scopes],
          }),
          { code: "VALIDATION_ERROR" },
        );
      }
      const issued = await admin.createServiceCredential(input);
      let agent = createClient({ baseUrl, token: issued.token });
      assert.deepEqual(
        (await agent.listConnections()).map((c) => c.id),
        [a.id],
      );
      await assert.rejects(
        agent.createConnection({
          name: "No",
          connectionString: `sqlite://${dbfile}`,
        }),
        denied("INSUFFICIENT_SCOPE"),
      );
      await assert.rejects(
        agent.listServiceCredentials(),
        denied("INSUFFICIENT_SCOPE"),
      );
      await assert.rejects(
        agent.createServiceCredential(input),
        denied("INSUFFICIENT_SCOPE"),
      );
      await assert.rejects(agent.catalog(b.id), denied("RESOURCE_FORBIDDEN"));
      const dsInput = {
        name: "Sales",
        connectionId: a.id,
        schema: "main",
        table: "sales",
        columns: ["amount", "tenant_id"],
      };
      const ds = await agent.createDataset(dsInput);
      const privateDs = await admin.createDataset({
        ...dsInput,
        connectionId: b.id,
      });
      await assert.rejects(
        agent.createDataset({ ...dsInput, connectionId: b.id }),
        denied("RESOURCE_FORBIDDEN"),
      );
      await assert.rejects(
        agent.updateDataset(
          ds.id,
          { ...dsInput, connectionId: b.id },
          {
            expectedVersion: (await agent.getAssetRevision("dataset", ds.id))
              .version,
          },
        ),
        denied("RESOURCE_FORBIDDEN"),
      );
      assert.deepEqual(
        (await agent.listDatasets()).map((d) => d.id),
        [ds.id],
      );
      await assert.rejects(
        agent.query({ datasetId: privateDs.id }),
        denied("RESOURCE_FORBIDDEN"),
      );
      const query = {
        datasetId: ds.id,
        metrics: [{ field: "amount", op: "sum" as const, as: "total" }],
      };
      assert.equal((await agent.query(query)).rows[0].total, 141);
      const definition = {
        title: "Allowed",
        charts: [
          { id: "total", title: "Total", type: "metric" as const, query },
        ],
      };
      const dash = await agent.createDashboard(definition);
      const privateDash = await admin.createDashboard({
        ...definition,
        title: "Private",
        charts: [
          ...definition.charts,
          {
            ...definition.charts[0],
            id: "hidden",
            query: { ...query, datasetId: privateDs.id },
          },
        ],
      });
      assert.deepEqual(
        (await agent.listDashboards()).map((d) => d.id),
        [dash.id],
      );
      await assert.rejects(
        agent.getDashboard(privateDash.id),
        denied("RESOURCE_FORBIDDEN"),
      );
      await assert.rejects(
        agent.deleteDashboard(privateDash.id),
        denied("RESOURCE_FORBIDDEN"),
      );
      await assert.rejects(
        agent.createDashboard({ ...definition, charts: privateDash.charts }),
        denied("RESOURCE_FORBIDDEN"),
      );
      await assert.rejects(
        agent.createEmbed(privateDash.id, {
          allowedOrigins: ["http://localhost:4173"],
        }),
        denied("RESOURCE_FORBIDDEN"),
      );
      const viewerGrant = await admin.createServiceCredential({
        ...input,
        scopes: ["dashboards:read"],
      });
      const viewer = createClient({ baseUrl, token: viewerGrant.token });
      await viewer.getDashboard(dash.id);
      await assert.rejects(
        viewer.queryChart(dash.id, "total"),
        denied("INSUFFICIENT_SCOPE"),
      );
      await assert.rejects(
        viewer.updateDashboard(dash.id, definition, {
          expectedVersion: (await viewer.getAssetRevision("dashboard", dash.id))
            .version,
        }),
        denied("INSUFFICIENT_SCOPE"),
      );
      const embed = await agent.createEmbed(dash.id, {
        allowedOrigins: ["http://localhost:4173"],
        rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
      });
      const embedded = createClient({
        baseUrl,
        token: embed.token,
        fetch: (url, init) =>
          fetch(url, {
            ...init,
            headers: {
              ...Object.fromEntries(new Headers(init?.headers)),
              Origin: "http://localhost:4173",
            },
          }),
      });
      assert.equal(
        (await embedded.queryChart(dash.id, "total")).rows[0].total,
        42,
      );
      const snapshot = await readMetadataSnapshot(config.dataDir);
      assert.ok(snapshot.serviceCredentials?.[0].tokenHash);
      assert.equal(JSON.stringify(snapshot).includes(issued.token), false);
      assert.equal(
        JSON.stringify(await admin.listServiceCredentials()).includes(
          "tokenHash",
        ),
        false,
      );
      const inputFile = join(dir, "grant.json"),
        outputFile = join(dir, "token.json");
      await writeFile(inputFile, JSON.stringify(input));
      const env = {
        ...process.env,
        FLASHBOARD_URL: baseUrl,
        FLASHBOARD_TOKEN: config.adminToken,
      };
      const cli = await execute(
        process.execPath,
        [
          "packages/cli/dist/index.js",
          "credentials",
          "create",
          inputFile,
          outputFile,
        ],
        { env },
      );
      const privateOutput = JSON.parse(await readFile(outputFile, "utf8"));
      assert.equal(JSON.parse(cli.stdout).tokenSaved, true);
      assert.equal(cli.stdout.includes(privateOutput.token), false);
      assert.equal(cli.stderr, "");
      assert.equal((await stat(outputFile)).mode & 0o777, 0o600);
      const count = (await admin.listServiceCredentials()).length;
      await assert.rejects(
        execute(
          process.execPath,
          [
            "packages/cli/dist/index.js",
            "credentials",
            "create",
            inputFile,
            outputFile,
          ],
          { env },
        ),
      );
      assert.equal((await admin.listServiceCredentials()).length, count);
      await stop();
      server = await createServer(config);
      baseUrl = await start();
      admin = createClient({ baseUrl, token: config.adminToken });
      agent = createClient({ baseUrl, token: issued.token });
      assert.equal((await agent.query(query)).rows[0].total, 141);
      // The server authenticates before it awaits the remainder of this body.
      const accepted = new Promise<void>((resolve) =>
        server.once("request", () => resolve()),
      );
      let finishBody!: () => void;
      const pendingEmbed = new Promise<number>((resolve, reject) => {
        const req = request(
          baseUrl + `/api/dashboards/${dash.id}/embed`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${issued.token}`,
              "Content-Type": "application/json",
            },
          },
          (res) => {
            res.resume();
            res.once("end", () => resolve(res.statusCode!));
          },
        );
        req.once("error", reject);
        req.write('{"allowedOrigins":');
        finishBody = () => req.end('["http://localhost:4173"]}');
      });
      await accepted;
      await admin.revokeServiceCredential(issued.credential.id);
      finishBody();
      assert.equal(await pendingEmbed, 401);
      await assert.rejects(agent.query(query), denied("UNAUTHORIZED"));
      await stop();
      server = await createServer(config);
      baseUrl = await start();
      await assert.rejects(
        createClient({ baseUrl, token: issued.token }).listConnections(),
        denied("UNAUTHORIZED"),
      );
    } finally {
      if (server.listening) await stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

test("credential expiry and unknown routes fail closed; historical envelopes cannot smuggle grants", () => {
  const { record, token } = issueServiceCredential({
    name: "test",
    scopes: ["datasets:read"],
    connectionIds: "*",
    expiresIn: 60,
  });
  const state = {
    schemaVersion: 26 as const,
    connections: [],
    datasets: [],
    dashboards: [],
    serviceCredentials: [record],
  };
  assert.equal(authenticateService(token, state).id, record.id);
  assert.throws(() => authenticateService(token + "x", state));
  record.expiresAt = new Date(0).toISOString();
  assert.throws(() => authenticateService(token, state));
  assert.equal(
    requiredServiceScopes("GET", "/api/future-admin-route"),
    undefined,
  );
  assert.throws(() => parseMetadata({ ...state, schemaVersion: 2 }));
  assert.equal(
    parseMetadata({
      schemaVersion: 2,
      connections: [],
      datasets: [],
      dashboards: [],
    }).schemaVersion,
    26,
  );
});

test("revocation during catalog discovery prevents the pending dataset write", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fb-service-revoke-"));
  let entered!: () => void, release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const server = await createServer(
    {
      dataDir: dir,
      metadataBackend: "sqlite",
      adminToken: "synthetic-bootstrap-token-revoke",
      tokenSecret: "synthetic-signing-token-revoke-long",
      connectionKey: Buffer.alloc(32).toString("base64"),
    },
    {
      executor: {
        validateConnection() {},
        validateQuery() {},
        async test() {},
        async catalog() {
          entered();
          await gate;
          return {
            tables: [
              {
                schema: "main",
                name: "sales",
                columns: [{ name: "amount", type: "integer" }],
              },
            ],
          };
        },
        async execute() {
          throw new Error("Not expected");
        },
      },
    },
  );
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const admin = createClient({
      baseUrl,
      token: "synthetic-bootstrap-token-revoke",
    });
    const source = await admin.createConnection({
      name: "Fixture",
      connectionString: "fixture://synthetic",
    });
    const grant = await admin.createServiceCredential({
      name: "Builder",
      scopes: ["datasets:write"],
      connectionIds: [source.id],
      expiresIn: 60,
    });
    const agent = createClient({ baseUrl, token: grant.token });
    const pending = agent.createDataset({
      name: "Sales",
      connectionId: source.id,
      schema: "main",
      table: "sales",
      columns: ["amount"],
    });
    const rejected = assert.rejects(pending, denied("UNAUTHORIZED"));
    await waiting;
    await admin.revokeServiceCredential(grant.credential.id);
    release();
    await rejected;
    assert.equal((await admin.listDatasets()).length, 0);
  } finally {
    release();
    server.close();
    await once(server, "close");
    await rm(dir, { recursive: true, force: true });
  }
});
