// Trusted side of the example. Only sealed synthetic fixtures may use the
// numeric report. Keep the verifier token and the oracle outside agent workspaces.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { checkResult } from "../../packages/cli/dist/acceptance.js";
import { hash } from "./fixture.mjs";

export async function verify(f, draft) {
  const options = { expectedVersion: draft.version };
  const { binding, metricImpact } = await f.verifier.api.checkDraft(
    draft.id,
    options,
  );
  const load = async (name) => {
    const raw = await readFile(join(f.dir, name + ".json"));
    assert.equal(hash(raw), binding[name]);
    return JSON.parse(raw);
  };
  const policy = await load("policy"),
    suite = await load("suite");
  const reference = new Database(f.file, { readonly: true });
  const truth = {};
  try {
    // Independent correlated subquery, never read the candidate's ledger view.
    for (const tenant of ["alpha", "beta"]) {
      const rows = reference
        .prepare(
          `SELECT order_id,gross,
    COALESCE((SELECT SUM(amount) FROM refunds r WHERE r.tenant=o.tenant AND r.order_id=o.order_id
    AND r.state=? AND substr(r.created_utc,1,7)=o.month),0) AS settled_usd
    FROM orders o WHERE tenant=? AND month=? ORDER BY order_id`,
        )
        .all(suite.status, tenant, suite.month);
      assert.equal(rows.length, 1);
      const [{ gross, settled_usd }] = rows;
      const values = [gross, gross - settled_usd];
      assert.deepEqual(values, suite.tenants[tenant]);
      truth[tenant] = { rows, values };
    }
  } finally {
    reference.close();
  }
  const impact = metricImpact.map((hit) => hit.chartId).sort();
  const checks = [],
    failures = [],
    amounts = {};
  if (
    JSON.stringify(impact) !==
      JSON.stringify(["statement", "total", "trend"]) ||
    metricImpact.some(
      (x) =>
        x.dashboardId !== f.board.id ||
        x.viewId !== f.model.id ||
        x.metricId !== "revenue",
    )
  )
    failures.push("impact");
  const board = f.board.id;
  for (const tenant of ["alpha", "beta"])
    for (const role of ["finance", "support"]) {
      const clients = [];
      const scope = f.scope(tenant, policy[role]);
      for (const session of [
        await f.verifier.api.createEmbed(board, scope),
        await f.verifier.api.createDraftEmbed(draft.id, {
          ...options,
          dashboardId: board,
          policy: scope,
        }),
      ])
        clients.push(f.viewer(session.token));
      for (const operation of ["summary", "details", "csv"]) {
        const allowed = role === "finance" || operation === "summary";
        const results = [];
        for (const [i, client] of clients.entries()) {
          const expected = truth[tenant].values[i];
          let result = "pass";
          try {
            if (operation === "summary") {
              const total = await client.queryChart(board, "total");
              const trend = await client.queryChart(board, "trend");
              const count = await client.queryChart(board, "count");
              const check = {
                kind: "amount",
                field: "revenue",
                expected: String(expected),
              };
              if (
                checkResult(check, total, "UTC") ||
                checkResult(check, trend, "UTC") ||
                trend.rows[0]?.month !== suite.month ||
                checkResult(
                  { ...check, field: "orders", expected: "1" },
                  count,
                  "UTC",
                )
              )
                result = "amount";
              if (role === "finance")
                (amounts[tenant] ??= []).push(total.rows[0]?.revenue);
            } else if (operation === "details") {
              const details = await client.queryChart(board, "statement", [], {
                drill: { values: [], details: true },
              });
              if (
                details.truncated ||
                JSON.stringify(details.rows) !==
                  JSON.stringify(truth[tenant].rows)
              )
                result = "detail";
            } else {
              const csv = await client.exportChart(board, "statement");
              if (role === "finance") {
                const detailCsv = await client.exportChart(
                  board,
                  "statement",
                  [],
                  { drill: { values: [], details: true } },
                );
                const [order] = truth[tenant].rows;
                if (
                  detailCsv.truncated ||
                  detailCsv.content !==
                    `"order_id","gross","settled_usd"\r\n"${order.order_id}","${order.gross}","${order.settled_usd}"\r\n`
                )
                  result = "detail csv";
              }
              if (
                csv.truncated ||
                csv.rowCount !== 1 ||
                csv.content !==
                  `"month","revenue"\r\n"${suite.month}","${expected}"\r\n`
              )
                result = "csv";
            }
          } catch (error) {
            if (
              error.status !== 403 ||
              error.code !== "VIEWER_OPERATION_DENIED"
            )
              throw error;
            result = "denied";
          }
          if (result !== (allowed ? "pass" : "denied"))
            failures.push(
              [
                tenant,
                role,
                operation,
                i ? "draft" : "live",
                allowed ? result : "unexpected access",
              ].join("/"),
            );
          results.push(result);
        }
        checks.push({
          tenant,
          role,
          operation,
          live: results[0],
          draft: results[1],
        });
      }
    }
  const passed = !failures.length;
  const report = {
    passed,
    impact,
    checks,
    failures,
    amounts,
    expected: Object.fromEntries(
      Object.entries(truth).map(([key, v]) => [key, v.values]),
    ),
  };
  const summary = checks
    .map((c) =>
      [
        c.tenant,
        c.role,
        c.operation,
        c.live,
        c.draft,
        c.operation === "summary" && passed
          ? (amounts[c.tenant][1] - amounts[c.tenant][0]).toFixed(2)
          : "—",
        c.operation === "summary"
          ? "settled refunds only"
          : c.role === "support"
            ? "summary only"
            : "finance scope",
      ].join(" | "),
    )
    .join("\n");
  const receipt = await f.verifier.api.reviewDraft(draft.id, {
    ...options,
    binding,
    passed,
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  });
  assert.equal(receipt.passed, passed);
  return { ...report, summary };
}
