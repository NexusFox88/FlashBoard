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
  const total = String(body.rows[0].total);
  if (total === String(expected[i])) return "ok";
  if (total === String(expected[7 - i]) || total === "20100000")
    return "isolation";
  return "wrong";
}
export function score(samples, seconds) {
  const scheduled = seconds * expected.length;
  if (!Number.isInteger(seconds) || seconds < 1 || samples.length !== scheduled)
    throw new Error("Incomplete schedule");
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
        throw new Error("Invalid sample");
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
  const trialId = reports[0]?.trialId;
  if (
    reports.length !== 3 ||
    typeof trialId !== "string" ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(trialId)
  )
    throw new Error("G11 requires three rounds from one measured trial");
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
    // Eight requests at t=0 and every second through t=659. All rounds
    // share a monotonic clock, including time spent draining the last batch.
    if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      startMs < (index ? reports[index - 1].endMs : 0) ||
      endMs - startMs < 659000
    )
      throw new Error("G11 incomplete or overlapping round");
    if (
      mode !== "measure" ||
      id !== trialId ||
      round !== index + 1 ||
      !Array.isArray(warmup) ||
      !Array.isArray(samples)
    )
      throw new Error("G11 invalid trial sequence");
    const pre = score(warmup, 60);
    const actual = score(samples, 600);
    for (const row of [...warmup, ...samples]) {
      for (const [key, value] of Object.entries(row)) {
        if (["slot", "status", "ms"].includes(key)) continue;
        if (
          !["dispatchMs", "queueMs", "executionMs", "totalMs"].includes(key) ||
          !Number.isFinite(value) ||
          value < 0
        )
          throw new Error("G11 unexpected sample field or timing");
      }
      if (
        row.status !== "missed" &&
        (!Number.isFinite(row.dispatchMs) ||
          row.dispatchMs < 0 ||
          row.dispatchMs > row.ms)
      )
        throw new Error("G11 invalid dispatch timing");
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
      throw new Error("G11 summary differs from raw slots in round " + round);
    return { round, ...summary, passed: !pre.failures && actual.withinBudget };
  });
  return { trialId, rounds, passed: rounds.every((r) => r.passed) };
}

export async function verifyTrialFiles(prefix) {
  const reports = await Promise.all(
    [1, 2, 3].map(async (i) =>
      JSON.parse(await readFile(prefix + "-" + i + ".json", "utf8")),
    ),
  );
  return verifyTrial(reports);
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
    const timing = { dispatchMs: Math.ceil(delay * 1000) / 1000 };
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
        for (const key of ["queueMs", "executionMs", "totalMs"]) {
          const value = body?.execution?.[key];
          if (Number.isFinite(value) && value >= 0) timing[key] = value;
        }
      }
    } catch (e) {
      if (e.name === "TimeoutError" || e.name === "AbortError") ms = timeout;
    }
    ms ??= performance.now() - due;
    if (ms >= timeout && !["wrong", "invalid", "isolation"].includes(status))
      return { slot, status: "timeout", ms: timeout, ...timing };
    return {
      slot,
      status,
      ms: Math.min(timeout, Math.ceil(ms * 1000) / 1000),
      ...timing,
    };
  }
  const pending = [];
  for (let second = 0; second < warmup + seconds; second++) {
    const due = start + 1000 * second;
    while (performance.now() < due)
      await wait(Math.ceil(due - performance.now()));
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
  if (cmd === "verify" && file && !output) {
    const result = await verifyTrialFiles(file);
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
  if (!["smoke", "measure"].includes(cmd) || !file || !output)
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
  const trialId = randomUUID();
  let failed = false;
  for (let n = 1; n <= (smoke ? 1 : 3); n++) {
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
  if (failed) process.exitCode = 1;
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
)
  main().catch(() => {
    if (process.argv[2] === "verify")
      console.error(
        "G11 requires the original three measured reports, in order, with matching raw slots and summaries.",
      );
    else
      console.error(
        "Load check unavailable. Check isolated fixture, endpoint, private grants and unused output paths.",
      );
    process.exitCode = 2;
  });
