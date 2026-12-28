// Server only. Only the resulting model totals and the four comparison figures
// cross the browser boundary. Bind every provider to the verified workspace.
function requireId(value) {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/.test(value)
  )
    throw Error("Missing or invalid identifier");
  return value;
}
function nonNegative(value) {
  if (!Number.isFinite(value) || value < 0)
    throw Error("Unknown or negative amount");
  return value;
}
function whole(value) {
  if (!Number.isSafeInteger(value)) throw Error("Missing or unsafe count");
  return nonNegative(value);
}
function windowFor(day) {
  if (
    typeof day !== "string" ||
    !/^\d{4}-\d\d-\d\d$/.test(day) ||
    !Number.isFinite(Date.parse(day))
  )
    throw Error("Invalid UTC day");
  const start = new Date(day).toISOString();
  if (start.slice(0, 10) !== day) throw Error("Invalid UTC day");
  return [start, new Date(Date.parse(day) + 86400000).toISOString()];
}

// Pass a better-sqlite3 connection. Rates are integer USD per million tokens.
// Store the estimate at ingestion so changing the rate card cannot reprice history.
export function ledger(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS usage_step (
      tenant TEXT NOT NULL, step TEXT NOT NULL, day TEXT NOT NULL,
      model TEXT NOT NULL, input INTEGER NOT NULL, output INTEGER NOT NULL,
      micros INTEGER NOT NULL, PRIMARY KEY(tenant,step)
  )`);
  const insert = db.prepare(`INSERT INTO usage_step VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(tenant,step) DO NOTHING`);
  const matches =
    db.prepare(`SELECT 1 FROM usage_step WHERE tenant=? AND step=? AND day=?
    AND model=? AND input=? AND output=? AND micros=?`);
  const totals = db.prepare(`SELECT model,count(*) AS steps,sum(input) AS input,
      sum(output) AS output,sum(micros) AS micros FROM usage_step
      WHERE tenant=? AND day=? GROUP BY model ORDER BY micros DESC, model LIMIT 101`);
  return {
    record(tenant, { id, day, model }, { inputTokens, outputTokens }, rate) {
      windowFor(day);
      const input = whole(inputTokens),
        output = whole(outputTokens);
      const micros = whole(
        input * whole(rate.input) + output * whole(rate.output),
      );
      const args = [
        requireId(tenant),
        requireId(id),
        day,
        requireId(model),
        input,
        output,
        micros,
      ];
      if (insert.run(...args).changes) return "created";
      if (!matches.get(...args)) throw Error("Conflicting replay");
      return "duplicate";
    },
    summarize(tenant, day) {
      windowFor(day);
      const rows = totals.all(requireId(tenant), day);
      if (rows.length > 100) throw Error("Narrow the report to 100 models");
      let estimateMicros = 0;
      for (const row of rows) {
        whole(row.input);
        whole(row.output);
        estimateMicros = whole(estimateMicros + whole(row.micros));
      }
      return { estimateMicros: rows.length ? estimateMicros : null, rows };
    },
  };
}

export async function clerkIdentity(auth, client) {
  const { sessionId, userId, orgId } = await auth();
  requireId(orgId);
  requireId(userId);
  requireId(sessionId);
  const [session, list] = await Promise.all([
    client.sessions.getSession(sessionId),
    client.organizations.getOrganizationMembershipList({
      organizationId: orgId,
      userId: [userId],
      limit: 1,
    }),
  ]);
  if (
    session.id !== sessionId ||
    session.status !== "active" ||
    session.userId !== userId ||
    session.lastActiveOrganizationId !== orgId ||
    !list.data.some(
      (m) => m.organization.id === orgId && m.publicUserData?.userId === userId,
    )
  )
    throw Error("Access denied");
  return { tenant: orgId, userId };
}

export async function supabaseIdentity(client, token, tenant) {
  requireId(tenant);
  if (!token) throw Error("Access denied");
  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user?.id) throw Error("Access denied");
  const userId = requireId(data.user.id);
  const member = await client
    .from("memberships")
    .select("tenant")
    .eq("user_id", userId)
    .eq("tenant", tenant)
    .maybeSingle();
  if (member.error || member.data?.tenant !== tenant)
    throw Error("Access denied");
  return { tenant, userId };
}

// One dedicated Langfuse project per tenant. Never sum unfiltered shared projects.
export async function langfuseDay(
  { origin, publicKey, secret },
  day,
  send = fetch,
) {
  const root = new URL(origin);
  if (
    root.protocol !== "https:" ||
    root.origin !== origin ||
    !publicKey ||
    !secret
  )
    throw Error("Invalid project configuration");
  const [fromTimestamp, toTimestamp] = windowFor(day);
  const url = new URL("/api/public/v2/metrics", root);
  url.searchParams.set(
    "query",
    JSON.stringify({
      view: "observations",
      dimensions: [],
      timeDimension: { granularity: "day" },
      metrics: [
        { measure: "totalCost", aggregation: "sum" },
        { measure: "count", aggregation: "count" },
      ],
      filters: [],
      fromTimestamp,
      toTimestamp,
    }),
  );
  const response = await send(url, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization:
        "Basic " + Buffer.from(publicKey + ":" + secret).toString("base64"),
    },
  });
  if (!response.ok) throw Error("Langfuse metrics unavailable");
  const { data } = await response.json();
  if (!Array.isArray(data)) throw Error("Invalid project metrics");
  let seen = false,
    amount = null;
  for (const row of data) {
    const time =
      typeof row?.time_dimension === "string"
        ? Date.parse(row.time_dimension)
        : NaN;
    // Some servers include the next day's midnight.
    if (time === Date.parse(toTimestamp)) continue;
    if (time !== Date.parse(fromTimestamp) || seen)
      throw Error("Ambiguous project metrics");
    seen = true;
    if (whole(row.count_count) > 0 && row.sum_totalCost !== null)
      amount = nonNegative(row.sum_totalCost);
    else if (row.sum_totalCost !== null && row.sum_totalCost !== 0)
      throw Error("Invalid project metrics");
  }
  return amount;
}

// Use a read-only pg pool against LiteLLM's PostgreSQL database. Its startTime
// column is a Prisma DateTime (UTC timestamp without time zone).
export async function liteLLMDay(pg, teamId, day) {
  const [from, to] = windowFor(day);
  const {
    rows: [row],
  } = await pg.query(
    `SELECT count(*)::text AS attempts,
      sum(spend) AS amount, bool_and(spend IS NOT NULL AND spend >= 0) AS complete
      FROM "LiteLLM_SpendLogs" WHERE team_id=$1
      AND "startTime" >= $2::timestamp AND "startTime" < $3::timestamp`,
    [requireId(teamId), from, to],
  );
  if (typeof row?.attempts !== "string" || !/^\d+$/.test(row.attempts))
    throw Error("Invalid attempt count");
  const attempts = whole(Number(row.attempts));
  return {
    attempts,
    amount: attempts && row.complete === true ? nonNegative(row.amount) : null,
  };
}

export async function stripePaidCents(stripe, { customer, invoice, live }) {
  requireId(customer);
  requireId(invoice);
  const item = await stripe.invoices.retrieve(invoice);
  if (
    item.id !== invoice ||
    item.customer !== customer ||
    typeof live !== "boolean" ||
    item.livemode !== live ||
    item.status !== "paid" ||
    item.currency !== "usd"
  )
    throw Error("No matching paid USD invoice");
  return whole(item.amount_paid);
}

// Resolve provider bindings on the server. Never use a team, project or
// customer supplied by the browser. Discard results if access changes in flight.
export async function report(authorize, store, bindings, day) {
  const { tenant, userId } = await authorize();
  requireId(tenant);
  requireId(userId);
  const sources = bindings.get(tenant);
  if (!sources) throw Error("Access denied");
  const local = store.summarize(tenant, day);
  const [projectUSD, gateway, paidCents] = await Promise.all([
    sources.project(day),
    sources.gateway(day),
    sources.invoice(),
  ]);
  const current = await authorize();
  if (current.tenant !== tenant || current.userId !== userId)
    throw Error("Access changed");
  return { day, ...local, projectUSD, gateway, paidCents };
}
