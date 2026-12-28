import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import type { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";
import { createClient } from "@flash_board/client";
import { dashboardInputSchema } from "@flash_board/schema";
import { createServer } from "../apps/server/src/index.js";
import {
  parseRows,
  defaults,
  analyze,
  samples,
} from "../apps/showcase/src/studio-data.js";
import { component } from "../apps/showcase/src/studio-export.js";
import { transformSync } from "esbuild";

test("Playground imports, groups, generates TSX and exports valid chart definitions", () => {
  for (const [input, size, first] of [
    [samples.Sales, 12, 1450],
    [samples.Usage, 12, 22560],
    [samples.Regions, 6, 320],
    [samples.Signups, 6, 540],
    ['a,b\n"West, North",1\n"West, North",2', 1, 3],
    ["a\tb\nX\t12\nY\t", 2, 12],
    ["\uFEFFname;rating\r\nA;-0.8\r\nB;0.3", 2, -0.8],
    ['{"rows":[{"project":"A","n":1.5},{"project":"A","n":0.5}]}', 1, 2],
    ['[{"label":"</script><script>","cost":-3}]', 1, -3],
    [
      '[{"model":"A","prompt":"secret","totalUsage":{"inputTokens":42,"inputTokenDetails":{"cacheReadTokens":34}}}]',
      1,
      42,
    ],
    ['[{"segment":"A"},{"segment":"A"},{"segment":"B"}]', 2, 2],
    ["price\n1\n2\n3", 1, 6],
  ] as const) {
    const source = parseRows(input);
    const { props, dashboard } = analyze(source, defaults(source), "source");
    assert.equal(props.data.rowCount, size);
    assert.equal(props.data.rows[0].value, first);
    const code = component(props);
    assert.doesNotMatch(code, /secret|<\/script>/i);
    transformSync(code, { loader: "tsx" });
    dashboardInputSchema.parse(dashboard);
  }
});
test("Playground rejects unsupported input without silently truncating rows", () => {
  for (const text of [
    "[]",
    "a,a\n1,2",
    "a,b\n1,2,3",
    '[{"__proto__":2}]',
    '[{"cost":1e85}]',
    '[{"a":1},{"a":"1"}]',
    '[{"usage":{"inputTokens":-5}}]',
    "a,b\n" + "X,5\n".repeat(1001),
  ]) {
    assert.throws(() => parseRows(text));
  }
});
test("Downloaded dashboard definitions load on a real server and agree with the preview", async () => {
  const dir = await mkdtemp(join(tmpdir(), "chart-studio-"));
  const path = join(dir, "source.db");
  const writer = new Database(path);
  writer.exec(
    "CREATE TABLE orders (region TEXT, amount INTEGER, channel TEXT); INSERT INTO orders VALUES ('East', 22, 'Web'), ('East',38,'Web'), ('East',900,'Store'), ('West',45,'Web')",
  );
  writer.close();
  const token = randomBytes(32).toString("hex");
  const server = await createServer({
    dataDir: join(dir, "meta"),
    port: 0,
    publicAppUrl: "http://localhost:4173",
    adminToken: token,
    tokenSecret: randomBytes(32).toString("hex"),
    connectionKey: randomBytes(32).toString("base64"),
  });
  try {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const client = createClient({
      baseUrl: "http://127.0.0.1:" + (server.address() as AddressInfo).port,
      token,
    });
    const connection = await client.createConnection({
      name: "Orders",
      connectionString: "sqlite://" + path,
    });
    const dataset = await client.createDataset({
      name: "Orders",
      schema: "main",
      table: "orders",
      connectionId: connection.id,
      columns: ["region", "amount", "channel"],
    });
    const source = parseRows(
      "region,amount,channel\nEast,22,Web\nEast,38,Web\nEast,900,Store\nWest,45,Web",
    );
    for (const type of ["line", "bar", "table", "metric"] as const) {
      const { props, dashboard } = analyze(
        source,
        {
          ...defaults(source),
          type,
          filter: "channel",
          match: JSON.stringify("Web"),
        },
        dataset.id,
      );
      const saved = await client.createDashboard(
        JSON.parse(JSON.stringify(dashboard)),
      );
      const result = await client.queryChart(saved.id, "summary");
      assert.deepEqual(result.rows, props.data.rows);
    }
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});
