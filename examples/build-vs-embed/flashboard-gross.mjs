import { randomBytes } from "node:crypto";
import { createClient } from "@flash_board/client";

export async function create({ baseUrl, adminToken, origin }) {
  const viewerFetch = (input, init = {}) => {
    const headers = new Headers(
      input instanceof Request ? input.headers : undefined,
    );
    if (init.headers) {
      new Headers(init.headers).forEach((value, name) =>
        headers.set(name, value),
      );
    }
    headers.set("Origin", origin);
    return fetch(input, { ...init, headers });
  };

  const admin = createClient({ baseUrl, token: adminToken });
  const connection = await admin.createConnection({
    name: "Analytics connection",
    connectionString: "sqlite:///sources/bench.db",
  });
  const dataset = await admin.createDataset({
    name: "Orders",
    connectionId: connection.id,
    schema: "main",
    table: "orders",
    columns: ["id", "tenant", "country", "gross", "refund", "net"],
  });
  const dashboard = await admin.createDashboard({
    title: "Revenue by country",
    filters: [{ field: "country", label: "Country", type: "text" }],
    charts: [
      {
        id: "sales",
        type: "bar",
        title: "Revenue by country",
        x: "country",
        y: "revenue",
        query: {
          datasetId: dataset.id,
          dimensions: ["country"],
          metrics: [{ field: "gross", op: "sum", as: "revenue" }],
        },
      },
    ],
  });

  const tickets = new Map();
  const generations = new Map();
  const revocations = new Map();
  let closed = false;

  function assertOpen() {
    if (closed) throw new Error("Analytics backend is closed");
  }

  function sweepExpired() {
    const now = Date.now();
    for (const [ticket, session] of tickets) {
      if (session.expiresAt <= now) tickets.delete(ticket);
    }
  }

  async function issue({ tenant, accessKey }) {
    assertOpen();
    if (
      typeof tenant !== "string" ||
      !tenant ||
      typeof accessKey !== "string" ||
      !accessKey
    ) {
      throw new TypeError("A tenant and access key are required");
    }
    const pendingRevocation = revocations.get(accessKey);
    if (pendingRevocation) await pendingRevocation;
    assertOpen();
    const generation = generations.get(accessKey) ?? 0;
    const expiresAt = Date.now() + 300_000;
    const embed = await admin.createEmbed(dashboard.id, {
      accessKey,
      expiresIn: 300,
      allowedOrigins: [origin],
      rowFilters: [{ field: "tenant", op: "eq", value: tenant }],
      permissions: { filters: true, exportCsv: true },
    });
    assertOpen();
    if (
      (generations.get(accessKey) ?? 0) !== generation ||
      expiresAt <= Date.now()
    ) {
      throw new Error("Session was revoked or expired during issuance");
    }
    if (typeof embed.token !== "string" || !embed.token) {
      throw new Error("Invalid embed session");
    }
    sweepExpired();
    let ticket;
    do {
      ticket = randomBytes(32).toString("base64url");
    } while (tickets.has(ticket));
    tickets.set(ticket, {
      accessKey,
      generation,
      expiresAt,
      token: embed.token,
    });
    return ticket;
  }

  async function read(ticket, country, csv) {
    assertOpen();
    if (country !== null && country !== "US" && country !== "GB") {
      throw new TypeError("Invalid country");
    }
    if (typeof csv !== "boolean") throw new TypeError("csv must be a boolean");
    const session =
      typeof ticket === "string" ? tickets.get(ticket) : undefined;
    if (
      !session ||
      session.expiresAt <= Date.now() ||
      (generations.get(session.accessKey) ?? 0) !== session.generation
    ) {
      if (typeof ticket === "string") tickets.delete(ticket);
      throw new Error("Invalid, expired, or revoked ticket");
    }
    const viewer = createClient({
      baseUrl,
      token: session.token,
      fetch: viewerFetch,
    });
    const filters =
      country === null ? [] : [{ field: "country", op: "eq", value: country }];
    const result = csv
      ? await viewer.exportChart(dashboard.id, "sales", filters)
      : await viewer.queryChart(dashboard.id, "sales", filters);
    if (
      closed ||
      session.expiresAt <= Date.now() ||
      tickets.get(ticket) !== session ||
      (generations.get(session.accessKey) ?? 0) !== session.generation
    ) {
      throw new Error("Invalid, expired, or revoked ticket");
    }
    if (csv) return result.content;
    return result.rows.map(({ country: rowCountry, revenue }) => ({
      country: rowCountry,
      revenue,
    }));
  }

  async function revoke(accessKey) {
    assertOpen();
    if (typeof accessKey !== "string" || !accessKey)
      throw new TypeError("An access key is required");
    generations.set(accessKey, (generations.get(accessKey) ?? 0) + 1);
    for (const [ticket, session] of tickets) {
      if (session.accessKey === accessKey) tickets.delete(ticket);
    }
    const previous = revocations.get(accessKey);
    const operation = (async () => {
      if (previous) await previous.catch(() => {});
      await admin.revokeEmbedSessions(dashboard.id, { accessKey });
    })();
    revocations.set(accessKey, operation);
    try {
      await operation;
    } finally {
      if (revocations.get(accessKey) === operation)
        revocations.delete(accessKey);
    }
  }

  async function close() {
    closed = true;
    tickets.clear();
    generations.clear();
  }

  return { issue, read, revoke, close };
}
