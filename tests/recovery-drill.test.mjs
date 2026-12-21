import { test } from "node:test";
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readMetadataSnapshot } from "../apps/server/dist/metadata-snapshot.js";
import { releaseFixture } from "./project-release-fixture.mjs";
import { exerciseRecovery } from "./g11/recovery.mjs";

const run = promisify(execFile);
for (const backend of ["json", "sqlite"])
  test(
    "G11: offline recovery, reauthorization and release rollback with " +
      backend,
    { skip: !process.env.SQL_PYTHON, timeout: 600000 },
    async () => exerciseRecovery(backend),
  );

for (const backend of ["json", "sqlite"])
  test(
    "G11: restoring a snapshot cannot revive a logged-out session during signing-key overlap with " +
      backend,
    { skip: !process.env.SQL_PYTHON },
    async (t) => {
      const f = await releaseFixture(backend);
      t.after(f.dispose);
      const id = f.boards[0].id;
      const old = await f.admin.createEmbed(id, {
        ...f.policy,
        accessKey: "fixture-login",
      });
      const query = () => f.viewer(old.token).queryChart(id, "total");
      assert.equal(Number((await query()).rows[0].revenue), 150);
      const backup = join(f.dir, "before-logout.json"),
        restored = join(f.dir, "restored");
      const cmd = (script, ...args) =>
        run(
          process.execPath,
          [resolve("scripts/" + script + ".mjs"), ...args],
          { env: { PATH: process.env.PATH, CONNECTION_KEY: f.connectionKey } },
        );
      await f.close();
      await cmd("backup", "create", f.dataDir, backup);
      await f.restartFrom(f.dataDir);
      assert.equal(
        (await f.admin.revokeEmbedSessions(id, { sessionId: old.sessionId }))
          .revoked,
        1,
      );
      await assert.rejects(query(), { status: 403 });
      await f.close();
      const source = await readMetadataSnapshot(f.dataDir);
      const report = JSON.parse(
        (await cmd("backup", "restore", backup, restored)).stdout,
      );
      const dataDir =
        backend === "sqlite" ? join(f.dir, "recovered") : restored;
      if (backend === "sqlite")
        await cmd("metadata", "migrate-sqlite", restored, dataDir);
      // Deliberately keep the old verifier in this negative control only.
      await f.restartFrom(dataDir, true);
      await assert.rejects(query(), { status: 403 });
      assert.equal(report.discardedEmbedSessions, 1);
      assert.ok(!JSON.stringify(report).includes(old.sessionId));
      const fresh = await f.admin.createEmbed(id, f.policy);
      assert.equal(
        Number(
          (await f.viewer(fresh.token).queryChart(id, "total")).rows[0].revenue,
        ),
        150,
      );
      await assert.rejects(query(), { status: 403 });
      assert.deepEqual(await readMetadataSnapshot(f.dataDir), source);
    },
  );
