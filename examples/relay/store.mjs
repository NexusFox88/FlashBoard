import pg from "pg";
import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { workspaces } from "./gateway.mjs";
export function reject(status, message) {
  throw Object.assign(new Error(message), { http: status });
}
const hash = (value) => createHash("sha256").update(value).digest("hex");
export async function openStore(env) {
  if (!env.DATABASE_URL)
    throw Error("Set DATABASE_URL to a dedicated PostgreSQL database.");
  const passwords = [env.RELAY_OWNER_PASSWORD, env.RELAY_VIEWER_PASSWORD];
  if (
    passwords.some((v) => !v || v.length < 12) ||
    passwords[0] === passwords[1]
  )
    throw Error("Set two distinct Relay passwords of at least 12 characters.");
  const salt = randomBytes(16);
  const keys = passwords.map((v) => scryptSync(v, salt, 32));
  const db = new pg.Pool({
    connectionString: env.DATABASE_URL,
    connectionTimeoutMillis: 5000,
  });
  db.on("error", () => console.error("PostgreSQL connection lost"));
  // The two demo identities are configured at launch. Sessions end at restart.
  const sessions = new Map();
  await db.query(`
    CREATE SCHEMA IF NOT EXISTS relay;
    CREATE TABLE IF NOT EXISTS relay.members(
      workspace text NOT NULL, account text NOT NULL, enabled boolean NOT NULL DEFAULT true,
      PRIMARY KEY(workspace,account)
    );
    CREATE TABLE IF NOT EXISTS relay.calls(
      workspace text NOT NULL,id uuid NOT NULL, model text NOT NULL,
      input_rate numeric NOT NULL, output_rate numeric NOT NULL,
      input integer CHECK(input>=0),output integer CHECK(output>=0),
      latency integer, state text NOT NULL DEFAULT 'pending',
      started timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace,id)
    );
    CREATE TABLE IF NOT EXISTS relay.deliveries(
      seq bigserial PRIMARY KEY, workspace text NOT NULL,id uuid NOT NULL,
      FOREIGN KEY(workspace,id) REFERENCES relay.calls(workspace,id)
    );
    INSERT INTO relay.members(workspace,account) VALUES
      ('Northstar','alex'),('Juniper','alex'),('Northstar','sam') ON CONFLICT DO NOTHING;
  `);
  function login(account, password) {
    const key = scryptSync(
      typeof password === "string" ? password : "",
      salt,
      32,
    );
    if (
      !timingSafeEqual(key, keys[account === "sam" ? 1 : 0]) ||
      !["alex", "sam"].includes(account)
    )
      reject(401, "Check your username and password.");
    for (const [id, s] of sessions)
      if (s.expires <= Date.now()) sessions.delete(id);
    const token = randomBytes(32).toString("hex");
    sessions.set(hash(token), { account, expires: Date.now() + 3600000 });
    return token;
  }
  function identity(token) {
    const s = sessions.get(hash(token));
    if (!s || s.expires <= Date.now()) reject(401, "Sign in to continue.");
    return s.account;
  }
  async function authorize(account, workspace, write = false) {
    const { rows } = await db.query(
      "SELECT workspace FROM relay.members WHERE account=$1 AND enabled ORDER BY workspace DESC",
      [account],
    );
    const allowed = rows.map((r) => r.workspace);
    if (!allowed.includes(workspace) || (write && account !== "alex"))
      reject(403, "Access denied.");
    return allowed;
  }
  async function snapshot(account, workspace) {
    const allowed = await authorize(account, workspace);
    const { rows } = await db.query(
      `SELECT c.id, to_char(c.started AT TIME ZONE 'UTC','YYYY-MM-DD') AS day,
      model,input,output,latency,input_rate::float8 AS "inRate",output_rate::float8 AS "outRate"
      FROM relay.deliveries d JOIN relay.calls c USING(workspace,id)
      JOIN relay.members m USING(workspace)
      WHERE m.account=$1 AND m.enabled AND c.workspace=$2 AND c.state='complete'
      ORDER BY d.seq`,
      [account, workspace],
    );
    const rates = new Map();
    for (const row of rows) {
      row.model += " · " + row.inRate + "/" + row.outRate;
      rates.set(row.model, { input: row.inRate, output: row.outRate });
    }
    const member =
      account === "alex" && workspace === workspaces[0]
        ? (
            await db.query(
              "SELECT enabled FROM relay.members WHERE account='sam' AND workspace=$1",
              [workspace],
            )
          ).rows[0]?.enabled
        : null;
    return {
      account,
      workspace,
      allowed,
      rows,
      prices: Object.fromEntries(rates),
      member,
    };
  }
  async function record(workspace, id, model, rates, generate) {
    // Reserve before inference. An uncertain completion must never silently retry a provider call.
    const claim = await db.query(
      `INSERT INTO relay.calls(workspace,id,model,input_rate,output_rate) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [workspace, id, model, ...rates],
    );
    if (!claim.rowCount)
      reject(409, "Request ID already used. Refresh to inspect the ledger.");
    const start = Date.now();
    try {
      const { usage, text } = await generate();
      const counts = [usage.inputTokens, usage.outputTokens];
      if (!counts.every((n) => Number.isSafeInteger(n) && n >= 0))
        throw Error("Missing token counts");
      await db.query(
        `WITH completed AS (UPDATE relay.calls SET state='complete', input=$3, output=$4, latency=$5 WHERE workspace=$1 AND id=$2 RETURNING workspace,id)
        INSERT INTO relay.deliveries(workspace,id) SELECT workspace,id FROM completed`,
        [workspace, id, ...counts, Date.now() - start],
      );
      return text;
    } catch {
      await db.query(
        "UPDATE relay.calls SET state='unconfirmed' WHERE workspace=$1 AND id=$2 AND state='pending'",
        [workspace, id],
      );
      reject(
        502,
        "No confirmed usage. Check the provider before starting another call.",
      );
    }
  }
  async function replay(workspace, id) {
    const r = await db.query(
      `INSERT INTO relay.deliveries(workspace,id) SELECT workspace,id FROM relay.calls WHERE workspace=$1 AND id=$2 AND state='complete'`,
      [workspace, id],
    );
    if (!r.rowCount) reject(404, "Unknown request.");
  }
  async function access(workspace, enabled) {
    if (workspace !== workspaces[0] || typeof enabled !== "boolean")
      reject(400, "Invalid membership change.");
    await db.query(
      "UPDATE relay.members SET enabled=$1 WHERE account='sam' AND workspace=$2",
      [enabled, workspace],
    );
  }
  return {
    db,
    login,
    identity,
    logout: (token) => sessions.delete(hash(token)),
    authorize,
    snapshot,
    record,
    replay,
    access,
  };
}
