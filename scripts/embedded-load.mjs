// G11 load client. Run on a different host from the service for a measured trial.
import { readFile, writeFile, lstat } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

const expected = [
  5050000, 5050000, 5050000, 5050000, 15050000, 15050000, 15050000, 15050000,
];
const timeout = 10000;
// Only these errors may be shown to the operator. Never echo untrusted JSON,
// database exceptions, response bodies or filesystem paths.
class EvidenceError extends Error {}
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const elapsedFields = ["queueMs", "executionMs", "totalMs"];
function amountStatus(total, i) {
  if (total === String(expected[i])) return "ok";
  if (total === String(expected[7 - i]) || total === "20100000")
    return "isolation";
  return "wrong";
}
export function classify(body, i) {
  if (
    !Array.isArray(body?.rows) ||
    !Array.isArray(body?.columns) ||
    body.truncated !== false ||
    body.rowCount !== 1 ||
    body.rows?.length !== 1 ||
    body.columns?.length !== 1 ||
    body.columns[0] !== "total" ||
    Object.keys(body.rows[0] ?? {}).join() !== "total"
  )
    return "invalid";
  if (!["string", "number"].includes(typeof body.rows[0].total))
    return "invalid";
  return amountStatus(String(body.rows[0].total), i);
}
export function score(samples, seconds) {
  const scheduled = seconds * expected.length;
  if (!Number.isInteger(seconds) || seconds < 1 || samples.length !== scheduled)
    throw new EvidenceError("Incomplete schedule");
  const counts = {
    ok: 0,
    failed: 0,
    timeout: 0,
    missed: 0,
    wrong: 0,
    isolation: 0,
    invalid: 0,
  };
  const durations = samples
    .map(({ status, ms, slot }, i) => {
      if (
        slot !== i ||
        typeof status !== "string" ||
        !Object.hasOwn(counts, status) ||
        !Number.isFinite(ms) ||
        ms < 0 ||
        ms > timeout ||
        (["missed", "timeout"].includes(status) && ms !== timeout)
      )
        throw new EvidenceError("Invalid sample at slot " + i);
      counts[status]++;
      return ms;
    })
    .sort((a, b) => a - b);
  const rank = (p) => durations[Math.ceil((p * scheduled) / 100) - 1];
  const p95 = rank(95),
    p99 = rank(99),
    failures = scheduled - counts.ok;
  return {
    scheduled,
    counts,
    p95,
    p99,
    failures,
    withinBudget:
      p95 <= 1000 &&
      p99 <= 2000 &&
      failures <= 4 &&
      !counts.wrong &&
      !counts.invalid &&
      !counts.isolation,
  };
}
// Recalculate every rank from raw slots. Never average rounds or accept a smoke run.
export function verifyTrial(reports) {
  return audit(reports, "measure");
}
function audit(reports, requiredMode) {
  const seen = new Set();
  const trialId = reports[0]?.trialId;
  if (
    reports.length !== 3 ||
    typeof trialId !== "string" ||
    !uuid.test(trialId)
  )
    throw new EvidenceError(
      "G11 requires three rounds from one measured trial",
    );
  const rounds = reports.map((report, index) => {
    const {
      mode,
      trialId: id,
      round,
      startMs,
      endMs,
      warmup,
      samples,
      ...recorded
    } = report;
    // The last batch starts at t=659. Its slot runs through t=660, or
    // longer if there are still outstanding responses to drain.
    if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      startMs < (index ? reports[index - 1].endMs : 0) ||
      endMs - startMs < 660000
    )
      throw new EvidenceError("G11 incomplete or overlapping round");
    if (
      mode !== requiredMode ||
      id !== trialId ||
      round !== index + 1 ||
      !Array.isArray(warmup) ||
      !Array.isArray(samples)
    )
      throw new EvidenceError("G11 invalid trial sequence");
    const pre = score(warmup, 60);
    const actual = score(samples, 600);
    const slots = [...warmup, ...samples];
    for (const [index, row] of slots.entries()) {
      const { slot, status, ms, dispatchMs, requestId, observed, ...timing } =
        row;
      const location =
        " in round " +
        round +
        (index < warmup.length ? " warmup" : " measurement") +
        " slot " +
        slot;
      // Both phases start on an eight-slot boundary. Even the final batch
      // must have finished before the recorded end of this round.
      if (Math.floor(index / 8) * 1000 + ms > endMs - startMs + 1)
        throw new EvidenceError(
          "G11 response outside recorded round" + location,
        );
      if (
        status === "missed"
          ? dispatchMs !== undefined
          : !Number.isFinite(dispatchMs) || dispatchMs < 0 || dispatchMs > ms
      )
        throw new EvidenceError("G11 invalid dispatch timing" + location);
      if (status !== "ok" && status !== "isolation") {
        if (
          requestId !== undefined ||
          observed !== undefined ||
          Object.keys(timing).length
        )
          throw new EvidenceError(
            "G11 unexpected evidence for failed request" + location,
          );
        continue;
      }
      if (
        !["5050000", "15050000", "20100000"].includes(observed) ||
        amountStatus(observed, slot % 8) !== status
      )
        throw new EvidenceError(
          "G11 total differs from assigned tenant" + location,
        );
      if (
        typeof requestId !== "string" ||
        !uuid.test(requestId) ||
        seen.has(requestId)
      )
        throw new EvidenceError(
          "G11 missing or repeated query request ID" + location,
        );
      seen.add(requestId);
      // Server phases are rounded independently to the nearest millisecond.
      if (
        Object.keys(timing).length !== 3 ||
        elapsedFields.some(
          (k) => !Number.isSafeInteger(timing[k]) || timing[k] < 0,
        ) ||
        timing.queueMs + timing.executionMs > timing.totalMs + 1 ||
        timing.totalMs > ms - dispatchMs + 1
      )
        throw new EvidenceError("G11 inconsistent server timings" + location);
    }
    const summary = {
      warmupFailures: pre.failures,
      warmupInvalid: !!(
        pre.counts.wrong ||
        pre.counts.invalid ||
        pre.counts.isolation
      ),
      ...actual,
    };
    if (!isDeepStrictEqual(recorded, summary))
      throw new EvidenceError(
        "G11 summary differs from raw slots in round " + round,
      );
    return { round, ...summary, passed: !pre.failures && actual.withinBudget };
  });
  return {
    mode: requiredMode,
    trialId,
    rounds,
    passed: rounds.every((r) => r.passed),
  };
}

// Only for this fixture's uncached, one-aggregate-per-dispatch workload.
// No timestamps are compared across machines. Duration and counter deltas
// survive different monotonic clock origins.
export function uncachedCost(reports, snapshots) {
  const first = snapshots[0],
    last = snapshots.at(-1);
  if (
    snapshots.length < 2 ||
    typeof first.reset !== "string" ||
    new Date(first.reset).toISOString() !== first.reset
  )
    throw new EvidenceError("G11 missing database counter baseline");
  const counters = [
    "elapsedMs",
    "executions",
    "executionMs",
    "rows",
    "dealloc",
  ];
  let prior = first;
  const boundaries = new Map();
  for (const row of snapshots) {
    if (
      Object.keys(row).length !== 6 ||
      row.reset !== first.reset ||
      row.dealloc !== first.dealloc ||
      counters.some(
        (k) =>
          !Number.isFinite(row[k]) ||
          row[k] < 0 ||
          (k !== "executionMs" && !Number.isSafeInteger(row[k])) ||
          row[k] < prior[k],
      ) ||
      row.rows - first.rows !== row.executions - first.executions
    )
      throw new EvidenceError(
        "G11 database counters reset, evicted or inconsistent",
      );
    boundaries.set(row.executions - first.executions, row.executionMs);
    prior = row;
  }
  const duration = reports.at(-1).endMs - reports[0].startMs;
  if (last.elapsedMs - first.elapsedMs + 1 < duration)
    throw new EvidenceError("G11 observation shorter than the load trial");
  const slots = reports.flatMap((r) => [...r.warmup, ...r.samples]);
  const executions = last.executions - first.executions;
  const successes = slots.filter((r) => r.status === "ok").length;
  const issued = slots.filter((r) => r.status !== "missed").length;
  if (executions < successes || executions > issued)
    throw new EvidenceError(
      "G11 uncached execution count outside request bounds",
    );
  const ms = (value) => Math.round(value * 1000) / 1000;
  // Failed requests can still reach PostgreSQL. Never assign their cost
  // to an individual phase using only a cumulative counter.
  let cursor = 0;
  for (const { warmup, samples } of reports) {
    cursor += warmup.length;
    // There may be outstanding warmup requests at the measurement boundary.
    // In that case a counter crossing cannot identify which phase completed.
    if (
      warmup.some(
        ({ slot, ms }) =>
          Math.floor(slot / 8) * 1000 + ms > (warmup.length / 8) * 1000,
      )
    )
      boundaries.delete(cursor);
    cursor += samples.length;
  }
  cursor = 0;
  function phase(rows) {
    const before = boundaries.get(cursor);
    cursor += rows.length;
    const after = boundaries.get(cursor);
    return {
      executions: rows.length,
      executionMs:
        before === undefined || after === undefined ? null : ms(after - before),
    };
  }
  return {
    executions,
    executionMs: ms(last.executionMs - first.executionMs),
    phases:
      successes === slots.length
        ? reports.map((r) => ({
            round: r.round,
            warmup: phase(r.warmup),
            measured: phase(r.samples),
          }))
        : null,
  };
}

async function auditFiles(prefix, mode, costFile) {
  const reports = await Promise.all(
    [1, 2, 3].map(async (i) =>
      JSON.parse(await readFile(prefix + "-" + i + ".json", "utf8")),
    ),
  );
  const trial = audit(reports, mode);
  if (!costFile) return trial;
  const [header, ...snapshots] = (await readFile(costFile, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  if (!isDeepStrictEqual(header, { trialId: trial.trialId }))
    throw new EvidenceError(
      "G11 database observations belong to another trial",
    );
  return { ...trial, database: uncachedCost(reports, snapshots) };
}
export async function verifyTrialFiles(prefix, costFile) {
  return auditFiles(prefix, "measure", costFile);
}

export async function prepare(
  admin,
  connectionString,
  baseUrl,
  table = "g11_sales",
) {
  const connection = await admin.createConnection({
    name: "G11 synthetic fixture",
    connectionString,
  });
  const dataset = await admin.createDataset({
    connectionId: connection.id,
    name: "G11 sales",
    schema: "public",
    table,
    columns: ["tenant", "amount"],
  });
  const dashboard = await admin.createDashboard({
    title: "G11 load",
    charts: [
      {
        id: "total",
        title: "Total",
        type: "metric",
        query: {
          datasetId: dataset.id,
          metrics: [{ op: "sum", as: "total", field: "amount" }],
        },
      },
    ],
  });
  const origin = "https://load.example.test";
  const tokens = [];
  for (let i = 0; i < 8; i++) {
    const { token } = await admin.createEmbed(dashboard.id, {
      allowedOrigins: [origin],
      expiresIn: 3600,
      quotaKey: randomUUID(),
      rowFilters: [
        { field: "tenant", op: "eq", value: i < 4 ? "alpha" : "beta" },
      ],
    });
    tokens.push(token);
  }
  return { tokens, origin, baseUrl, id: dashboard.id };
}
export async function round(config, seconds, warmup) {
  const { tokens, origin, baseUrl, id } = config;
  if (
    tokens.length !== 8 ||
    new Set(tokens).size !== 8 ||
    new URL(baseUrl).origin !== baseUrl
  )
    throw new Error("Invalid session set");
  const endpoint =
    baseUrl +
    "/api/dashboards/" +
    encodeURIComponent(id) +
    "/charts/total/query";
  const start = performance.now();
  async function request(slot, due) {
    const i = slot % 8;
    const delay = performance.now() - due;
    if (delay >= timeout) return { slot, status: "missed", ms: timeout };
    let status = "failed",
      ms;
    const dispatchMs = Math.ceil(delay * 1000) / 1000;
    let evidence;
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + tokens[i],
          Origin: origin,
          "Content-Type": "application/json",
        },
        body: '{"filters":[]}',
        redirect: "error",
        signal: AbortSignal.timeout(Math.ceil(timeout - delay)),
      });
      const text = await response.text();
      ms = performance.now() - due;
      if (response.ok) {
        status = "invalid";
        const body = JSON.parse(text);
        status = classify(body, i);
        // Never persist unexpected result values, error bodies or arbitrary IDs.
        if (status === "ok" || status === "isolation") {
          const { requestId, queueMs, executionMs, totalMs } =
            body.execution ?? {};
          if (
            typeof requestId !== "string" ||
            !uuid.test(requestId) ||
            requestId !== response.headers.get("x-request-id") ||
            ![queueMs, executionMs, totalMs].every(
              (n) => Number.isSafeInteger(n) && n >= 0,
            )
          )
            status = "invalid";
          else
            evidence = {
              observed: String(body.rows[0].total),
              requestId,
              queueMs,
              executionMs,
              totalMs,
            };
        }
      }
    } catch (e) {
      if (e.name === "TimeoutError" || e.name === "AbortError") ms = timeout;
    }
    ms ??= performance.now() - due;
    if (ms >= timeout && !["wrong", "invalid", "isolation"].includes(status))
      return { slot, status: "timeout", ms: timeout, dispatchMs };
    return {
      slot,
      status,
      ms: Math.min(timeout, Math.ceil(ms * 1000) / 1000),
      dispatchMs,
      ...evidence,
    };
  }
  const pending = [];
  const duration = warmup + seconds;
  for (let second = 0; second <= duration; second++) {
    const due = start + 1000 * second;
    while (performance.now() < due)
      await wait(Math.ceil(due - performance.now()));
    // Finish the last one-second window without sending an extra batch
    // at the boundary or counting the idle interval as request latency.
    if (second === duration) break;
    for (let i = 0; i < 8; i++) pending.push(request(second * 8 + i, due));
  }
  const values = await Promise.all(pending);
  const pre = values.slice(0, warmup * 8);
  const warmupFailures = pre.filter((r) => r.status !== "ok").length;
  const warmupInvalid = pre.some((r) =>
    ["wrong", "invalid", "isolation"].includes(r.status),
  );
  const samples = values.slice(warmup * 8).map((v, slot) => ({ ...v, slot }));
  return {
    warmupFailures,
    warmupInvalid,
    ...score(samples, seconds),
    samples,
    warmup: pre,
  };
}

async function main() {
  const [cmd, file, output] = process.argv.slice(2);
  if (
    ["verify", "verify-rehearsal"].includes(cmd) &&
    file &&
    process.argv.length <= 5
  ) {
    const result = await auditFiles(
      file,
      cmd === "verify" ? "measure" : "rehearse",
      output,
    );
    console.log(JSON.stringify(result));
    if (!result.passed) process.exitCode = 1;
    return;
  }
  if (cmd === "prepare" && file && !output) {
    const {
      FLASHBOARD_URL: baseUrl,
      ADMIN_TOKEN: token,
      TEST_DATABASE_URL: connectionString,
    } = process.env;
    if (
      !token ||
      !connectionString ||
      !baseUrl ||
      new URL(baseUrl).origin !== baseUrl
    )
      throw new Error("Missing test target");
    const { createClient } = await import("@flash_board/client");
    const admin = createClient({ baseUrl, token });
    const config = await prepare(admin, connectionString, baseUrl);
    await writeFile(file, JSON.stringify(config), { flag: "wx", mode: 0o600 });
    return;
  }
  if (!["smoke", "measure", "rehearse"].includes(cmd) || !file || !output)
    throw new Error("Invalid command");
  const info = await lstat(file);
  if (
    !info.isFile() ||
    (info.mode & 0o077) !== 0 ||
    info.uid !== process.getuid()
  )
    throw new Error("Private grant file required");
  const config = JSON.parse(await readFile(file, "utf8"));
  const smoke = cmd === "smoke";
  const trialId = process.argv[5] ?? (cmd === "measure" ? "" : randomUUID());
  if (!uuid.test(trialId))
    throw new EvidenceError(
      "Supply the trial ID printed by observe-query-cost.mjs as the final argument.",
    );
  let failed = false;
  // Fail before any traffic if one of the output names is already occupied.
  // The exclusive write below still guards against a concurrent writer.
  const count = smoke ? 1 : 3;
  for (let n = 1; n <= count; n++) {
    try {
      await lstat(output + "-" + n + ".json");
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    throw new EvidenceError(
      "G11 output already exists for round " + n + ". Use a new prefix.",
    );
  }
  for (let n = 1; n <= count; n++) {
    const startMs = performance.now();
    const result = await round(config, smoke ? 5 : 600, smoke ? 1 : 60);
    const endMs = performance.now();
    const { samples, warmup, ...summary } = result;
    const passed = smoke
      ? !result.failures && !result.warmupFailures
      : result.withinBudget && !result.warmupFailures;
    await writeFile(
      output + "-" + n + ".json",
      JSON.stringify({
        mode: cmd,
        trialId,
        round: n,
        startMs,
        endMs,
        ...result,
      }) + "\n",
      { flag: "wx", mode: 0o600 },
    );
    console.log(JSON.stringify({ mode: cmd, trialId, round: n, ...summary }));
    failed ||= !passed;
    if (
      result.warmupInvalid ||
      result.counts.wrong ||
      result.counts.isolation ||
      result.counts.invalid
    )
      break;
  }
  if (!failed && !smoke) {
    // A duplicated request ID or inconsistent duration must also make the
    // original command fail, even when the aggregate thresholds look green.
    failed = !(await auditFiles(output, cmd)).passed;
  }
  if (failed) process.exitCode = 1;
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
)
  main().catch((error) => {
    if (error instanceof EvidenceError) console.error(error.message);
    else if (["verify", "verify-rehearsal"].includes(process.argv[2]))
      console.error(
        "G11 needs three matching reports in order. Check raw slots, timing, tenant totals, request IDs, summaries and any supplied database counters.",
      );
    else
      console.error(
        "Load check unavailable. Check isolated fixture, endpoint, private grants and unused output paths.",
      );
    process.exitCode = 2;
  });
