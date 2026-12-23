import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";

export async function create(options) {
  if (!options || typeof options.dbPath !== "string") {
    throw new TypeError("options.dbPath must be a string");
  }

  const db = new DatabaseSync(options.dbPath, { readOnly: true });
  const sessions = new Map();
  let closed = false;

  let allCountries;
  let oneCountry;
  try {
    allCountries = db.prepare(
      "SELECT country, SUM(gross) AS revenue FROM orders WHERE tenant = ? GROUP BY country ORDER BY country",
    );
    oneCountry = db.prepare(
      "SELECT country, SUM(gross) AS revenue FROM orders WHERE tenant = ? AND country = ? GROUP BY country ORDER BY country",
    );
  } catch (error) {
    db.close();
    throw error;
  }

  function ensureOpen() {
    if (closed) throw new Error("Analytics backend is closed");
  }

  function issue({ tenant, accessKey } = {}) {
    ensureOpen();
    if (
      typeof tenant !== "string" ||
      tenant.length === 0 ||
      typeof accessKey !== "string" ||
      accessKey.length === 0
    ) {
      throw new TypeError("tenant and accessKey must be non-empty strings");
    }

    const now = Date.now();
    for (const [ticket, session] of sessions) {
      if (session.expiresAt <= now) sessions.delete(ticket);
    }

    let ticket;
    do {
      ticket = randomBytes(32).toString("base64url");
    } while (sessions.has(ticket));
    sessions.set(ticket, { tenant, accessKey, expiresAt: now + 300_000 });
    return ticket;
  }

  function read(ticket, country, csv) {
    ensureOpen();
    if (typeof ticket !== "string") throw new Error("Invalid ticket");
    const session = sessions.get(ticket);
    if (!session || session.expiresAt <= Date.now()) {
      sessions.delete(ticket);
      throw new Error("Invalid or expired ticket");
    }
    if (country !== null && country !== "US" && country !== "GB") {
      throw new TypeError("Invalid country");
    }
    if (typeof csv !== "boolean") throw new TypeError("csv must be a boolean");

    const rows =
      country === null
        ? allCountries.all(session.tenant)
        : oneCountry.all(session.tenant, country);
    const result = rows.map(({ country: code, revenue }) => ({
      country: code,
      revenue,
    }));
    if (!csv) return result;

    const escape = (value) => {
      const text = String(value);
      return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    return (
      "country,revenue\r\n" +
      result
        .map((row) => `${escape(row.country)},${escape(row.revenue)}\r\n`)
        .join("")
    );
  }

  function revoke(accessKey) {
    ensureOpen();
    if (typeof accessKey !== "string" || accessKey.length === 0) {
      throw new TypeError("accessKey must be a non-empty string");
    }
    for (const [ticket, session] of sessions) {
      if (session.accessKey === accessKey) sessions.delete(ticket);
    }
  }

  function close() {
    if (closed) return;
    closed = true;
    sessions.clear();
    db.close();
  }

  return { issue, read, revoke, close };
}
