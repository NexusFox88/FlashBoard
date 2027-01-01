import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

// Social, Video and Forum scores. Split into individual events below.
import scores from "./scores.json" with { type: "json" };

export async function fixture() {
  const url = process.env.RANKING_TEST_PG;
  const db = url
    ? new pg.Pool({ connectionString: url, max: 1, idleTimeoutMillis: 0 })
    : new PGlite();
  await db.query(`CREATE TEMP TABLE demo_engagements (
    workspace text, user_id text, platform text, likes int, shares int, comments int, views int
  )`);
  const events = [];
  for (const { user, Social, Video, Forum } of scores) {
    const values = [Social, Video, Forum];
    values.forEach((score, i) => {
      if (!score) return;
      const platform = ["Social", "Video", "Forum"][i];
      events.push(
        ["studio", user, platform, 3, 2, 1, score - 10],
        ["studio", user, platform, 4, null, 0, 0],
      );
    });
  }
  events.push(
    ["other", "Outside", "Forum", 5000, 0, 0, 0],
    ["studio", null, "Video", 4000, 0, 0, 0],
  );
  const groups = events.map(
    (row, i) =>
      "(" + row.map((_, j) => "$" + (i * row.length + j + 1)).join(",") + ")",
  );
  await db.query(
    "INSERT INTO pg_temp.demo_engagements VALUES " + groups.join(","),
    events.flat(),
  );
  return {
    query: db.query.bind(db),
    close: () => (url ? db.end() : db.close()),
  };
}

// Independent reference implementation for the existing GET endpoints.
// Keep this small-data oracle out of a production hot path.
export async function reference(db, workspace, platform = null) {
  const { rows } = await db.query(
    "SELECT * FROM pg_temp.demo_engagements WHERE workspace=$1",
    [workspace],
  );
  const users = new Map(),
    platforms = new Map();
  for (const row of rows) {
    if (row.user_id === null || (platform && row.platform !== platform))
      continue;
    const points = ["likes", "shares", "comments", "views"].reduce(
      (n, k) => n + (row[k] ?? 0),
      0,
    );
    users.set(row.user_id, (users.get(row.user_id) ?? 0) + points);
    const aggregate = platforms.get(row.platform) ?? {
      platform: row.platform,
      total_likes: 0,
      total_comments: 0,
      total_shares: 0,
      total_views: 0,
    };
    for (const key of ["likes", "shares", "comments", "views"])
      aggregate["total_" + key] += row[key] ?? 0;
    platforms.set(row.platform, aggregate);
  }
  return {
    top_users: [...users]
      .map(([user_id, total_engagement]) => ({ user_id, total_engagement }))
      .sort(
        (a, b) =>
          b.total_engagement - a.total_engagement ||
          (a.user_id < b.user_id ? -1 : 1),
      )
      .slice(0, 10),
    platforms: [...platforms]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([, stats]) => stats),
  };
}
