import { createQueryDashboard } from "@flash_board/sdk";

// The host owns eligibility, scoring and the order of the top ten.
// In the demo this table is temporary, on a single dedicated connection.
export const topSQL = `
  WITH totals AS (
    SELECT workspace, user_id,
           sum(coalesce(likes, 0))::integer AS total_likes,
           sum(coalesce(shares, 0))::integer AS total_shares,
           sum(coalesce(comments, 0))::integer AS total_comments,
           sum(coalesce(views, 0))::integer AS total_views
    FROM pg_temp.demo_engagements
    WHERE workspace = $1 AND user_id IS NOT NULL
      AND ($2::text IS NULL OR platform = $2)
    GROUP BY workspace, user_id
  )
  SELECT *, (total_likes + total_shares + total_comments + total_views) AS total_engagement
  FROM totals
  ORDER BY total_engagement DESC, user_id::text COLLATE "C" ASC
  LIMIT 10`;

export function rankingReport(db, authorize) {
  return createQueryDashboard(
    {
      scope: ["workspace"],
      key: ["position"],
      dimensions: [{ field: "platform", type: "string", filterable: true }],
      metrics: { rankedUsers: (rows) => rows.length },
      charts: [
        {
          id: "top_users",
          type: "metric",
          title: "Top users",
          metric: "rankedUsers",
          details: [
            "user_id",
            "total_engagement",
            "total_likes",
            "total_shares",
            "total_comments",
            "total_views",
          ],
        },
      ],
    },
    {
      authorize,
      recheckAccess: true,
      async load({ scope, filters }) {
        const platform = filters[0]?.value ?? null;
        const { rows } = await db.query(topSQL, [scope.workspace, platform]);
        // The records view orders by key. Each row describes the chosen slice.
        return rows.map((row, i) => ({ ...row, position: i + 1, platform }));
      },
    },
  );
}

// A narrow route. The client can select only one platform, never a scope or SQL.
export function validRequest(input) {
  if (
    !input ||
    input.chartId !== "top_users" ||
    Object.keys(input).some((k) => !["chartId", "filters"].includes(k))
  )
    return false;
  const { filters } = input;
  if (!Array.isArray(filters) || filters.length > 1) return false;
  return filters.every(
    (f) =>
      f?.field === "platform" &&
      f.op === "eq" &&
      Object.keys(f).length === 3 &&
      ["Forum", "Social", "Video"].includes(f.value),
  );
}
