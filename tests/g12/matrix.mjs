import assert from "node:assert/strict";
import { join } from "node:path";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import Database from "better-sqlite3";
import { fixture, hash } from "../../examples/metric-review/fixture.mjs";
import { verify } from "../../examples/metric-review/verify.mjs";
import { interfaces } from "./interfaces.mjs";

export async function matrix() {
  const f = await fixture(),
    denials = [],
    faults = {};
  let pub, self;
  try {
    pub = await interfaces(f);
    self = await interfaces(f, f.combined);
    const count = async () => (await f.admin.listReleases()).length;
    async function reject(draft, code, driver = pub) {
      const row = {};
      for (const name of ["cli", "mcp", "api"]) {
        await assert.rejects(driver.call(name, draft), (error) => {
          row[name] = error.code;
          assert.equal(error.code, code);
          return true;
        });
        assert.equal(await count(), 0);
      }
      denials.push(row);
    }
    const options = { expectedVersion: 1 };
    const check = (d) => f.verifier.api.checkDraft(d.id, options);
    const review = async (d, ttl = 300000) => {
      const { binding } = await check(d);
      const decision = {
        ...options,
        binding,
        passed: true,
        expiresAt: new Date(Date.now() + ttl).toISOString(),
      };
      await f.verifier.api.reviewDraft(d.id, decision);
      return decision;
    };
    for (const field of ["repeated", "pending", "beta_error", "net"]) {
      if (field === "net")
        await f.set("policy", {
          ...f.policy,
          support: { ...f.policy.support, exportCsv: true },
        });
      const d = await f.create(field);
      const result = await verify(f, d);
      assert.equal(result.passed, false);
      if (field === "net")
        assert.ok(
          result.failures.some((m) =>
            m.includes("support/csv/draft/unexpected access"),
          ),
        );
      else
        assert.ok(
          result.failures.some((m) => m.includes("summary/draft/amount")),
        );
      if (field === "beta_error") assert.equal(result.amounts.beta[1], 455);
      await assert.rejects(pub.call("api", d), { code: "REVIEW_FAILED" });
      faults[field === "net" ? "supportExport" : field] = {
        amounts: result.amounts,
        failures: result.failures,
      };
    }
    await f.set("policy", f.policy);
    const d = await f.create("net");
    await reject(d, "REVIEW_REQUIRED");
    const { binding } = await check(d);
    await f.verifier.api.reviewDraft(d.id, {
      ...options,
      binding,
      passed: false,
      expiresAt: new Date(Date.now() + 50000).toISOString(),
    });
    await reject(d, "REVIEW_FAILED");
    await review(d, 1500);
    await wait(1550);
    await reject(d, "REVIEW_EXPIRED");
    await review(d);
    for (const [name, old, code] of [
      ["environment", f.profile, "ENVIRONMENT"],
      ["policy", f.policy, "POLICY"],
      ["suite", f.suite, "SUITE"],
    ]) {
      const changed =
        name === "environment"
          ? { ...old, environment: "staging" }
          : name === "suite"
            ? { ...old, status: "pending" }
            : { ...old, support: { ...old.support, details: true } };
      await f.set(name, changed);
      await reject(d, "REVIEW_" + code + "_CHANGED");
      await f.set(name, old);
    }
    const original = await readFile(f.file);
    await chmod(f.file, 0o600);
    const db = new Database(f.file);
    db.exec("UPDATE refunds SET amount=1 WHERE state='settled'");
    db.close();
    await chmod(f.file, 0o444);
    await reject(d, "REVIEW_SNAPSHOT_UNPROVEN");
    await f.set("environment", {
      ...f.profile,
      sources: { [f.connection.id]: hash(await readFile(f.file)) },
    });
    await reject(d, "REVIEW_SNAPSHOT_CHANGED");
    await chmod(f.file, 0o600);
    await writeFile(f.file, original);
    await chmod(f.file, 0o444);
    await f.set("environment", f.profile);
    const own = await f.combined.api.createDraft(await f.proposal("net"));
    await assert.rejects(
      f.combined.api.reviewDraft(own.id, {
        ...options,
        binding: (await check(own)).binding,
        passed: true,
        expiresAt: new Date(Date.now() + 30000).toISOString(),
      }),
      { code: "REVIEW_VERIFIER_REQUIRED" },
    );
    await reject(own, "REVIEW_SEPARATION_REQUIRED", self);
    const updated = await f.author.api.updateDraft(
      d.id,
      await f.proposal("pending"),
      d.version,
    );
    await reject(updated, "REVIEW_DRAFT_CHANGED");
    const changed = await f.create("net");
    await review(changed);
    // An emergency revocation changes a pinned dashboard revision, never source data.
    await f.admin.revokeEmbeds(f.board.id);
    await reject(changed, "REVISION_CONFLICT");
    assert.equal(denials.length, 11);
    const before = await f.admin.getDashboard(f.board.id);
    const { currentVersion } = await f.admin.listAssetHistory(
      "dashboard",
      f.board.id,
    );
    for (const mutation of [
      () =>
        f.admin.updateDashboard(
          f.board.id,
          { title: "Unreviewed", charts: before.charts },
          { expectedVersion: currentVersion },
        ),
      () => f.admin.deleteDashboard(f.board.id),
      () =>
        f.admin.restoreAssetVersion("dashboard", f.board.id, 1, {
          expectedVersion: currentVersion,
        }),
    ]) {
      await assert.rejects(mutation(), { code: "PROTECTED_ASSET" });
      assert.deepEqual(await f.admin.getDashboard(f.board.id), before);
    }
    assert.equal(await count(), 0);
    const a = await f.create("net"),
      b = await f.create("net");
    for (const item of [a, b])
      assert.equal((await verify(f, item)).passed, true);
    const race = await Promise.allSettled(
      [a, b].map((item) => pub.call("api", item)),
    );
    const won = race.filter((x) => x.status === "fulfilled"),
      lost = race.filter((x) => x.status === "rejected");
    assert.equal(won.length, 1);
    assert.equal(lost.length, 1);
    assert.ok(
      ["REVISION_CONFLICT", "RELEASE_GRAPH_CHANGED"].includes(
        lost[0].reason.code,
      ),
    );
    assert.equal(await count(), 1);
    assert.equal(
      (await f.admin.getSemanticView(f.model.id)).metrics[0].field,
      "net",
    );
    assert.equal(
      (await f.admin.listAssetHistory("semanticView", f.model.id))
        .currentVersion,
      2,
    );
    await pub.call("api", won[0].value, true);
    assert.equal(
      (await f.admin.getSemanticView(f.model.id)).metrics[0].field,
      "gross",
    );
    const revoked = await f.create("net");
    await review(revoked);
    await f.admin.revokeServiceCredential(f.verifier.id);
    await assert.rejects(pub.call("api", revoked), {
      code: "REVIEW_VERIFIER_INACTIVE",
    });
    assert.equal(await count(), 2);
    return {
      revokedVerifierBlocked: true,
      faults,
      denials,
      releasesAfterDenials: 0,
      blockedDirectWrites: ["update", "delete", "restore"],
      concurrent: { commits: won.length, conflict: lost[0].reason.code },
    };
  } finally {
    await self?.close();
    await pub?.close();
    await f.dispose();
  }
}
