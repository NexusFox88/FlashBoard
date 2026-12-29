// One disposable database. The portal and the BI reader have separate grants.
import { randomBytes, scrypt } from "node:crypto";
import { promisify } from "node:util";
import { Client } from "pg";
import { createClient } from "@flash_board/client";

export async function derive(secret, salt) {
  return promisify(scrypt)(secret, salt, 64, {
    N: 32768,
    r: 8,
    p: 3,
    maxmem: 64 * 1024 ** 2,
  });
}

export async function seed(pg, passwords) {
  const portal = randomBytes(32).toString("hex");
  const reporter = randomBytes(32).toString("hex");
  const db = new Client(pg);
  await db.connect();
  try {
    // Both role passwords above are freshly generated hex, never user input.
    await db.query(`
      CREATE ROLE portal LOGIN PASSWORD '${portal}';
      CREATE ROLE reporter LOGIN PASSWORD '${reporter}';
      ALTER ROLE reporter SET default_transaction_read_only = on;
      CREATE TABLE people (person text PRIMARY KEY, salt bytea NOT NULL, verifier bytea NOT NULL);
      CREATE TABLE membership (
        person text NOT NULL REFERENCES people(person), tenant text NOT NULL,
        role text NOT NULL CHECK(role IN ('owner','viewer')), enabled boolean NOT NULL DEFAULT true,
        PRIMARY KEY (person, tenant)
      );
      CREATE TABLE logins (
        id text PRIMARY KEY, person text NOT NULL, tenant text NOT NULL,
        expires_at timestamptz NOT NULL DEFAULT now()+interval '30 minutes',
        FOREIGN KEY(person,tenant) REFERENCES membership(person,tenant)
      );
      CREATE TABLE orders (id integer PRIMARY KEY, tenant text NOT NULL, market text NOT NULL, amount integer NOT NULL);
      INSERT INTO orders VALUES
        (1,'north','US',1600),(2,'north','GB',1400),(3,'north','US',1000),
        (4,'paper','US',5200),(5,'paper','GB',3800);
      GRANT SELECT ON people, membership TO portal;
      GRANT UPDATE(enabled) ON membership TO portal;
      GRANT SELECT,INSERT,DELETE,UPDATE ON logins TO portal;
      GRANT SELECT ON orders TO reporter;
    `);
    for (const [person, password] of Object.entries(passwords)) {
      const salt = randomBytes(16);
      await db.query("INSERT INTO people VALUES ($1,$2,$3)", [
        person,
        salt,
        await derive(password, salt),
      ]);
    }
    await db.query(`
      INSERT INTO membership(person,tenant,role) VALUES
        ('alex','north','owner'),('alex','paper','owner'),('sam','north','viewer')
    `);
    return { portal, reporter };
  } finally {
    await db.end();
  }
}

export async function provision(baseUrl, token, database) {
  const admin = createClient({ baseUrl, token });
  const { id: connectionId } = await admin.createConnection({
    name: "Sales",
    connectionString: database,
  });
  const { id: datasetId } = await admin.createDataset({
    name: "Orders",
    connectionId,
    schema: "public",
    table: "orders",
    columns: ["id", "tenant", "market", "amount"],
  });
  const view = await admin.createSemanticView({
    name: "Order revenue",
    datasetId,
    grain: { kind: "rows", keys: ["id"] },
    dimensions: [{ field: "market", label: "Market", type: "string" }],
    metrics: [
      {
        kind: "aggregate",
        id: "revenue",
        label: "Revenue",
        op: "sum",
        field: "amount",
        format: { style: "currency", currency: "USD", precision: 0 },
      },
    ],
  });
  const query = {
    datasetId,
    semantic: { viewId: view.id, metrics: ["revenue"] },
  };
  const { id: dashboardId } = await admin.createDashboard({
    title: "Order revenue · USD",
    permissions: { filters: true },
    filters: [{ field: "market", label: "Market", type: "text" }],
    charts: [
      { id: "revenue", type: "metric", title: "Revenue", y: "revenue", query },
      {
        id: "markets",
        type: "bar",
        title: "By market",
        x: "market",
        y: "revenue",
        query: { ...query, dimensions: ["market"] },
      },
    ],
  });
  const issuance = await admin.createServiceCredential({
    name: "Customer portal",
    connectionIds: [connectionId],
    scopes: ["embeds:write"],
    expiresIn: 3600,
  });
  return { baseUrl, dashboardId, token: issuance.token };
}
