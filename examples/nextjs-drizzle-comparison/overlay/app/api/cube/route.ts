import { createDrizzleSemanticLayer, defineCube } from "drizzle-cube/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/drizzle";
import { activityLogs as log } from "@/lib/db/schema";
import { authorize } from "@/compare/access";

const layer = createDrizzleSemanticLayer({ drizzle: db });
layer.registerCube(
  defineCube("Activity", {
    sql: ({ securityContext: s }) => ({
      from: log,
      where: and(
        eq(log.teamId, s.team_id as number),
        eq(log.userId, s.user_id as number),
      ),
    }),
    measures: {
      total: { name: "total", type: "count", sql: log.id },
      categories: {
        name: "categories",
        type: "countDistinct",
        sql: log.action,
      },
    },
    dimensions: {
      action: { name: "action", type: "string", sql: log.action },
    },
  }),
);
const input = z
  .object({
    filters: z
      .array(
        z
          .object({
            field: z.literal("action"),
            op: z.literal("eq"),
            value: z.string().min(1).max(128),
          })
          .strict(),
      )
      .max(1)
      .optional(),
  })
  .strict();
export async function POST(request: Request) {
  const scope = await authorize();
  if (!scope) return Response.json({ error: "ACCESS_DENIED" }, { status: 403 });
  const body = input.safeParse(await request.json().catch(() => null));
  if (!body.success)
    return Response.json({ error: "INVALID_INPUT" }, { status: 400 });
  const filters = body.data.filters?.map((f) => ({
    member: "Activity.action",
    operator: "equals" as const,
    values: [f.value],
  }));
  const [summary, breakdown] = await Promise.all([
    layer.execute(
      { measures: ["Activity.total", "Activity.categories"], filters },
      scope,
    ),
    layer.execute(
      {
        measures: ["Activity.total"],
        dimensions: ["Activity.action"],
        filters,
        order: { "Activity.action": "asc" },
        limit: 1000,
      },
      scope,
    ),
  ]);
  return Response.json(
    { summary: summary.data, breakdown: breakdown.data },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
