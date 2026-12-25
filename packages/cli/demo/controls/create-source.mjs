// Synthetic orders, stored outside the private host. Never opens an existing database.
import { DatabaseSync } from "node:sqlite";
import { mkdir, open } from "node:fs/promises";
import { dirname, resolve } from "node:path";
const path = resolve(process.argv[2]);
await mkdir(dirname(path), { recursive: true });
await (await open(path, "wx", 0o644)).close();
const db = new DatabaseSync(path);
try {
  db.exec(`
    CREATE TABLE orders(id INTEGER PRIMARY KEY, tenant_id TEXT, day TEXT, market TEXT, amount INTEGER);
    INSERT INTO orders VALUES
      (101,'alpha','2026-03-10','US',120),
      (102,'alpha','2026-03-11','US',80),
      (103,'alpha','2026-02-10','US',100),
      (104,'alpha','2025-03-10','US',50),
      (105,'alpha','2026-03-10','EU',50),
      (106,'alpha','2026-02-10','EU',100),
      (107,'alpha','2025-03-10','EU',25),
      (901,'beta','2026-03-10','US',99999),
      (902,'beta','2026-02-10','US',99999);
  `);
} finally {
  db.close();
}
