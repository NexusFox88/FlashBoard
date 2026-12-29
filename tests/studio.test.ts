import { previewURL, liveComponent } from "../apps/showcase/src/studio-api.js";
import { parseJSON, jsonSource } from "../apps/showcase/src/studio-live.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { mkdtemp, rm, readFile } from "node:fs/promises";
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

test("API preview allows only a read-only public URL with numeric pagination", () => {
  for (const bad of [
    "ftp://example.com/data",
    "file:///tmp/demo",
    "http://example.com/data",
    "https://demo:token@example.com/",
    "https://example.com/report?api_key=abc",
    "https://example.com/report?page=1&page=2",
    "https://example.com/report?limit=1001",
    "https://example.com/report?limit=10#token",
    "http://localhost.example.com/report",
    "https://example.com/report?%61ccessToken=123",
    "data:application/json,[]",
  ])
    assert.throws(() => previewURL(bad));
  for (const ok of [
    "http://localhost:8765/events?page=1&limit=1000",
    "http://[::1]/r?skip=4",
    "https://example.com/data?offset=50&page_size=100",
  ])
    assert.equal(previewURL(ok).href, ok);
});
test("Nested JSON projects only named fields and validates every mapped row", () => {
  const input = {
    payload: {
      events: [
        { geo: { region: "X" }, metrics: { net: 99 }, secret: "Private" },
      ],
    },
  };
  const mapping = {
    rows: "payload.events",
    columns: "market=geo.region, sales=metrics.net",
  };
  const got = jsonSource(input, mapping);
  assert.deepEqual(got.rows, [{ market: "X", sales: 99 }]);
  for (const columns of [
    "x=__proto__.secret",
    "__proto__=geo.region",
    "toString=metrics.net",
    "x=geo.region,x=metrics.net",
    "x=metrics.notfound",
    "x=metrics",
  ])
    assert.throws(() => jsonSource(input, { ...mapping, columns }));
  assert.throws(() => parseJSON("broken"));
});
test("Live React compiles for CSV, JSON, usage and API data without a private row, title or filter value", async () => {
  const runtime = await readFile(
    new URL("../apps/showcase/src/studio-live.tsx", import.meta.url),
    "utf8",
  );
  for (const input of [
    "region,price\nPrivateX,87951",
    '[{"region":"PrivateX","price":87951}]',
    '[{"region":"PrivateX","usage":{"inputTokens":87951}}]',
  ]) {
    const source = parseRows(input);
    const config = {
      ...defaults(source),
      title: "PrivateTitle",
      filter: "region",
      match: JSON.stringify("PrivateX"),
    };
    const { props } = analyze(source, config, "PrivateId");
    const code = liveComponent(runtime, props, config, {
      rows: "",
      columns: "",
    });
    assert.doesNotMatch(code, /PrivateX|87951|PrivateTitle|PrivateId/);
    transformSync(code, { loader: "tsx" });
  }
});
