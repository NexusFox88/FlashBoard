import assert from "node:assert/strict";
import { fixture } from "../../examples/metric-review/fixture.mjs";
import { verify } from "../../examples/metric-review/verify.mjs";
import { interfaces } from "./interfaces.mjs";
import { openHost } from "./browser.mjs";

// This adapter never gives the author a verifier or publishing credential.
export async function cycle(agent) {
  const f = await fixture(),
    history = [];
  let io, host, report;
  try {
    io = await interfaces(f);
    host = await openHost(f);
    const old = [1200, 460],
      net = [1130, 460];
    const stale = async (readers) => {
      for (const read of readers) await assert.rejects(read(), { status: 403 });
    };
    const action = async (channel) => {
      let d, release, readers, preview;
      return async (command, field) => {
        if (command === "propose") {
          assert.ok(["pending", "net", "repeated", "gross"].includes(field));
          d = await f.create(field);
          const { metricImpact } = await f.author.api.checkDraft(d.id, {
            expectedVersion: d.version,
          });
          return {
            field,
            draftId: d.id,
            impact: metricImpact.map((h) => h.chartId),
          };
        }
        if (command === "verify") {
          report = await verify(f, d);
          return {
            passed: report.passed,
            failures: report.failures,
            amounts: report.amounts,
            pairs: report.checks.length,
          };
        }
        if (command === "invalidate") {
          assert.ok(report.passed);
          await f.set("suite", { ...f.suite, revision: 2 });
          return { changed: "suite" };
        }
        if (command === "publish") {
          const before = (await f.admin.listReleases()).length;
          const live = await host.pair(old);
          preview = await f.verifier.api.createDraftEmbed(d.id, {
            expectedVersion: d.version,
            dashboardId: f.board.id,
            policy: f.scope("alpha", f.policy.finance),
          });
          const readPreview = () =>
            f.viewer(preview.token).queryChart(f.board.id, "total");
          assert.equal(
            (await readPreview()).rows[0].revenue,
            report.amounts.alpha[1],
          );
          try {
            release = await io.call(channel, d);
          } catch (error) {
            if (!["REVIEW_FAILED", "REVIEW_SUITE_CHANGED"].includes(error.code))
              throw error;
            assert.equal((await f.admin.listReleases()).length, before);
            return { blocked: error.code };
          }
          assert.equal(report.passed, true);
          assert.equal((await io.call(channel, d)).id, release.id);
          assert.equal((await f.admin.listReleases()).length, before + 1);
          await stale([...live, readPreview]);
          readers = await host.pair(net);
          await host.revoke(readers[1]);
          readers = await host.pair(net);
          return {
            published: release.id,
            amounts: net,
            oldLinksDenied: true,
            revoked: true,
            retryCreated: 0,
          };
        }
        if (command !== "rollback") throw Error("Unknown operation");
        const restored = await io.call(channel, release, true);
        assert.equal(restored.rollbackOf, release.id);
        await stale(readers);
        await host.pair(old);
        const revision = (r) =>
          r.find((a) => a.kind === "semanticView").version;
        const versions = [
          revision(release.before),
          revision(release.after),
          revision(restored.after),
        ];
        assert.deepEqual(versions, [
          versions[0],
          versions[0] + 1,
          versions[0] + 2,
        ]);
        const result = {
          channel,
          draftId: d.id,
          published: release.id,
          rolledBack: restored.id,
          versions,
          iframe: [old, net, old],
          revoked: true,
          staleDenied: true,
          retryCreated: 0,
        };
        history.push(result);
        return result;
      };
    };
    let codex;
    if (agent) codex = await agent(await action("cli"));
    for (const channel of ["cli", "mcp", "api"]) {
      const call = await action(channel);
      await call("propose", "net");
      const validation = await call("verify");
      assert.equal(validation.passed, true);
      const published = await call("publish");
      assert.ok(published.published);
      await call("rollback");
    }
    assert.equal(new Set(history.map((h) => h.draftId)).size, agent ? 4 : 3);
    assert.equal((await f.admin.listReleases()).length, history.length * 2);
    return { history, report, codex };
  } finally {
    await host?.close();
    await io?.close();
    await f.dispose();
  }
}
