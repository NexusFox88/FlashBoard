import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { chmod, readFile, writeFile, rename } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  explainMetrics,
  pointLineage,
} from "../apps/server/dist/chart-explanation.js";
import { fixture } from "../examples/metric-review/fixture.mjs";
import { verify } from "../examples/metric-review/verify.mjs";

const amount = {
  kind: "aggregate",
  id: "amount",
  op: "sum",
  field: "usd",
  label: "Amount",
};
const count = { kind: "aggregate", id: "count", op: "count", label: "Orders" };
const ratio = {
  kind: "ratio",
  id: "avg",
  numerator: "amount",
  denominator: "count",
  label: "Average",
};
const conditional = {
  ...amount,
  id: "paid",
  filters: [{ field: "state", op: "eq", value: "secret" }],
};
const definitions = [amount, count, ratio, conditional];
const source = {
  dataset: { id: "orders", version: 3 },
  semanticView: { id: "sales", version: 5 },
};
for (const [name, id, nodes, edges] of [
  ["sum", "amount", ["amount"], []],
  [
    "ratio",
    "avg",
    ["amount", "count", "avg"],
    [
      ["avg", "amount"],
      ["avg", "count"],
    ],
  ],
  ["conditional", "paid", ["paid"], []],
  ["running sum", "amount", ["amount", "running"], [["running", "amount"]]],
])
  test("Versioned dependencies · " + name, () => {
    const query = {
      semantic: { metrics: [id] },
      ...(name === "running sum"
        ? { windowMetrics: [{ as: "running", field: id, op: "running_sum" }] }
        : {}),
    };
    const expected = {
      nodes: [
        { key: "dataset:orders", version: 3 },
        { key: "view:sales", version: 5 },
        ...nodes.map((id) => ({
          key: "metric:" + id,
          version: id === "running" ? 8 : 5,
        })),
      ],
      edges: [
        { from: "view:sales", to: "dataset:orders" },
        ...nodes
          .filter((n) => !edges.some(([from]) => from === n))
          .map((n) => ({ from: "metric:" + n, to: "view:sales" })),
        ...edges.map(([a, b]) => ({ from: "metric:" + a, to: "metric:" + b })),
      ],
    };
    for (const metrics of [
      definitions,
      [...definitions, { ...amount, id: "hidden" }],
    ]) {
      const list = explainMetrics(query, { metrics });
      assert.deepEqual(pointLineage(source, list, 8, ["running"]), expected);
      assert.equal(
        list.some((m) => m.conditional),
        name === "conditional",
      );
      assert.doesNotMatch(JSON.stringify(list), /secret|hidden/);
    }
  });
test("A cycle or unavailable dependency fails without identifying hidden metrics", () => {
  for (const dep of ["avg", "private_metric"]) {
    assert.throws(
      () =>
        explainMetrics(
          { semantic: { metrics: ["avg"] } },
          { metrics: [count, { ...ratio, numerator: dep }] },
        ),
      (e) =>
        [404, 409].includes(e.status) && !e.message.includes("private_metric"),
    );
  }
});

test("Follow a signed result across a reviewed metric change and rollback", async () => {
  const f = await fixture({ explain: true });
  try {
    const select = async (expected, version, release) => {
      const { token } = await f.admin.createEmbed(
        f.board.id,
        f.scope("alpha", { explain: true }),
      );
      const viewer = f.viewer(token);
      const read = (replayOf) =>
        viewer.queryChart(f.board.id, "total", [], { explain: true, replayOf });
      const data = await read();
      assert.equal(data.rows[0].revenue, expected);
      const { requestId } = data.explanation.execution;
      const trace = await f.author.api.getChartTrace(requestId);
      assert.equal(trace.source.semanticView.version, version);
      assert.deepEqual(
        trace.release,
        release ? { id: release.id, operation: release.operation } : null,
      );
      assert.equal(
        trace.template.metrics[0].formula,
        version === 2 ? "SUM(net)" : "SUM(gross)",
      );
      assert.ok(trace.template.statements[0].parameterCount > 0);
      assert.deepEqual(trace.execution, data.execution);
      assert.doesNotMatch(
        JSON.stringify(trace),
        /alpha|beta|SELECT |sqlite:|fbsvc_/i,
      );
      await assert.rejects(viewer.getChartTrace(requestId), { status: 403 });
      return { read, requestId };
    };
    const first = await select(1200, 1, null);
    const draft = await f.create("net");
    assert.equal((await verify(f, draft)).passed, true);
    const release = await f.publisher.api.publishDraft(draft.id, {
      expectedVersion: draft.version,
    });
    await assert.rejects(first.read(first.requestId), { status: 403 });
    const next = await select(1130, 2, release);
    const rollback = await f.publisher.api.rollbackRelease(release.id, {
      expectedVersion: release.version,
    });
    await select(1200, 3, rollback);
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ["packages/cli/dist/index.js", "query", "trace", next.requestId],
      {
        env: {
          PATH: process.env.PATH,
          FLASHBOARD_URL: f.baseUrl,
          FLASHBOARD_TOKEN: f.author.token,
        },
      },
    );
    assert.equal(JSON.parse(stdout).release.id, release.id);
    await f.admin.revokeServiceCredential(f.author.id);
    await assert.rejects(f.author.api.getChartTrace(first.requestId), (e) =>
      [401, 403].includes(e.status),
    );
  } finally {
    await f.dispose();
  }
});

test("Only unchanged snapshots and live identities can reproduce a result", async () => {
  const f = await fixture({ explain: true });
  try {
    const read = (replayOf) =>
      f.admin.queryChart(f.board.id, "total", [], { explain: true, replayOf });
    const data = await read();
    const { requestId, dataUpdatedAt } = data.explanation.execution;
    assert.equal(dataUpdatedAt, null);
    assert.equal((await read(requestId)).explanation.execution.replay, "exact");
    await assert.rejects(
      f.admin.queryChart(f.board.id, "total", [], {
        explain: true,
        page: 1,
        replayOf: requestId,
      }),
      { code: "SELECTION_CHANGED" },
    );
    await assert.rejects(
      f.admin.queryChart(f.board.id, "count", [], {
        explain: true,
        replayOf: requestId,
      }),
      { status: 403 },
    );
    const saved = await readFile(f.file);
    await chmod(f.file, 0o600);
    const db = new Database(f.file);
    db.exec("UPDATE orders SET gross=gross+1 WHERE tenant='alpha'");
    db.close();
    await chmod(f.file, 0o444);
    await assert.rejects(read(requestId), { code: "SNAPSHOT_CHANGED" });
    await rename(f.file, f.file + ".old");
    await assert.rejects(read(requestId), { code: "SNAPSHOT_UNAVAILABLE" });
    await rename(f.file + ".old", f.file);
    await chmod(f.file, 0o600);
    await writeFile(f.file, saved);
    await chmod(f.file, 0o444);
    const d = await f.create("net");
    assert.ok((await verify(f, d)).passed);
    await f.publisher.api.publishDraft(d.id, { expectedVersion: d.version });
    await assert.rejects(read(requestId), { code: "DEFINITION_CHANGED" });
    const { token } = await f.admin.createEmbed(
      f.board.id,
      f.scope("alpha", { explain: true }),
    );
    const call = (replayOf) =>
      f
        .viewer(token)
        .queryChart(f.board.id, "total", [], { explain: true, replayOf });
    const ref = (await call()).explanation.execution.requestId;
    const second = await f.admin.createEmbed(
      f.board.id,
      f.scope("alpha", { explain: true }),
    );
    await assert.rejects(
      f
        .viewer(second.token)
        .queryChart(f.board.id, "total", [], { explain: true, replayOf: ref }),
      { status: 403 },
    );
    await f.admin.revokeEmbeds(f.board.id);
    await assert.rejects(call(ref), { status: 403 });
  } finally {
    await f.dispose();
  }
});
