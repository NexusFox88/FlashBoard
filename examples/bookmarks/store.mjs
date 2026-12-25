// Server only. principal must come from the host's current authorization check.
// Pass null for an expired login, revoked account or inaccessible dashboard.
import { randomUUID } from "node:crypto";
import { viewerBookmarkSchema } from "@flash_board/schema";

export function privateBookmarks(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS private_views (
    ref TEXT PRIMARY KEY, tenant TEXT NOT NULL, owner TEXT NOT NULL,
    dashboard TEXT NOT NULL, body TEXT NOT NULL)`);
  const insert = db.prepare("INSERT INTO private_views VALUES (?,?,?,?,?)");
  const read = db.prepare(
    "SELECT body FROM private_views WHERE ref=? AND tenant=? AND owner=? AND dashboard=?",
  );
  function allowed(principal, id) {
    return [principal?.userId, principal?.tenantId, id].every(
      (k) => typeof k === "string" && k.trim().length > 0,
    );
  }
  return {
    save(principal, id, input) {
      if (!allowed(principal, id)) throw new Error("ACCESS_DENIED");
      const parsed = viewerBookmarkSchema.safeParse(input);
      if (!parsed.success || parsed.data.dashboardId !== id)
        throw new Error("INVALID_BOOKMARK");
      const body = JSON.stringify(parsed.data);
      if (Buffer.byteLength(body) > 65536)
        throw new Error("BOOKMARK_TOO_LARGE");
      const ref = randomUUID();
      insert.run(ref, principal.tenantId, principal.userId, id, body);
      return ref;
    },
    load(principal, id, ref) {
      if (!allowed(principal, id) || typeof ref !== "string") return null;
      const row = read.get(ref, principal.tenantId, principal.userId, id);
      return row ? viewerBookmarkSchema.parse(JSON.parse(row.body)) : null;
    },
  };
}
