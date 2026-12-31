import sqlite from "sql.js";
import wasm from "sql.js/dist/sql-wasm-browser.wasm?url";
import {
  createDashboard,
  type DashboardResult,
  type DashboardModel,
} from "@flash_board/sdk";

export const model = {
  dialect: "sqlite",
  source: {
    schema: "main",
    table: "activity_logs",
    columns: ["id", "team_id", "user_id", "action"],
  },
  scope: ["team_id", "user_id"],
  grain: { kind: "rows", keys: ["id"] },
  dimensions: [
    { field: "action", label: "Action", type: "string", filterable: true },
  ],
  metrics: [
    { id: "total", kind: "aggregate", op: "count", label: "Events" },
    {
      id: "categories",
      kind: "aggregate",
      op: "count_distinct",
      field: "action",
      label: "Actions",
    },
  ],
  charts: [
    { id: "volume", title: "Events", type: "metric", metric: "total" },
    { id: "distinct", title: "Actions", type: "metric", metric: "categories" },
    {
      id: "breakdown",
      title: "Your activity",
      type: "bar",
      metric: "total",
      dimension: "action",
      limit: 200,
    },
  ],
} satisfies DashboardModel;

export type Run = {
  team: number;
  revoked: boolean;
  forged: boolean;
  expanded: boolean;
  action: string;
  index: number;
};
export type Output = {
  status: number;
  statements: { text: string; values: unknown[] }[];
  result?: DashboardResult;
};

export async function openSandbox() {
  const SQL = await sqlite({ locateFile: () => wasm });
  const db = new SQL.Database();
  db.run(
    "CREATE TABLE activity_logs(id INTEGER PRIMARY KEY,team_id INTEGER,user_id INTEGER,action TEXT)",
  );
  const write = db.prepare(
    "INSERT INTO activity_logs (team_id,user_id,action) VALUES (?,?,?)",
  );
  function add(team: number, user: number, action: string, count: number) {
    for (let i = 0; i < count; i++) write.run([team, user, action]);
  }
  add(1, 1, "SIGN_IN", 14);
  add(1, 1, "UPDATE_ACCOUNT", 4);
  add(1, 1, "UPDATE_PASSWORD", 7);
  add(1, 3, "TEAMMATE", 1);
  add(2, 1, "OTHER_TEAM", 1);
  add(2, 2, "SIGN_IN", 2);
  add(2, 2, "EXPORT", 5);
  write.free();
  let expanded = false;
  const report = createDashboard<Run & Pick<Output, "statements">>(model, {
    authorize: ({ team, revoked }) =>
      revoked ? null : { team_id: team, user_id: team },
    execute: async ({ text, values }, ctx) => {
      ctx.statements.push({ text, values });
      const stmt = db.prepare(text);
      try {
        stmt.bind(values as (number | string)[]);
        const rows = [];
        while (stmt.step()) rows.push(stmt.getAsObject());
        return rows;
      } finally {
        stmt.free();
      }
    },
  });
  return {
    definition: model,
    close: () => db.close(),
    async run(inputs: Run): Promise<Output> {
      if (expanded !== inputs.expanded) {
        db.run(
          inputs.expanded
            ? "WITH RECURSIVE series(n) AS (VALUES (1) UNION ALL SELECT n+1 FROM series WHERE n<201) INSERT INTO activity_logs(team_id,user_id,action) SELECT 1,1,printf('EVENT_%03d',n) FROM series"
            : "DELETE FROM activity_logs WHERE action LIKE 'EVENT_%'",
        );
        expanded = inputs.expanded;
      }
      const statements: Output["statements"] = [];
      const payload = inputs.forged
        ? { filters: [{ field: "team_id", op: "eq", value: 2 }] }
        : inputs.action
          ? { filters: [{ field: "action", op: "eq", value: inputs.action }] }
          : inputs.index
            ? { page: { chartId: "breakdown", index: inputs.index } }
            : {};
      const response = await report.handle(
        new Request("https://sandbox.invalid/report", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }),
        { ...inputs, statements },
      );
      const result = response.ok ? await response.json() : undefined;
      return { status: response.status, statements, result };
    },
  };
}
