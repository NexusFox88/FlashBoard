// Run with Node 24. This fixture lives in memory and never opens a port.
import { DatabaseSync } from "node:sqlite";
import { createDashboard } from "@flash_board/sdk";
import { model } from "@flash_board/sdk/example";

const db = new DatabaseSync(":memory:");
db.exec(`CREATE TABLE support_daily(
  workspace TEXT, day TEXT, channel TEXT,
  received INTEGER, assessed INTEGER, automated INTEGER,
  PRIMARY KEY(workspace, day, channel)
);
INSERT INTO support_daily VALUES
  ('one','2026-12-01','Discord',8,8,1),
  ('one','2026-12-02','Slack',2,2,2),
  ('one','2026-12-03','Widget',1,0,0),
  ('two','2026-12-01','Private',900,900,900);`);

const memberships = new Map([["alex", "one"]]);
const report = createDashboard(
  { ...model, dialect: "sqlite", source: { ...model.source, schema: "main" } },
  {
    authorize(userId) {
      const workspace = memberships.get(userId);
      return workspace ? { workspace } : null;
    },
    async execute({ text, values }) {
      return db.prepare(text).all(...values);
    },
  },
);

try {
  const all = await report.run("alex");
  const slack = await report.run("alex", {
    filters: [{ field: "channel", op: "eq", value: "Slack" }],
  });
  for (const [name, data] of [
    ["All", all],
    ["Slack", slack],
  ]) {
    const [volume, , rate] = data.charts;
    console.log(
      name,
      volume.data.rows[0].tickets,
      "requests",
      rate.data.rows[0].rate * 100 + "% automated",
    );
  }
  memberships.delete("alex");
  await report.run("alex").then(
    () => {
      throw Error("Expected access denial");
    },
    (error) => {
      if (error.status !== 403) throw error;
      console.log(error.status, error.code);
    },
  );
} finally {
  db.close();
}
