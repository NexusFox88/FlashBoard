import test from "node:test";
import Database from "better-sqlite3";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { createClient } from "@flash_board/client";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { readFile, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { releaseFixture } from "./project-release-fixture.mjs";
const denied = (code) => (e) => JSON.parse(e.stderr).error.code === code;
async function state(f) {
  const result = [];
  for (const [kind, id] of [
    ["dataset", f.ds.id],
    ["semanticView", f.view.id],
    ...f.boards.map((b) => ["dashboard", b.id]),
  ]) {
    const { version } = await f.admin.getAssetRevision(kind, id);
    const { definition } = await f.admin.getAssetSnapshot(kind, id, version);
    const { createdAt, updatedAt, ...value } = definition;
    result.push({ version, value });
  }
  return result;
}
async function denyCommit(f, backend, action) {
  if (backend === "sqlite") {
    const store = new Database(join(f.dataDir, "metadata.sqlite"));
    store.exec(
      "CREATE TRIGGER fail_project BEFORE UPDATE ON metadata_state BEGIN SELECT RAISE(ABORT, 'interrupted'); END",
    );
    try {
      await action();
    } finally {
      store.exec("DROP TRIGGER fail_project");
      store.close();
    }
  } else {
    // Fail only the atomic replacement of this fixture's metadata, after validation.
    const rename = fs.rename;
    let intercepted = false;
    fs.rename = async (from, to) => {
      if (
        to === join(f.dataDir, "metadata.json") &&
        JSON.parse(await readFile(from, "utf8")).releases?.length
      ) {
        intercepted = true;
        throw new Error("Interrupted before metadata replacement");
      }
      return rename(from, to);
    };
    syncBuiltinESMExports();
    try {
      await action();
      assert.equal(intercepted, true);
    } finally {
      fs.rename = rename;
      syncBuiltinESMExports();
    }
  }
}
for (const backend of ["json", "sqlite"])
  test(
    "G09: " +
      backend +
      " test-only preview and reviewed four-asset publish, retry and rollback",
    { skip: !process.env.SQL_PYTHON },
    async (t) => {
      const f = await releaseFixture(backend);
      t.after(f.dispose);
      const { editor, publisher, cli, admin, boards, viewer, policy } = f;
      const id = boards[0].id;
      const live = await admin.createEmbed(id, policy);
      const value = async (s) =>
        Number((await viewer(s.token).queryChart(id, "total")).rows[0].revenue);
      assert.equal(await value(live), 150);
      const receipt = await f.preview(),
        session = await f.session();
      assert.equal(await value(session), 240);
      assert.equal(await value(live), 150);
      assert.equal(
        (await stat(join(f.dir, "session.json"))).mode & 0o777,
        0o600,
      );
      const report =
        JSON.stringify(receipt) +
        (await readFile(join(f.dir, "review.json"), "utf8"));
      for (const s of [
        session.token,
        session.url,
        editor.token,
        "alpha",
        "SELECT",
        "99999",
      ])
        assert.ok(!report.includes(s));
      const apply = ["apply", "test", "review.json", receipt.sha256];
      await assert.rejects(
        cli(editor.token, apply),
        denied("INSUFFICIENT_SCOPE"),
      );
      await assert.rejects(
        cli(publisher.token, [...apply.slice(0, 3), "f".repeat(64)]),
        denied("REVIEW_MISMATCH"),
      );
      const sql = f.local("dataset.sales.sql"),
        prior = await readFile(sql, "utf8");
      await writeFile(sql, prior + " ");
      await assert.rejects(
        cli(publisher.token, apply),
        denied("PROJECT_CHANGED"),
      );
      await writeFile(sql, prior);
      assert.equal((await admin.listReleases()).length, 0);
      const before = await state(f);
      await denyCommit(f, backend, () =>
        assert.rejects(
          cli(publisher.token, apply),
          denied("METADATA_WRITE_FAILED"),
        ),
      );
      assert.deepEqual(await state(f), before);
      assert.equal((await admin.listReleases()).length, 0);
      const lost = join(f.dir, "disconnect.mjs");
      await writeFile(
        lost,
        `const send=globalThis.fetch; globalThis.fetch=async (url,options)=>{
        const response=await send(url,options);
        if(String(url).endsWith("/publish")&&response.ok){await response.arrayBuffer();throw new TypeError("lost response");}
        return response;
      };`,
      );
      await assert.rejects(
        cli(publisher.token, apply, {
          NODE_OPTIONS: "--import=" + pathToFileURL(lost).href,
        }),
      );
      assert.equal((await admin.listReleases()).length, 1);
      const published = await state(f);
      for (const [i, record] of published.entries()) {
        assert.ok(record.version > before[i].version);
        assert.notDeepEqual(record.value, before[i].value);
      }
      assert.equal((await cli(publisher.token, apply)).status, "unchanged");
      assert.equal((await admin.listReleases()).length, 1);
      assert.equal((await admin.listDrafts()).length, 1);
      assert.deepEqual(await state(f), published);
      await assert.rejects(value(session));
      await assert.rejects(value(live));
      const current = await admin.createEmbed(id, policy);
      assert.equal(await value(current), 240);
      // Recovery remains available if the application checkout is gone.
      await fs.rename(join(f.dir, "analytics"), join(f.dir, "unavailable"));
      const rolled = await cli(publisher.token, [
        "rollback",
        ...apply.slice(1),
      ]);
      assert.equal(rolled.status, "rolledBack");
      await assert.rejects(value(current));
      assert.equal(await value(await admin.createEmbed(id, policy)), 150);
      const restored = await state(f);
      for (const [i, record] of restored.entries()) {
        assert.ok(record.version > published[i].version);
        assert.deepEqual(record.value, before[i].value);
      }
      assert.equal(
        (await cli(publisher.token, ["rollback", ...apply.slice(1)])).status,
        "unchanged",
      );
      await fs.rename(join(f.dir, "unavailable"), join(f.dir, "analytics"));
      await assert.rejects(
        cli(publisher.token, apply),
        denied("RELEASE_ROLLED_BACK"),
      );
      assert.equal((await admin.listReleases()).length, 2);
    },
  );
for (const kind of [
  "asset",
  "dependency",
  "connection",
  "draft",
  "new-dependent",
])
  test(
    "G09: review expires after " + kind + " change",
    { skip: !process.env.SQL_PYTHON },
    async (t) => {
      const f = await releaseFixture();
      t.after(f.dispose);
      const { cli, editor, publisher, admin, boards, conn, view, ds } = f;
      // Change only one view. Both dashboards and the SQL source are dependencies.
      await cli(editor.token, ["pull", "test", "clean"]);
      for (const file of [
        "dashboard.one.json",
        "dashboard.two.json",
        "dataset.sales.sql",
      ])
        await fs.copyFile(join(f.dir, "clean", file), f.local(file));
      const review = await f.preview();
      const draft = await admin.getDraft(review.draftId);
      assert.equal(draft.input.assets.length, 1);
      const apply = ["apply", "test", "review.json", review.sha256];
      const { id, createdAt, updatedAt, ...board } = boards[1];
      let code = "REMOTE_CHANGED";
      switch (kind) {
        case "asset": {
          const { id, ...input } = view;
          await admin.updateSemanticView(
            id,
            { ...input, description: "Another author" },
            { expectedVersion: 1 },
          );
          break;
        }
        case "dependency":
          await admin.updateDashboard(
            id,
            { ...board, title: "Revised" },
            { expectedVersion: 1 },
          );
          break;
        case "new-dependent": {
          await admin.createDashboard({ ...board, title: "Another dashboard" });
          await assert.rejects(
            admin.publishDraft(draft.id, {
              expectedVersion: draft.version,
              validation: { [ds.id]: { identity: { tenant: "alpha" } } },
            }),
            (e) => e.code === "RELEASE_GRAPH_CHANGED",
          );
          break;
        }
        case "connection":
          await admin.updateConnection(conn.id, {
            connectionString: f.connectionString,
            sqlValidation: { [ds.id]: { identity: { tenant: "alpha" } } },
          });
          code = "CONNECTION_CHANGED";
          break;
        case "draft":
          await admin.updateDraft(
            draft.id,
            { ...draft.input, name: "Other edits" },
            draft.version,
          );
          code = "DRAFT_CHANGED";
          break;
      }
      const before = await state(f);
      await assert.rejects(cli(publisher.token, apply), (e) => {
        const { error } = JSON.parse(e.stderr);
        assert.equal(error.code, code);
        assert.ok(error.details.resource || error.details.file);
        assert.match(
          error.message + " " + error.details.hint,
          /review|pull|preview/i,
        );
        return true;
      });
      assert.deepEqual(await state(f), before);
      assert.equal((await admin.listReleases()).length, 0);
    },
  );
test(
  "G09: project preview is denied to other credentials, dashboards and caller-supplied policies",
  { skip: !process.env.SQL_PYTHON },
  async (t) => {
    const f = await releaseFixture();
    t.after(f.dispose);
    const { draftId } = await f.preview();
    const opts = { expectedVersion: 1, dashboardId: f.boards[0].id };
    const editor = createClient({ baseUrl: f.baseUrl, token: f.editor.token });
    const other = createClient({
      baseUrl: f.baseUrl,
      token: (await f.grant("releases:write")).token,
    });
    await assert.rejects(
      other.createProjectPreview(draftId, opts),
      (e) => e.code === "PREVIEW_NOT_ALLOWED",
    );
    await assert.rejects(
      editor.createProjectPreview(draftId, {
        ...opts,
        dashboardId: f.boards[1].id,
      }),
      (e) => e.code === "PREVIEW_NOT_ALLOWED",
    );
    await assert.rejects(
      editor.createProjectPreview(draftId, {
        ...opts,
        policy: { ...f.policy, rowFilters: [] },
      }),
      (e) => e.code === "VALIDATION_ERROR",
    );
    await assert.rejects(
      editor.createDraftEmbed(draftId, { ...opts, policy: f.policy }),
      (e) => e.code === "INSUFFICIENT_SCOPE",
    );
    await assert.rejects(
      editor.createEmbed(opts.dashboardId, f.policy),
      (e) => e.code === "INSUFFICIENT_SCOPE",
    );
    await assert.rejects(f.preview(), denied("OUTPUT_UNAVAILABLE"));
    await assert.rejects(
      f.cli(f.editor.token, [
        "preview",
        "test",
        "dashboard.one",
        "other.json",
        "analytics/private.json",
      ]),
      denied("OUTPUT_UNAVAILABLE"),
    );
    assert.equal((await f.admin.listDrafts()).length, 1);
  },
);
