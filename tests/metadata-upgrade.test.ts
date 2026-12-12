import { embedSignature } from "../apps/server/src/embed-signing.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  rm,
  access,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { AddressInfo } from "node:net";
import { createServer } from "../apps/server/src/index.js";
import {
  metadataVersion,
  parseMetadata,
  CURRENT_METADATA_VERSION,
} from "../apps/server/src/metadata.js";
import { createClient } from "@flash_board/client";
const run = promisify(execFile);
const script = resolve("scripts/metadata.mjs");
const empty = { connections: [], datasets: [], dashboards: [] };

test("metadata versions are explicit, pure and fail closed for unknown envelopes", () => {
  assert.equal(CURRENT_METADATA_VERSION, 26);
  assert.equal(metadataVersion(empty), 0);
  assert.equal(parseMetadata({ ...empty, schemaVersion: 1 }).schemaVersion, 26);
  assert.equal(parseMetadata(empty).schemaVersion, 26);
  assert.ok(!Object.hasOwn(empty, "schemaVersion"));
  for (const version of [
    0,
    CURRENT_METADATA_VERSION + 1,
    -1,
    null,
    undefined,
    "1",
    "private-version-value",
  ])
    assert.throws(
      () => parseMetadata({ ...empty, schemaVersion: version }),
      (error) => !String(error).includes("private-version-value"),
    );
  for (const value of [null, [], "secret", 1])
    assert.throws(() => metadataVersion(value));
});

test("offline inspection and copy upgrade reject unsupported metadata and invalid invocations without touching destinations", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-version-"));
  const source = join(dir, "source");
  await mkdir(source);
  const key = randomBytes(32).toString("base64");
  const env = { ...process.env, CONNECTION_KEY: key };
  const failed = async (args: string[], code: string) => {
    await assert.rejects(
      run(process.execPath, [script, ...args], { env }),
      (error: unknown) => {
        const output = (error as { stderr: string }).stderr;
        assert.equal(JSON.parse(output).error.code, code);
        assert.ok(
          !output.includes(key) && !output.includes("private-version-value"),
        );
        return true;
      },
    );
  };
  try {
    const destination = join(dir, "destination");
    for (const schemaVersion of [
      CURRENT_METADATA_VERSION + 1,
      "private-version-value",
    ]) {
      const original = JSON.stringify({ ...empty, schemaVersion });
      await writeFile(join(source, "metadata.json"), original);
      await failed(["upgrade", source, destination], "UNSUPPORTED_METADATA");
      assert.equal(
        await readFile(join(source, "metadata.json"), "utf8"),
        original,
      );
      await assert.rejects(access(destination));
      await assert.rejects(access(join(source, ".writer-lock")));
    }
    await writeFile(
      join(source, "metadata.json"),
      JSON.stringify({ ...empty, schemaVersion: 1 }),
    );
    const current = JSON.parse(
      (
        await run(process.execPath, [script, "inspect", source], {
          env: { ...env, CONNECTION_KEY: "" },
        })
      ).stdout,
    );
    assert.equal(current.formatChangeRequired, true);
    assert.equal(current.credentialsVerified, false);
    const versionOneCopy = join(dir, "v1-copy");
    const copied = JSON.parse(
      (
        await run(
          process.execPath,
          [script, "upgrade", source, versionOneCopy],
          { env },
        )
      ).stdout,
    );
    assert.equal(copied.sourceVersion, 1);
    assert.equal(copied.targetVersion, 26);
    assert.equal(copied.formatChangeRequired, true);
    assert.equal(
      JSON.parse(await readFile(join(source, "metadata.json"), "utf8"))
        .schemaVersion,
      1,
    );
    assert.deepEqual(
      JSON.parse(await readFile(join(versionOneCopy, "metadata.json"), "utf8")),
      { ...empty, schemaVersion: 26 },
    );

    await failed(["inspect", source, "--unknown"], "INVALID_ARGUMENTS");
    await failed(
      ["upgrade", source, destination, "unexpected"],
      "INVALID_ARGUMENTS",
    );
    await writeFile(
      join(source, "metadata.json"),
      JSON.stringify({ ...empty, datasets: [{ id: "dangling" }] }),
    );
    await failed(["upgrade", source, destination], "INVALID_METADATA");
    await assert.rejects(access(destination));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const uri = process.env.TEST_DATABASE_URL;
test(
  "real PostgreSQL copy upgrade preserves credentials, revisions, signed embeds and rollback source",
  { skip: !uri },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "flashboard-upgrade-"));
    const source = join(dir, "source"),
      target = join(dir, "upgraded");
    const config = {
      dataDir: source,
      adminToken: randomBytes(32).toString("hex"),
      tokenSecret: randomBytes(32).toString("hex"),
      connectionKey: randomBytes(32).toString("base64"),
      publicAppUrl: "http://localhost:4173",
      port: 0,
    };
    const env = { ...process.env, CONNECTION_KEY: config.connectionKey };
    let server = await createServer(config);
    const start = async () => {
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      return {
        baseUrl,
        client: createClient({ baseUrl, token: config.adminToken }),
      };
    };
    const fail = (code: string) => (error: unknown) => {
      const text = (error as { stderr: string }).stderr;
      assert.equal(JSON.parse(text).error.code, code);
      assert.ok(!text.includes(config.connectionKey) && !text.includes(uri!));
      return true;
    };
    try {
      let { client } = await start();
      const connection = await client.createConnection({
        name: "Fixture",
        connectionString: uri!,
      });
      const dataset = await client.createDataset({
        name: "Sales",
        connectionId: connection.id,
        schema: "public",
        table: "sales",
        columns: ["country", "revenue", "tenant_id"],
      });
      const dashboard = await client.createDashboard({
        title: "Preserved",
        charts: [
          {
            id: "total",
            title: "Revenue",
            type: "metric",
            query: {
              datasetId: dataset.id,
              metrics: [{ field: "revenue", op: "sum", as: "revenue" }],
            },
          },
        ],
      });
      const session = await client.createEmbed(dashboard.id, {
        allowedOrigins: [config.publicAppUrl],
        rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
      });
      await assert.rejects(
        run(process.execPath, [script, "inspect", source], { env }),
        fail("SOURCE_UNAVAILABLE"),
      );
      await new Promise<void>((r) => server.close(() => r()));
      const legacy = JSON.parse(
        await readFile(join(source, "metadata.json"), "utf8"),
      );
      // Model a genuine pre-registry capability and envelope, not a downgraded v26 record.
      const legacyClaims = JSON.parse(
        Buffer.from(session.token.split(".")[0]!, "base64url").toString(),
      );
      delete legacyClaims.sessionId;
      const payload = Buffer.from(JSON.stringify(legacyClaims)).toString(
        "base64url",
      );
      session.token =
        payload + "." + embedSignature(payload, config.tokenSecret);
      delete legacy.embedSessions;
      delete legacy.schemaVersion;
      delete legacy.audit;
      delete legacy.assetRevisions;
      delete legacy.assetHistory;
      const original = JSON.stringify(legacy, null, 2) + "\n";
      await writeFile(join(source, "metadata.json"), original);
      const inspection = JSON.parse(
        (
          await run(
            process.execPath,
            [script, "inspect", source, "--verify-key"],
            { env },
          )
        ).stdout,
      );
      assert.deepEqual(inspection.counts, {
        connections: 1,
        datasets: 1,
        dashboards: 1,
      });
      assert.equal(inspection.sourceVersion, 0);
      assert.equal(inspection.credentialsVerified, true);
      await assert.rejects(
        run(process.execPath, [script, "upgrade", source, target], {
          env: { ...env, CONNECTION_KEY: randomBytes(32).toString("base64") },
        }),
        fail("CREDENTIAL_VERIFICATION_FAILED"),
      );
      await assert.rejects(access(target));
      const output = (
        await run(process.execPath, [script, "upgrade", source, target], {
          env,
        })
      ).stdout;
      const result = JSON.parse(output);
      assert.equal(result.sourceSha256, inspection.sourceSha256);
      assert.equal(result.upgradedCopyCreated, true);
      assert.equal(result.targetVersion, 26);
      assert.ok(
        !output.includes(uri!) && !output.includes(config.connectionKey),
      );
      assert.equal(
        await readFile(join(source, "metadata.json"), "utf8"),
        original,
      );
      const upgraded = JSON.parse(
        await readFile(join(target, "metadata.json"), "utf8"),
      );
      assert.deepEqual(upgraded, { ...legacy, schemaVersion: 26 });
      assert.equal((await stat(target)).mode & 0o777, 0o700);
      assert.equal(
        (await stat(join(target, "metadata.json"))).mode & 0o777,
        0o600,
      );
      await assert.rejects(
        run(process.execPath, [script, "upgrade", source, target], { env }),
        fail("TARGET_EXISTS"),
      );
      for (const dataDir of [target, source]) {
        server = await createServer({ ...config, dataDir });
        const running = await start();
        client = running.client;
        assert.equal(
          (await client.getDashboard(dashboard.id)).updatedAt,
          dashboard.updatedAt,
        );
        const viewer = createClient({
          baseUrl: running.baseUrl,
          token: session.token,
          fetch: (url, init) => {
            const headers = new Headers(init?.headers);
            headers.set("Origin", config.publicAppUrl);
            return fetch(url, { ...init, headers });
          },
        });
        assert.equal(
          Number(
            (await viewer.queryChart(dashboard.id, "total")).rows[0].revenue,
          ),
          5400,
        );
        await new Promise<void>((r) => server.close(() => r()));
      }
      // Restarted queries now append audit events; source assets remain intact.
      const {
        schemaVersion: resumedVersion,
        audit: resumedAudit,
        ...resumedAssets
      } = JSON.parse(await readFile(join(source, "metadata.json"), "utf8"));
      assert.equal(resumedVersion, 26);
      assert.deepEqual(resumedAssets, legacy);
      assert.equal(
        resumedAudit.events.filter(
          (e: { action: string }) => e.action === "query.execute",
        ).length,
        2,
      );
    } finally {
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
      await rm(dir, { recursive: true, force: true });
    }
  },
);
