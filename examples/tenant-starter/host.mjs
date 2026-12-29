import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { createClient } from "@flash_board/client";
import { derive } from "./setup.mjs";

const names = new Map([
  ["north", "Studio North"],
  ["paper", "Paper Supply"],
]);
const digest = (value) => createHash("sha256").update(value).digest("hex");

const secureCookie = "; Path=/api; HttpOnly; SameSite=Strict";
class Denied extends Error {}
function allow(ok) {
  if (!ok) throw new Denied();
}

async function payload(req) {
  allow(req.headers["content-type"] === "application/json");
  let body = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    body += chunk;
    allow(body.length <= 2048);
  }
  try {
    const data = JSON.parse(body);
    allow(data && typeof data === "object" && !Array.isArray(data));
    return data;
  } catch {
    throw new Denied();
  }
}

export async function makeHost(origin, db, { baseUrl, token, dashboardId }) {
  const cookie = "portal_session_" + new URL(origin).port;
  const issuer = createClient({ baseUrl, token, timeoutMs: 5000 });
  const revoke = (id) =>
    issuer.revokeEmbedSessions(dashboardId, { accessKey: id });
  const assets = new Map();
  for (const [path, file, type] of [
    ["/", "index.html", "text/html"],
    ["/app.js", "app.js", "text/javascript"],
    ["/styles.css", "styles.css", "text/css"],
  ]) {
    assets.set(path, {
      type,
      bytes: await readFile(new URL(file, import.meta.url)),
    });
  }
  let minute = 0,
    attempts = 0;
  async function login({ person, password }, response) {
    const now = Math.floor(Date.now() / 60000);
    if (now !== minute) {
      minute = now;
      attempts = 0;
    }
    allow(
      ++attempts <= 20 &&
        ["alex", "sam"].includes(person) &&
        typeof password === "string" &&
        password.length <= 128,
    );
    const {
      rows: [user],
    } = await db.query("SELECT salt, verifier FROM people WHERE person=$1", [
      person,
    ]);
    allow(
      user && timingSafeEqual(user.verifier, await derive(password, user.salt)),
    );
    const key = randomBytes(32).toString("hex");
    const created = await db.query(
      `INSERT INTO logins(id,person,tenant)
      SELECT $1,person,tenant FROM membership WHERE person=$2 AND tenant='north' AND enabled`,
      [digest(key), person],
    );
    allow(created.rowCount === 1);
    response.setHeader(
      "Set-Cookie",
      cookie + "=" + key + secureCookie + "; Max-Age=1800",
    );
    return { ok: true };
  }
  async function account(id, action, body, response) {
    const tx = await db.connect();
    try {
      await tx.query("BEGIN");
      // Linearize issuance, workspace changes and removal in this small demo.
      // Every transaction gets the lock before reading membership or issuing grants.
      await tx.query("SELECT pg_advisory_xact_lock(81714)");
      const result = await operate(tx, id, action, body, response);
      await tx.query("COMMIT");
      return result;
    } catch (error) {
      await tx.query("ROLLBACK");
      throw error;
    } finally {
      tx.release();
    }
  }
  async function operate(tx, id, action, body, response) {
    const {
      rows: [session],
    } = await tx.query(
      `SELECT person,tenant,role,enabled,expires_at, floor(extract(epoch from expires_at-clock_timestamp()))::int AS remaining FROM logins
        JOIN membership USING(person,tenant) WHERE id=$1 AND expires_at>clock_timestamp()`,
      [id],
    );
    if (!session) return { signedIn: false };
    const { person, tenant, role, enabled } = session;
    if (action === "logout") {
      await revoke(id);
      await tx.query("DELETE FROM logins WHERE id=$1", [id]);
      response.setHeader(
        "Set-Cookie",
        cookie + "=" + secureCookie + "; Max-Age=0",
      );
      return { signedIn: false };
    }
    if (!enabled && action === "status")
      return { signedIn: true, person, enabled: false };
    allow(enabled);
    if (action === "select") {
      allow(names.has(body.tenant));
      const update = await tx.query(
        `UPDATE logins SET tenant=$2 WHERE id=$1 AND EXISTS
          (SELECT 1 FROM membership WHERE person=$3 AND tenant=$2 AND enabled)`,
        [id, body.tenant, person],
      );
      allow(update.rowCount === 1);
      await revoke(id);
      return { ok: true };
    }
    if (action === "member") {
      allow(
        role === "owner" &&
          tenant === "north" &&
          typeof body.enabled === "boolean",
      );
      if (!body.enabled) {
        const active = await tx.query(
          "SELECT id FROM logins WHERE person='sam' AND tenant=$1 AND expires_at>clock_timestamp()-interval '2 minutes'",
          [tenant],
        );
        for (const key of active.rows) await revoke(key.id);
      }
      await tx.query(
        "UPDATE membership SET enabled=$1 WHERE person='sam' AND tenant=$2 AND role='viewer'",
        [body.enabled, tenant],
      );
      return { ok: true };
    }
    if (action === "viewer") {
      // Reject stale tabs and browser-supplied filters, origins or roles.
      allow(Object.keys(body).length === 1 && body.tenant === tenant);
      const expiresIn = Math.min(120, session.remaining - 6);
      allow(expiresIn > 0);
      const grant = await issuer.createEmbed(dashboardId, {
        accessKey: id,
        quotaKey: digest(person),
        expiresIn,
        allowedOrigins: [baseUrl],
        rowFilters: [{ field: "tenant", op: "eq", value: tenant }],
        theme: {
          controls: "collapsed",
          spacing: 14,
          radius: 10,
          palette: ["#115fcb", "#00847c"],
        },
        permissions: { filters: true },
      });
      if (
        new Date(grant.expiresAt) > session.expires_at ||
        new URL(grant.url).origin !== baseUrl
      ) {
        await revoke(id);
        throw new Denied();
      }
      return { url: grant.url };
    }
    allow(action === "status");
    const choices = await tx.query(
      "SELECT tenant FROM membership WHERE person=$1 AND enabled ORDER BY tenant",
      [person],
    );
    const member =
      role === "owner" && tenant === "north"
        ? (
            await tx.query(
              "SELECT enabled FROM membership WHERE tenant=$1 AND person='sam'",
              [tenant],
            )
          ).rows[0].enabled
        : null;
    return {
      signedIn: true,
      person,
      tenant,
      role,
      enabled,
      member,
      choices: choices.rows.map((row) => ({
        id: row.tenant,
        name: names.get(row.tenant),
      })),
    };
  }
  return createServer(async (req, res) => {
    const reply = (status, data) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; frame-src " +
        baseUrl +
        "; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    try {
      allow(req.headers.host === new URL(origin).host);
      if (req.method === "GET" && assets.has(req.url)) {
        const asset = assets.get(req.url);
        res.writeHead(200, { "Content-Type": asset.type + "; charset=utf-8" });
        return res.end(asset.bytes);
      }
      allow(
        req.method === "POST" &&
          req.headers.origin === origin &&
          req.url.startsWith("/api/"),
      );
      const action = req.url.slice(5),
        data = await payload(req);
      const key = req.headers.cookie
        ?.split("; ")
        .find((x) => x.startsWith(cookie + "="))
        ?.slice(cookie.length + 1);
      if (action === "login") {
        allow(
          !key ||
            !(
              await db.query(
                "SELECT 1 FROM logins WHERE id=$1 AND expires_at>clock_timestamp()",
                [digest(key)],
              )
            ).rowCount,
        );
        return reply(200, await login(data, res));
      }
      const result = key
        ? await account(digest(key), action, data, res)
        : { signedIn: false };
      return reply(
        result.signedIn === false && !["status", "logout"].includes(action)
          ? 401
          : 200,
        result,
      );
    } catch (error) {
      return reply(error instanceof Denied ? 403 : 503, {
        error:
          error instanceof Denied ? "Access denied" : "Service unavailable",
      });
    }
  });
}
