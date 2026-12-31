import { eventId, probe, validUsage } from "../../packages/cli/src/usage.ts";

const groups = ["usage", "probe", "unclassified"];
const states = [
  "rejected",
  "limited",
  "unavailable",
  "forwarded",
  "upstream_failed",
];
const noStore = { "Cache-Control": "no-store" };
const empty = (status) => new Response(null, { status, headers: noStore });

// Only the relay calls this object. At most 24 * 3 * 5 counters, no event log.
export class HourlyMetrics {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS hourly (hour INTEGER, bucket TEXT, outcome TEXT, n INTEGER, PRIMARY KEY (hour,bucket,outcome))",
    );
  }
  async fetch(request) {
    const hour = Math.floor(Date.now() / 3600000);
    if (request.method === "POST") {
      const { bucket, outcome } = await request.json();
      if (!groups.includes(bucket) || !states.includes(outcome))
        return empty(400);
      this.sql.exec(
        "DELETE FROM hourly WHERE hour <= ? OR hour > ?",
        hour - 24,
        hour,
      );
      this.sql.exec(
        "INSERT INTO hourly VALUES(?,?,?,1) ON CONFLICT(hour,bucket,outcome) DO UPDATE SET n=n+1",
        hour,
        bucket,
        outcome,
      );
      return empty(204);
    }
    const hourly = Array.from(
      this.sql.exec(
        "SELECT * FROM hourly WHERE hour > ? AND hour <= ? ORDER BY hour DESC",
        hour - 24,
        hour,
      ),
    );
    const totals = {};
    for (const group of groups) {
      const t = (totals[group] = Object.fromEntries(states.map((s) => [s, 0])));
      for (const row of hourly)
        if (row.bucket === group) t[row.outcome] += row.n;
      t.received = Object.values(t).reduce((a, b) => a + b, 0);
      t.accepted = t.forwarded + t.upstream_failed;
    }
    return Response.json(
      { utcHour: hour, totals, hourly },
      { headers: noStore },
    );
  }
}

function metrics(env, init) {
  const namespace = env.METRICS;
  return namespace
    .get(namespace.idFromName("flashboard-v1"))
    .fetch("https://metrics.local/", init);
}

async function readHealth(req, env) {
  if (!env.HEALTH_KEY || env.HEALTH_KEY.length < 32) return empty(404);
  const encoder = new TextEncoder();
  const given = encoder.encode(req.headers.get("Authorization") || "");
  const expected = encoder.encode("Bearer " + env.HEALTH_KEY);
  if (
    given.length !== expected.length ||
    !crypto.subtle.timingSafeEqual(given, expected)
  )
    return empty(404);
  try {
    return await metrics(env);
  } catch {
    return empty(503);
  }
}

// Reconstruct from enums only. Never copy incoming headers or request metadata.
export function capture(event, uuid, token) {
  const { id, operation, surface, result, version, os, arch } = event;
  return {
    api_key: token,
    event: "flashboard_usage_v1",
    uuid,
    properties: {
      distinct_id: "flashboard-" + id,
      operation,
      surface,
      result,
      version,
      os,
      arch,
      $ip: "0.0.0.0",
      $geoip_disable: true,
      $process_person_profile: false,
    },
  };
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.search) return empty(404);
    if (url.pathname === "/health" && req.method === "GET")
      return readHealth(req, env);
    if (url.pathname !== "/v1") return empty(404);
    if (req.method !== "POST") return empty(405);
    const headers = req.headers;
    if (headers.get("DNT") === "1" || headers.get("Sec-GPC") === "1")
      return empty(403);
    let bucket = "unclassified";
    function finish(status, outcome = "rejected") {
      const body = JSON.stringify({ bucket, outcome });
      ctx.waitUntil(
        Promise.resolve()
          .then(() => metrics(env, { method: "POST", body }))
          .catch(() => {}),
      );
      return empty(status);
    }
    if (
      headers.get("content-type") !== "application/json" ||
      headers.has("content-encoding")
    )
      return finish(415);
    const size = Number(headers.get("content-length"));
    if (!Number.isInteger(size) || size < 1 || size > 512) return finish(413);
    const uuid = headers.get("X-FlashBoard-Event");
    if (!uuid || !eventId.test(uuid)) return finish(400);
    let event;
    try {
      const bytes = await req.arrayBuffer();
      if (bytes.byteLength !== size) return finish(413);
      event = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      );
    } catch {
      return finish(400);
    }
    if (!validUsage(event)) return finish(400);
    bucket = event.id === probe ? "probe" : "usage";
    try {
      if (!env.POSTHOG_PROJECT_TOKEN) return finish(503, "unavailable");
      if (
        !(await env.PER_INSTALL.limit({ key: event.id })).success ||
        !(await env.TOTAL.limit({ key: "flashboard" })).success
      )
        return finish(429, "limited");
    } catch {
      return finish(503, "unavailable");
    }
    try {
      const res = await fetch("https://us.i.posthog.com/i/v0/e/", {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(4000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(capture(event, uuid, env.POSTHOG_PROJECT_TOKEN)),
      });
      await res.body?.cancel();
      if (res.ok) return finish(202, "forwarded");
      return finish(res.status === 429 ? 429 : 502, "upstream_failed");
    } catch {
      return finish(502, "upstream_failed");
    }
  },
};
