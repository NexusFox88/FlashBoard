#!/usr/bin/env node
// Synthetic tutorial data only; never opens or modifies a user's database.
import { DatabaseSync } from "node:sqlite";
import { mkdir, open, unlink } from "node:fs/promises";
import { resolve, dirname } from "node:path";
const target = process.argv[2];
let created = false;
let db;
try {
  if (!target || process.argv.length !== 3) throw new Error("arguments");
  const path = resolve(target);
  await mkdir(dirname(path), { recursive: true });
  const file = await open(path, "wx", 0o644);
  await file.close();
  created = true;
  db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE orders (
      id INTEGER PRIMARY KEY, tenant_id TEXT NOT NULL,
      ordered_at TEXT NOT NULL, country TEXT NOT NULL,
      revenue INTEGER NOT NULL
    );
    INSERT INTO orders VALUES
      (1, 'acme', '2026-01-05', 'US', 1200),
      (2, 'acme', '2026-01-18', 'GB', 800),
      (3, 'acme', '2026-02-02', 'US', 1400),
      (4, 'acme', '2026-02-19', 'GB', 600),
      (5, 'beta', '2026-01-12', 'US', 9000);
  `);
  db.close();
  db = undefined;
  console.log(
    JSON.stringify({
      created: true,
      synthetic: true,
      schema: "main",
      table: "orders",
      expected: {
        allRevenue: 13000,
        acmeRevenue: 4000,
        acmeUSRevenue: 2600,
        betaRevenue: 9000,
      },
    }),
  );
} catch (error) {
  db?.close();
  if (created) await unlink(resolve(target)).catch(() => {});
  console.error(
    JSON.stringify({
      error: {
        code: error.code === "EEXIST" ? "SOURCE_EXISTS" : "DEMO_SOURCE_ERROR",
        message:
          "Provide a new SQLite file path. Existing files are never replaced.",
      },
    }),
  );
  process.exitCode = 1;
}
