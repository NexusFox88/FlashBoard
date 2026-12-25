import { Client as McpClient } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { verifyRelease } from "./release-manifest.mjs";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer as netServer } from "node:net";
import { createServer } from "../apps/server/dist/index.js";
if (!process.env.TEST_DATABASE_URL)
  throw new Error(
    "TEST_DATABASE_URL required; apply tests/fixture.sql to an isolated database first",
  );
const root = resolve(".");
if (process.argv.length > 3)
  throw new Error("Expected zero or one release directory argument");
const releaseDirectory = resolve(process.argv[2] ?? "release");
const release = await verifyRelease(releaseDirectory);
const dir = await mkdtemp(join(tmpdir(), "flashboard-distribution-"));
const admin = randomBytes(32).toString("hex");
let queryTime;
const server = await createServer(
  {
    adminToken: admin,
    tokenSecret: randomBytes(32).toString("hex"),
    connectionKey: randomBytes(32).toString("base64"),
    dataDir: join(dir, "state"),
    staticDir: join(root, "apps/playground/dist"),
    publicAppUrl: "http://localhost:4173",
    port: 0,
    sqlPython: process.env.SQL_PYTHON,
  },
  { queryClock: () => queryTime ?? Date.now() },
);
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
let host;
function run(command, args, env = {}, cwd = dir, expected = 0) {
  return new Promise((done, fail) => {
    const p = spawn(command, args, { cwd, env: { ...process.env, ...env } });
    let out = "",
      err = "";
    p.stdout.on("data", (b) => (out += b));
    p.stderr.on("data", (b) => (err += b));
    p.on("error", fail);
    p.on("close", (code) => {
      if (code !== expected) {
        let errorCode = "";
        try {
          const candidate = JSON.parse(err).error?.code;
          if (typeof candidate === "string" && /^[A-Z_]{1,64}$/.test(candidate))
            errorCode = `; code ${candidate}`;
        } catch {
          /* Non-JSON child output may contain credentials. */
        }
        return fail(
          new Error(
            `Command ${command} failed (${code}); stage ${args[1] ?? args[0]}${errorCode}; output withheld to protect credentials`,
          ),
        );
      }
      done({ out, err });
    });
  });
}
try {
  await writeFile(
    join(dir, "package.json"),
    ' {"private":true,"type":"module"}',
  );
  await run("npm", [
    "install",
    "--no-audit",
    "--no-fund",
    "@types/react@" +
      JSON.parse(
        await readFile(
          join(root, "node_modules/@types/react/package.json"),
          "utf8",
        ),
      ).version,
    ...release.packages.map((item) => join(releaseDirectory, item.filename)),
  ]);
  await run(process.execPath, [
    "--input-type=module",
    "-e",
    `
    import assert from 'node:assert/strict';
    import {readFile} from 'node:fs/promises';
    const sdk = await import('@flash_board/client');
    assert.equal(typeof sdk.createClient, 'function');
    const browserClient=sdk.createClient({baseUrl:'https://analytics.invalid',token:'fixture'});
    assert.equal(typeof browserClient.analyticsCatalog,'function');
    assert.equal(typeof browserClient.queryAnalytics,'function');
    const embed = await import('@flash_board/client/embed');
    assert.equal(typeof embed.createDashboard, 'function');
    const entry=new URL(import.meta.resolve('@flash_board/client/embed'));
    assert.ok((await readFile(new URL('../embed.d.mts',entry),'utf8')).includes('DashboardController'));
    const schema = await import('@flash_board/schema');
    const comparison = schema.resolveComparisonWindows({field:'ordered_at',type:'timestamp',timezone:'America/New_York',range:{kind:'current',unit:'month'}}, 'previous_period', Date.parse('2026-03-31T16:00:00Z'));
    assert.equal(comparison.previous.start, '2026-02-01T05:00:00Z');
    assert.equal(comparison.previous.end, '2026-03-01T05:00:00Z');
    assert.equal(comparison.clamped, true);
    const sdkEntry = new URL(import.meta.resolve('@flash_board/client'));
    assert.ok((await readFile(new URL('../README.md', sdkEntry), 'utf8')).includes('createEmbed'));
    const components = await import('@flash_board/react');
    assert.equal(typeof components.EmbeddedDashboard, 'function');
    assert.equal(typeof components.DashboardView, 'function');
    for(const name of ['MetricCard','Chart','DataTable','useChart','useAnalyticsQuery','useMetric','useExplanation','useFilters','useComparison','useDrilldown'])assert.equal(typeof components[name],'function',name);
    const css = new URL(import.meta.resolve('@flash_board/react/styles.css'));
    assert.ok((await readFile(css, 'utf8')).includes('.fb-dashboard'));
    assert.ok((await readFile(new URL('../README.md', css), 'utf8')).includes('@flash_board/react/styles.css'));
  `,
  ]);
  const app = join(dir, "app.tsx");
  await writeFile(
    app,
    await readFile(join(root, "examples/react-chart/app.tsx"), "utf8"),
  );
  await run(process.execPath, [
    join(root, "node_modules/typescript/bin/tsc"),
    "--noEmit",
    "--jsx",
    "react-jsx",
    "--strict",
    "--target",
    "ES2022",
    "--module",
    "ESNext",
    "--moduleResolution",
    "Bundler",
    "--skipLibCheck",
    app,
  ]);
  const { build } = await import("esbuild");
  const production = await build({
    entryPoints: [app],
    bundle: true,
    platform: "browser",
    jsx: "automatic",
    write: false,
    outdir: join(dir, "dist"),
    define: { "process.env.NODE_ENV": '"production"' },
  });
  for (const output of production.outputFiles)
    assert.doesNotMatch(
      output.text,
      /FLASHBOARD_ADMIN_TOKEN|better-sqlite3|node:fs|postgresql:\/\//,
    );
  const page = await fetch(base);
  assert.equal(page.status, 200);
  const builtHtml = await page.text();
  const bundle = builtHtml.match(/src="([^"]+\.js)"/);
  assert.ok(bundle);
  assert.equal((await fetch(new URL(bundle[1], base))).status, 200);
  assert.equal((await fetch(base + "/.env")).status, 404);
  const env = {
    FLASHBOARD_URL: base,
    FLASHBOARD_ADMIN_TOKEN: admin,
    FLASHBOARD_CONNECTION_STRING: process.env.TEST_DATABASE_URL,
    PG_CONNECTION_STRING: process.env.TEST_DATABASE_URL,
    FLASHBOARD_TOKEN: "",
    FLASHBOARD_ORIGIN: "",
  };
  const cli = async (args, overrides = {}) =>
    JSON.parse(
      (
        await run(
          process.execPath,
          [join(dir, "node_modules/@flash_board/cli/dist/index.js"), ...args],
          { ...env, ...overrides },
        )
      ).out,
    );
  const missingSuite = await run(
    process.execPath,
    [join(dir, "node_modules/@flash_board/cli/dist/index.js"), "test"],
    { FLASHBOARD_TEST_CONTEXT: "" },
    dir,
    2,
  );
  const missingReport = JSON.parse(missingSuite.out);
  assert.equal(missingReport.failures[0].reason, "TEST_CONFIGURATION");
  assert.equal(missingReport.exitCode, 2);
  assert.match(missingReport.summary, /suite.*project/);
  assert.ok(!missingReport.summary.includes(dir));
  await cli(["init", "host"]);
  assert.match(
    await readFile(join(dir, "host", "CLAUDE.md"), "utf8"),
    /AGENTS.md/,
  );
  assert.match(
    await readFile(join(dir, "host", "AGENTS.md"), "utf8"),
    /chart query[\s\S]*validationIssues/,
  );
  assert.match(
    await readFile(join(dir, "host", "AGENTS.md"), "utf8"),
    /USAGE_ERROR[\s\S]*details.usage/,
  );
  const rejected = await run(
    process.execPath,
    [join(dir, "node_modules/@flash_board/cli/dist/index.js"), "init", "host"],
    env,
    dir,
    1,
  );
  assert.equal(JSON.parse(rejected.err).error.code, "TARGET_EXISTS");
  await run(process.execPath, [join(root, "scripts/setup.mjs")], {}, dir);
  await run(process.execPath, [join(root, "scripts/setup.mjs")], {}, dir, 1);
  const setup = await readFile(join(dir, ".env"), "utf8");
  assert.match(setup, /CONNECTION_KEY=/);
  for (const [setting, value] of [
    [
      "PUBLIC_APP_URL",
      "https://operator:never-print-this@example.invalid/?private=yes",
    ],
    ["PORT", " "],
    ["PREVIOUS_TOKEN_SECRETS", "never-print-this"],
    ["MAX_HTTP_REQUESTS", "-1"],
    ["MAX_HTTP_CONNECTIONS", "1e3"],
    ["BODY_TIMEOUT_MS", "49"],
    ["CONNECTION_KEY", randomBytes(32).toString("base64") + "!"],
  ]) {
    const invalid = await run(
      process.execPath,
      ["--env-file=.env", join(root, "apps/server/dist/index.js")],
      {
        ADMIN_TOKEN: admin,
        TOKEN_SECRET: randomBytes(32).toString("hex"),
        CONNECTION_KEY: randomBytes(32).toString("base64"),
        [setting]: value,
      },
      dir,
      1,
    );
    assert.ok(invalid.err.includes(setting));
    assert.ok(!invalid.err.includes(value) || setting === "PORT");
    assert.ok(!invalid.err.includes("never-print-this"));
    await assert.rejects(stat(join(dir, ".data")));
  }
  const connected = await cli(["connect", "Distribution verification"]);
  const timezoneDataset = await cli([
    "datasets",
    "create",
    await input("timezone-dataset", {
      name: "Timezone verification",
      connectionId: connected.connection.id,
      schema: "public",
      table: "reporting_times",
      columns: ["occurred_at", "amount", "scenario", "tenant"],
    }),
  ]);
  const timezoneResult = await cli([
    "query",
    await input("timezone-query", {
      datasetId: timezoneDataset.id,
      timeDimensions: [
        {
          field: "occurred_at",
          grain: "hour",
          as: "period",
          timezone: "America/New_York",
        },
      ],
      metrics: [{ op: "sum", field: "amount", as: "total" }],
      filters: [
        { field: "scenario", op: "eq", value: "fall" },
        { field: "tenant", op: "eq", value: "alpha" },
      ],
      orderBy: [{ field: "period", direction: "asc" }],
    }),
  ]);
  assert.deepEqual(timezoneResult.timezones, { period: "America/New_York" });
  assert.deepEqual(
    timezoneResult.rows.map((row) => [
      new Date(row.period).toISOString(),
      Number(row.total),
    ]),
    [
      ["2026-11-01T05:00:00.000Z", 10],
      ["2026-11-01T06:00:00.000Z", 20],
      ["2026-11-01T07:00:00.000Z", 30],
    ],
  );
  const timeDrillDashboard = await cli([
    "dashboard",
    "create",
    await input("time-drill-dashboard", {
      title: "Repeated-hour drill",
      charts: [
        {
          id: "hours",
          title: "Hourly revenue",
          type: "line",
          x: "period",
          y: "total",
          query: {
            datasetId: timezoneDataset.id,
            timeDimensions: [
              {
                field: "occurred_at",
                grain: "hour",
                as: "period",
                timezone: "America/New_York",
              },
            ],
            metrics: [{ op: "sum", field: "amount", as: "total" }],
            filters: [{ field: "scenario", op: "eq", value: "fall" }],
          },
          drilldown: {
            time: { type: "timestamp", grains: [] },
            dimensions: [],
            details: {
              columns: ["occurred_at", "amount"],
              orderBy: [{ field: "occurred_at", direction: "asc" }],
            },
          },
        },
      ],
    }),
  ]);
  const timeDrillSession = await cli([
    "embed",
    timeDrillDashboard.id,
    await input("time-drill-policy", {
      allowedOrigins: ["http://localhost:4173"],
      rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
    }),
  ]);
  const timeDrillScope = {
    FLASHBOARD_ADMIN_TOKEN: "",
    FLASHBOARD_TOKEN: timeDrillSession.token,
    FLASHBOARD_ORIGIN: "http://localhost:4173",
  };
  for (const [hour, expected] of [
    ["05", 10],
    ["06", 20],
  ]) {
    const selection = await input(`hour-${hour}`, {
      drill: { values: [`2026-11-01T${hour}:00:00Z`], details: true },
    });
    const rows = await cli(
      ["chart", "query", timeDrillDashboard.id, "hours", selection],
      timeDrillScope,
    );
    assert.deepEqual(
      rows.rows.map((r) => Number(r.amount)),
      [expected],
    );
    const csv = join(dir, `hour-${hour}.csv`);
    await cli(
      ["chart", "export", timeDrillDashboard.id, "hours", csv, selection],
      timeDrillScope,
    );
    assert.ok((await readFile(csv, "utf8")).includes(`"${expected}"`));
    assert.ok(!(await readFile(csv, "utf8")).includes("99999"));
  }
  await cli(["dashboard", "delete", timeDrillDashboard.id]);
  const weekResult = await cli([
    "query",
    await input("week-query", {
      datasetId: timezoneDataset.id,
      timeDimensions: [
        {
          field: "occurred_at",
          grain: "week",
          as: "period",
          timezone: "America/New_York",
          weekStart: 7,
        },
      ],
      metrics: [{ op: "sum", field: "amount", as: "total" }],
      filters: [
        { field: "scenario", op: "eq", value: "spring_week" },
        { field: "tenant", op: "eq", value: "alpha" },
      ],
      orderBy: [{ field: "period", direction: "asc" }],
    }),
  ]);
  assert.deepEqual(
    weekResult.rows.map((row) => [
      new Date(row.period).toISOString(),
      Number(row.total),
    ]),
    [
      ["2026-03-01T05:00:00.000Z", 1],
      ["2026-03-08T05:00:00.000Z", 6],
      ["2026-03-15T04:00:00.000Z", 8],
    ],
  );
  const rangeResult = await cli([
    "query",
    await input("range-query", {
      datasetId: timezoneDataset.id,
      timeRange: {
        field: "occurred_at",
        type: "timestamp",
        timezone: "America/New_York",
        range: { kind: "absolute", start: "2026-03-08", end: "2026-03-15" },
      },
      metrics: [{ op: "sum", field: "amount", as: "total" }],
      filters: [
        { field: "scenario", op: "eq", value: "spring_week" },
        { field: "tenant", op: "eq", value: "alpha" },
      ],
    }),
  ]);
  assert.deepEqual(
    rangeResult.rows.map((row) => Number(row.total)),
    [6],
  );
  assert.equal(rangeResult.timeRange.start, "2026-03-08T05:00:00Z");
  assert.equal(rangeResult.timeRange.end, "2026-03-15T04:00:00Z");
  const dateDashboard = await cli([
    "dashboard",
    "create",
    await input("date-controls", {
      title: "Controlled reporting dates",
      dateFilters: [
        {
          id: "period",
          label: "Period",
          targets: [
            {
              chartId: "total",
              field: "occurred_at",
              type: "timestamp",
              timezone: "America/New_York",
            },
          ],
          defaultRange: {
            kind: "absolute",
            start: "2026-03-08",
            end: "2026-03-09",
          },
        },
      ],
      charts: [
        {
          id: "total",
          title: "Total",
          type: "metric",
          query: {
            datasetId: timezoneDataset.id,
            timeRange: {
              field: "occurred_at",
              type: "timestamp",
              timezone: "America/New_York",
              range: {
                kind: "absolute",
                start: "2026-03-08",
                end: "2026-03-15",
              },
            },
            metrics: [{ op: "sum", field: "amount", as: "total" }],
            filters: [{ field: "scenario", op: "eq", value: "spring_week" }],
          },
        },
      ],
    }),
  ]);
  const dateSession = await cli([
    "embed",
    dateDashboard.id,
    await input("date-policy", {
      allowedOrigins: ["http://localhost:4173"],
      rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
    }),
  ]);
  const dateEnv = {
    FLASHBOARD_TOKEN: dateSession.token,
    FLASHBOARD_ORIGIN: "http://localhost:4173",
  };
  assert.equal(
    Number(
      (await cli(["chart", "query", dateDashboard.id, "total"], dateEnv))
        .rows[0].total,
    ),
    2,
  );
  const dateInput = await input("date-selection", {
    dateFilters: {
      period: { kind: "absolute", start: "2026-03-09", end: "2026-03-15" },
    },
  });
  assert.equal(
    Number(
      (
        await cli(
          ["chart", "query", dateDashboard.id, "total", dateInput],
          dateEnv,
        )
      ).rows[0].total,
    ),
    4,
  );
  const dateCsv = join(dir, "date-controls.csv");
  await cli(
    ["chart", "export", dateDashboard.id, "total", dateCsv, dateInput],
    dateEnv,
  );
  assert.match(await readFile(dateCsv, "utf8"), /"4"/);
  queryTime = Date.parse("2026-03-15T03:59:00.001Z");
  for (const [range, expected] of [
    [{ kind: "current", unit: "month" }, 6],
    [{ kind: "rolling", unit: "hour", count: 24 }, 4],
    [
      {
        kind: "instant",
        start: "2026-03-08T05:00:00Z",
        end: "2026-03-09T04:00:00Z",
      },
      2,
    ],
  ]) {
    const selection = await input(`date-${range.kind}`, {
      dateFilters: { period: range },
    });
    const result = await cli(
      ["chart", "query", dateDashboard.id, "total", selection],
      dateEnv,
    );
    assert.equal(Number(result.rows[0].total), expected);
    assert.equal(result.timeRanges[0].rangeKind, range.kind);
    const exported = join(dir, `date-${range.kind}.csv`);
    await cli(
      ["chart", "export", dateDashboard.id, "total", exported, selection],
      dateEnv,
    );
    assert.match(await readFile(exported, "utf8"), new RegExp(`"${expected}"`));
  }
  queryTime = undefined;
  const comparisonDataset = await cli([
    "datasets",
    "create",
    await input("comparison-source", {
      name: "Comparison sales",
      connectionId: connected.connection.id,
      schema: "public",
      table: "comparison_sales",
      columns: ["occurred_at", "amount", "segment", "tenant"],
    }),
  ]);
  const comparisonDashboard = await cli([
    "dashboard",
    "create",
    await input("comparison-dashboard", {
      title: "Period comparison",
      dateFilters: [
        {
          id: "period",
          label: "Period",
          defaultRange: {
            kind: "absolute",
            start: "2026-03-01",
            end: "2026-04-01",
          },
          comparison: {
            baseline: {
              kind: "absolute",
              start: "2026-02-01",
              end: "2026-03-01",
            },
          },
          targets: [
            { chartId: "revenue", field: "occurred_at", type: "timestamp" },
          ],
        },
      ],
      charts: [
        {
          id: "revenue",
          title: "Revenue",
          type: "metric",
          y: "revenue",
          query: {
            datasetId: comparisonDataset.id,
            metrics: [{ op: "sum", field: "amount", as: "revenue" }],
            comparison: {
              range: {
                field: "occurred_at",
                type: "timestamp",
                range: {
                  kind: "absolute",
                  start: "2026-03-01",
                  end: "2026-04-01",
                },
              },
              baseline: {
                kind: "absolute",
                start: "2026-02-01",
                end: "2026-03-01",
              },
            },
          },
        },
      ],
    }),
  ]);
  const {
    id: comparisonId,
    createdAt: comparisonCreated,
    updatedAt: comparisonUpdated,
    ...comparisonDefinition
  } = comparisonDashboard;
  await cli([
    "dashboard",
    "update",
    comparisonId,
    await input("comparison-trend", {
      ...comparisonDefinition,
      charts: [
        ...comparisonDefinition.charts,
        {
          id: "trend",
          title: "Compared trend",
          type: "line",
          x: "period",
          series: [
            { field: "revenue", label: "Current" },
            { field: "revenue__previous", label: "Previous" },
          ],
          query: {
            ...comparisonDefinition.charts[0].query,
            comparison: {
              ...comparisonDefinition.charts[0].query.comparison,
              timeAlignment: "position",
            },
            timeDimensions: [
              { field: "occurred_at", grain: "day", as: "period" },
            ],
            orderBy: [
              { field: "period", direction: "asc", nulls: "last" },
              { field: "period__previous", direction: "asc", nulls: "last" },
            ],
          },
        },
      ],
    }),
    "--if-revision",
    comparisonUpdated,
  ]);
  const comparisonSession = await cli([
    "embed",
    comparisonDashboard.id,
    await input("comparison-policy", {
      allowedOrigins: ["http://localhost:4173"],
      rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
    }),
  ]);
  const comparisonEnv = {
    FLASHBOARD_TOKEN: comparisonSession.token,
    FLASHBOARD_ORIGIN: "http://localhost:4173",
  };
  const comparisonResult = await cli(
    ["chart", "query", comparisonDashboard.id, "revenue"],
    comparisonEnv,
  );
  assert.deepEqual(
    comparisonResult.columns.map((name) =>
      Number(comparisonResult.rows[0][name]),
    ),
    [230, 150, 80, 80 / 150],
  );
  assert.equal(comparisonResult.comparison.mode, "custom");
  const comparisonCsv = join(dir, "comparison.csv");
  await cli(
    ["chart", "export", comparisonDashboard.id, "revenue", comparisonCsv],
    comparisonEnv,
  );
  const comparisonText = await readFile(comparisonCsv, "utf8");
  assert.ok(
    comparisonText.includes(
      '"revenue__previous","revenue__change","revenue__change_rate"',
    ),
  );
  assert.ok(!comparisonText.includes("99999"));

  const comparisonSelection = await input("comparison-selection", {
    dateFilters: {
      period: {
        kind: "comparison",
        range: { kind: "absolute", start: "2026-02-01", end: "2026-03-01" },
        baseline: { kind: "absolute", start: "2026-03-01", end: "2026-04-01" },
      },
    },
  });
  const changedComparison = await cli(
    ["chart", "query", comparisonDashboard.id, "revenue", comparisonSelection],
    comparisonEnv,
  );
  assert.equal(Number(changedComparison.rows[0].revenue), 150);
  assert.equal(Number(changedComparison.rows[0].revenue__previous), 230);
  const changedCsv = join(dir, "comparison-selected.csv");
  await cli(
    [
      "chart",
      "export",
      comparisonDashboard.id,
      "revenue",
      changedCsv,
      comparisonSelection,
    ],
    comparisonEnv,
  );
  assert.deepEqual(
    (await readFile(changedCsv, "utf8"))
      .split("\r\n")[1]
      .slice(1, -1)
      .split('","')
      .slice(0, 3)
      .map((value) => Number(value.replace(/^'/, ""))),
    [150, 230, -80],
  );

  const comparisonTrend = await cli(
    ["chart", "query", comparisonDashboard.id, "trend"],
    comparisonEnv,
  );
  assert.equal(comparisonTrend.comparison.series.alignment, "position");
  assert.deepEqual(
    comparisonTrend.rows.map((row) => [
      row.period,
      row.period__previous,
      Number(row.revenue),
      row.revenue__previous === null ? null : Number(row.revenue__previous),
    ]),
    [
      ["2026-03-10T00:00:00Z", "2026-02-10T00:00:00Z", 150, 150],
      ["2026-03-11T00:00:00Z", "2026-02-11T00:00:00Z", 80, null],
    ],
  );
  const trendCsv = join(dir, "comparison-trend.csv");
  await cli(
    ["chart", "export", comparisonDashboard.id, "trend", trendCsv],
    comparisonEnv,
  );
  const trendText = await readFile(trendCsv, "utf8");
  assert.ok(trendText.includes('"period","period__previous"'));
  assert.ok(
    trendText.includes(
      '"2026-03-10T00:00:00Z","2026-02-10T00:00:00Z","150.00","150.00","0.00","0"',
    ),
  );
  const calendarDataset = await cli([
    "datasets",
    "create",
    await input("calendar-source", {
      name: "Calendar",
      connectionId: connected.connection.id,
      schema: "public",
      table: "calendar_sales",
      columns: ["occurred_at", "amount", "tenant"],
    }),
  ]);
  const calendarDashboard = await cli([
    "dashboard",
    "create",
    await input("calendar-dashboard", {
      title: "Filled dates",
      charts: [
        {
          id: "daily",
          title: "Daily revenue",
          type: "line",
          x: "day",
          y: "revenue",
          query: {
            datasetId: calendarDataset.id,
            timeSeries: { fill: "calendar" },
            windowMetrics: [
              { op: "running_sum", field: "revenue", as: "cumulative" },
              {
                op: "moving_average",
                field: "revenue",
                as: "average_2",
                periods: 2,
              },
            ],
            timeRange: {
              field: "occurred_at",
              type: "timestamp",
              range: {
                kind: "absolute",
                start: "2026-03-01",
                end: "2026-03-06",
              },
            },
            timeDimensions: [{ field: "occurred_at", grain: "day", as: "day" }],
            metrics: [
              { op: "sum", field: "amount", as: "revenue" },
              { op: "count", as: "orders" },
            ],
            orderBy: [{ field: "day", direction: "asc" }],
          },
        },
      ],
    }),
  ]);
  const calendarSession = await cli([
    "embed",
    calendarDashboard.id,
    await input("calendar-policy", {
      allowedOrigins: ["http://localhost:4173"],
      rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
    }),
  ]);
  const calendarEnv = {
    FLASHBOARD_TOKEN: calendarSession.token,
    FLASHBOARD_ORIGIN: "http://localhost:4173",
  };
  const filled = await cli(
    ["chart", "query", calendarDashboard.id, "daily"],
    calendarEnv,
  );
  assert.deepEqual(
    filled.rows.map((row) => [
      row.revenue === null ? null : Number(row.revenue),
      Number(row.orders),
      row.day__missing,
    ]),
    [
      [10, 1, false],
      [7, 1, false],
      [0, 1, false],
      [null, 1, false],
      [null, 0, true],
    ],
  );
  assert.deepEqual(
    filled.rows.map((row) => Number(row.cumulative)),
    [10, 17, 17, 17, 17],
  );
  assert.deepEqual(
    filled.rows.map((row) =>
      row.average_2 === null ? null : Number(row.average_2),
    ),
    [10, 8.5, 3.5, 0, null],
  );
  const calendarCsv = join(dir, "calendar.csv");
  await cli(
    ["chart", "export", calendarDashboard.id, "daily", calendarCsv],
    calendarEnv,
  );
  const calendarText = await readFile(calendarCsv, "utf8");
  assert.ok(calendarText.includes('"day__missing"'));
  assert.ok(calendarText.includes('"cumulative","average_2","day__missing"'));
  const calendarCells = calendarText
    .trim()
    .split("\r\n")
    .at(-1)
    .slice(1, -1)
    .split('","');
  assert.equal(calendarCells[0], "2026-03-05T00:00:00Z");
  assert.equal(Number(calendarCells[3]), 17);
  assert.equal(calendarCells[4], "");
  assert.equal(calendarCells[5], "true");
  assert.ok(!calendarText.includes("99999"));
  await cli(["dashboard", "delete", calendarDashboard.id]);
  await cli(["datasets", "delete", calendarDataset.id]);
  await cli(["dashboard", "delete", comparisonDashboard.id]);
  await cli(["datasets", "delete", comparisonDataset.id]);
  await cli(["dashboard", "delete", dateDashboard.id]);
  await cli(["datasets", "delete", timezoneDataset.id]);
  assert.ok(connected.catalog.tables.some((t) => t.name === "sales"));
  const invalidDelete = await run(
    process.execPath,
    [
      join(dir, "node_modules/@flash_board/cli/dist/index.js"),
      "connections",
      "delete",
      connected.connection.id,
      "--dry-run",
    ],
    env,
    dir,
    1,
  );
  assert.equal(invalidDelete.out, "");
  assert.equal(JSON.parse(invalidDelete.err).error.code, "USAGE_ERROR");
  assert.ok(
    (await cli(["connections", "list"])).some(
      (item) => item.id === connected.connection.id,
    ),
  );

  const connector = await cli([
    "connections",
    "connector",
    connected.connection.id,
  ]);
  assert.equal(connector.id, "postgres");
  assert.equal(connector.capabilities.maxRows, 1000);
  assert.ok(connector.capabilities.timeGrains.includes("month"));
  assert.ok(connector.capabilities.filterOperators.includes("not_in"));
  assert.ok(!JSON.stringify(connector).includes(process.env.TEST_DATABASE_URL));
  const updatePath = join(dir, "connection-update.json");
  await writeFile(
    updatePath,
    JSON.stringify({
      name: "Updated connection",
      connectionString: process.env.TEST_DATABASE_URL,
    }),
    { mode: 0o600 },
  );
  assert.deepEqual(
    await cli(["connections", "update", connected.connection.id, updatePath]),
    { id: connected.connection.id, name: "Updated connection" },
  );
  const beforeSetup = await cli(["connections", "list"]);
  const missingDatabase = new URL(process.env.TEST_DATABASE_URL);
  missingDatabase.pathname = `/flashboard_absent_${randomBytes(12).toString("hex")}`;
  const partial = await run(
    process.execPath,
    [
      join(dir, "node_modules/@flash_board/cli/dist/index.js"),
      "connect",
      "Repairable source",
    ],
    { ...env, FLASHBOARD_CONNECTION_STRING: missingDatabase.toString() },
    dir,
    1,
  );
  assert.equal(partial.out, "");
  assert.ok(!partial.err.includes(missingDatabase.toString()));
  const setupFailure = JSON.parse(partial.err).error;
  assert.equal(setupFailure.code, "CONNECTION_SETUP_INCOMPLETE");
  assert.equal(setupFailure.details.stage, "test");
  assert.equal(setupFailure.details.saved, true);
  const repairId = setupFailure.details.connectionId;
  assert.equal(
    (await cli(["connections", "list"])).length,
    beforeSetup.length + 1,
  );
  await cli(["connections", "update", repairId, updatePath]);
  assert.equal((await cli(setupFailure.details.resume[0])).ok, true);
  assert.ok(
    (await cli(setupFailure.details.resume[1])).tables.some(
      (table) => table.name === "sales",
    ),
  );
  assert.equal(
    (await cli(["connections", "list"])).length,
    beforeSetup.length + 1,
  );
  await cli(["connections", "delete", repairId]);
  async function input(name, data) {
    const file = join(dir, name + ".json");
    await writeFile(file, JSON.stringify(data));
    return file;
  }
  const invalidAuthoring = await input("invalid-authoring", {
    title: "Fixable",
    charts: [
      {
        id: "metric",
        title: "Metric",
        type: "metric",
        query: { datasetId: "d", metrics: [{ op: "sum", as: "total" }] },
      },
    ],
    "never-return-secret-key": "never-return-secret-value",
  });
  const authoringFailure = await run(
    process.execPath,
    [
      join(dir, "node_modules/@flash_board/cli/dist/index.js"),
      "dashboard",
      "validate",
      invalidAuthoring,
    ],
    env,
    dir,
    1,
  );
  const authoringError = JSON.parse(authoringFailure.err).error;
  assert.equal(authoringError.code, "VALIDATION_ERROR");
  assert.ok(
    authoringError.details.some(
      (issue) => issue.pointer === "/charts/0/query/metrics/0/field",
    ),
  );
  assert.ok(!authoringFailure.err.includes("never-return-secret"));
  const { default: Database } = await import("better-sqlite3");
  const sqlitePath = join(dir, "distribution.sqlite");
  const sqliteWriter = new Database(sqlitePath);
  sqliteWriter.exec(
    "CREATE TABLE events (country TEXT, amount INTEGER, tenant TEXT); INSERT INTO events VALUES ('US',1200,'alpha'),('CN',1800,'alpha'),('US',50,'alpha'),('US',99000,'beta')",
  );
  sqliteWriter.close();
  const connectorChecks = [];
  {
    const source = await cli([
      "datasets",
      "create",
      await input("lookup-source", {
        name: "Lookup orders",
        connectionId: connected.connection.id,
        schema: "public",
        table: "lookup_orders",
        columns: ["id", "tenant", "customer", "amount"],
      }),
    ]);
    const target = await cli([
      "datasets",
      "create",
      await input("lookup-target", {
        name: "Lookup customers",
        connectionId: connected.connection.id,
        schema: "public",
        table: "lookup_customers",
        columns: ["id", "tenant", "industry"],
      }),
    ]);
    const customer = await cli([
      "views",
      "create",
      await input("lookup-target-view", {
        name: "Customer industry",
        datasetId: target.id,
        grain: { kind: "rows", keys: ["tenant", "id"] },
        dimensions: [
          { field: "id", type: "number", label: "Customer" },
          { field: "tenant", type: "string", label: "Tenant" },
          { field: "industry", type: "string", label: "Industry" },
        ],
        metrics: [
          { id: "count", kind: "aggregate", op: "count", label: "Customers" },
        ],
      }),
    ]);
    const view = await cli([
      "views",
      "create",
      await input("lookup-source-view", {
        name: "Order value",
        datasetId: source.id,
        grain: { kind: "rows", keys: ["tenant", "id"] },
        dimensions: [
          { field: "id", type: "number", label: "Order" },
          { field: "tenant", type: "string", label: "Tenant" },
          { field: "customer", type: "number", label: "Customer" },
        ],
        where: { field: "amount", op: "gte", value: 0 },
        metrics: [
          {
            id: "revenue",
            kind: "aggregate",
            op: "sum",
            field: "amount",
            label: "Revenue",
          },
          { id: "orders", kind: "aggregate", op: "count", label: "Orders" },
          {
            id: "aov",
            kind: "ratio",
            numerator: "revenue",
            denominator: "orders",
            label: "Order value",
          },
        ],
        relationships: [
          {
            id: "customer",
            targetViewId: customer.id,
            cardinality: "many_to_one",
            on: [
              { source: "tenant", target: "tenant" },
              { source: "customer", target: "id" },
            ],
          },
        ],
      }),
    ]);
    const query = {
      datasetId: source.id,
      semantic: {
        viewId: view.id,
        metrics: ["revenue", "aov"],
        relatedDimensions: [
          { relationshipId: "customer", field: "industry", as: "sector" },
        ],
      },
      dimensions: ["sector"],
      orderBy: [{ field: "sector", direction: "asc", nulls: "last" }],
    };
    assert.equal(
      (await cli(["query", "validate", await input("lookup-query", query)]))
        .valid,
      true,
    );
    const dashboard = await cli([
      "dashboard",
      "create",
      await input("lookup-dashboard", {
        title: "Related industries",
        filters: [{ field: "sector", label: "Industry", type: "text" }],
        charts: [
          {
            id: "industries",
            title: "Revenue",
            type: "bar",
            x: "sector",
            y: "revenue",
            showExplanation: true,
            query,
          },
        ],
      }),
    ]);
    const session = await cli([
      "embed",
      dashboard.id,
      await input("lookup-policy", {
        allowedOrigins: ["http://localhost:4173"],
        rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
      }),
    ]);
    const scoped = {
      FLASHBOARD_ADMIN_TOKEN: "",
      FLASHBOARD_TOKEN: session.token,
      FLASHBOARD_ORIGIN: "http://localhost:4173",
    };
    const result = await cli(
      ["chart", "query", dashboard.id, "industries"],
      scoped,
    );
    assert.deepEqual(
      result.rows.map((r) => [r.sector, Number(r.revenue), Number(r.aov)]),
      [
        ["Retail", 40, 40],
        ["Software", 30, 15],
        [null, 12, 6],
      ],
    );
    assert.equal(
      (await cli(["views", "usage", customer.id])).usages[0].dashboardId,
      dashboard.id,
    );
    const selection = await input("lookup-selection", [
      { field: "sector", op: "eq", value: "Software" },
    ]);
    const csv = join(dir, "lookup.csv");
    await cli(
      ["chart", "export", dashboard.id, "industries", csv, selection],
      scoped,
    );
    assert.match(await readFile(csv, "utf8"), /Software/);
    assert.doesNotMatch(
      await readFile(csv, "utf8"),
      /99999|Retail|flashboard_guard/,
    );
    connectorChecks.push(
      "installed CLI semantic lookup, scoped industry AOV, related usage and filtered CSV",
    );
    await cli(["dashboard", "delete", dashboard.id]);
    await cli(["views", "delete", view.id]);
    await cli(["views", "delete", customer.id]);
    await cli(["datasets", "delete", source.id]);
    await cli(["datasets", "delete", target.id]);
  }
  if (process.env.SQL_PYTHON) {
    const sql = {
      text: "WITH scoped AS (SELECT * FROM public.sales WHERE tenant_id=:tenant) SELECT a.id, a.country, a.revenue FROM scoped a JOIN scoped b ON a.id=b.id AND a.tenant_id=b.tenant_id WHERE a.revenue>=:minimum",
      parameters: [
        { name: "tenant", type: "string", source: "identity" },
        { name: "minimum", type: "number", source: "user" },
      ],
    };
    const validation = {
      values: { minimum: 0 },
      identity: { tenant: "alpha" },
    };
    const authorInput = { connectionId: connected.connection.id, sql };
    assert.equal(
      (await cli(["sql", "validate", await input("sql-validate", authorInput)]))
        .databaseExecuted,
      false,
    );
    assert.equal(
      (
        await cli([
          "sql",
          "preview",
          await input("sql-preview", { ...authorInput, ...validation }),
        ])
      ).identityMode,
      "author-simulation",
    );
    const dataset = await cli([
      "datasets",
      "create",
      await input("sql-dataset", {
        ...authorInput,
        name: "SQL sales",
        columns: ["id", "country", "revenue"],
        validation,
      }),
    ]);
    assert.equal(Object.hasOwn(dataset, "validation"), false);
    assert.equal(
      (
        await cli([
          "datasets",
          "check",
          dataset.id,
          await input("sql-check", validation),
        ])
      ).status,
      "ok",
    );
    const viewDefinition = {
      name: "Reusable sales metrics",
      datasetId: dataset.id,
      grain: { kind: "rows", keys: ["id"], enforce: true },
      dimensions: [
        { field: "country", type: "string", label: "Country" },
        { field: "id", type: "number", label: "Sale ID", filterable: false },
      ],
      metrics: [
        {
          id: "total",
          label: "Revenue",
          kind: "aggregate",
          op: "sum",
          field: "revenue",
          format: { style: "currency", currency: "USD", precision: 2 },
        },
        {
          id: "profit",
          label: "Illustrative profit",
          kind: "calculation",
          op: "multiply",
          left: { metric: "total" },
          right: { value: 0.75 },
        },
        { id: "orders", label: "Orders", kind: "aggregate", op: "count" },
        {
          id: "average",
          label: "Average order",
          kind: "ratio",
          numerator: "total",
          denominator: "orders",
        },
      ],
    };
    const relatedView = await cli([
      "views",
      "create",
      await input("semantic-identity-view", {
        ...viewDefinition,
        name: "Sale identities",
      }),
    ]);
    const view = await cli([
      "views",
      "create",
      await input("semantic-view", {
        ...viewDefinition,
        relationships: [
          {
            id: "sale",
            targetViewId: relatedView.id,
            cardinality: "one_to_one",
            on: [{ source: "id", target: "id" }],
          },
        ],
      }),
    ]);
    assert.deepEqual(
      (await cli(["views", "usage", relatedView.id])).relationships,
      [{ viewId: view.id, relationshipId: "sale" }],
    );
    assert.equal((await cli(["views", "get", view.id])).datasetId, dataset.id);
    const catalog = await cli([
      "metrics",
      "list",
      await input("metric-search", {
        viewId: view.id,
        search: "Revenue",
        limit: 1,
      }),
    ]);
    assert.deepEqual(
      catalog.items.map((m) => m.id),
      ["total"],
    );
    assert.equal(catalog.nextOffset, null);
    const metric = await cli(["metrics", "get", view.id, "average"]);
    assert.deepEqual(metric.dependencies.direct, ["orders", "total"]);
    assert.equal(metric.viewVersion, 1);
    assert.deepEqual(metric.sourceFields, ["revenue"]);
    const grain = await cli([
      "views",
      "check",
      view.id,
      await input("grain-context", validation),
    ]);
    assert.equal(grain.status, "valid");
    assert.equal(grain.sourceRows, "4");
    assert.equal(grain.nullKeyRows, "0");
    assert.equal(grain.persisted, false);
    assert.ok(!JSON.stringify(grain).includes('"alpha"'));
    const query = {
      datasetId: dataset.id,
      parameters: { minimum: 0 },
      semantic: { viewId: view.id, metrics: ["total", "average", "profit"] },
    };
    assert.equal(
      Number(
        (
          await cli([
            "query",
            await input("sql-query", {
              ...query,
              identity: { tenant: "alpha" },
            }),
          ])
        ).rows[0].total,
      ),
      5400,
    );
    const dashboard = await cli([
      "dashboard",
      "create",
      await input("sql-dashboard", {
        title: "SQL sales",
        filters: [{ field: "country", label: "Country", type: "text" }],
        charts: [
          { id: "total", title: "Revenue", type: "metric", y: "total", query },
        ],
      }),
    ]);
    const session = await cli([
      "embed",
      dashboard.id,
      await input("sql-embed", {
        allowedOrigins: ["http://localhost:4173"],
        identity: { [dataset.id]: { tenant: "alpha" } },
      }),
    ]);
    const scoped = {
      FLASHBOARD_ADMIN_TOKEN: "",
      FLASHBOARD_TOKEN: session.token,
      FLASHBOARD_ORIGIN: "http://localhost:4173",
    };
    const filters = await input("sql-filter", [
      { field: "country", op: "eq", value: "US" },
    ]);
    const result = await cli(["chart", "query", dashboard.id, "total"], scoped);
    const orderUsage = await cli(["metrics", "get", view.id, "orders"]);
    assert.deepEqual(orderUsage.usages, [
      {
        dashboardId: dashboard.id,
        chartId: "total",
        selectedMetricIds: ["average"],
        direct: false,
      },
    ]);
    assert.equal(Number(result.rows[0].average), 1350);
    assert.equal(Number(result.rows[0].profit), 4050);
    assert.deepEqual(result.formats, {
      total: { style: "currency", currency: "USD", precision: 2 },
    });
    assert.equal(Object.hasOwn(result.rows[0], "orders"), false);
    assert.equal(
      (await cli(["views", "usage", view.id])).usages[0].dashboardId,
      dashboard.id,
    );
    assert.equal(
      Number(
        (await cli(["chart", "query", dashboard.id, "total", filters], scoped))
          .rows[0].total,
      ),
      3000,
    );
    const csv = join(dir, "sql-export.csv");
    await cli(["chart", "export", dashboard.id, "total", csv, filters], scoped);
    assert.match(await readFile(csv, "utf8"), /3000\.00/);
    assert.equal(new URL(session.url).pathname, `/embed/${dashboard.id}`);
    await cli(["dashboard", "delete", dashboard.id]);
    await cli([
      "views",
      "update",
      view.id,
      await input("semantic-update", {
        ...viewDefinition,
        name: "Updated sales metrics",
      }),
      "--if-version",
      "1",
    ]);
    assert.equal((await cli(["asset", "semanticView", view.id])).version, 2);
    const resource = ["semanticView", view.id];
    const history = await cli(["history", "list", ...resource]);
    assert.equal(history.currentVersion, 2);
    assert.equal(history.entries.length, 2);
    assert.equal(
      (await cli(["history", "get", ...resource, "1"])).definition.name,
      viewDefinition.name,
    );
    const diff = await cli(["history", "diff", ...resource, "1", "2"]);
    assert.ok(
      diff.operations.some(
        (op) => op.path === "/name" && op.value === "Updated sales metrics",
      ),
    );
    await cli([
      "history",
      "restore",
      ...resource,
      "1",
      await input("history-restore", { expectedVersion: 2 }),
    ]);
    assert.equal((await cli(["asset", ...resource])).version, 3);
    assert.equal(
      (await cli(["views", "get", view.id])).name,
      viewDefinition.name,
    );
    connectorChecks.push(
      "installed CLI author history, RFC 6902 diff and conditional semantic definition restore",
    );
    const reviewDashboard = await cli([
      "dashboard",
      "create",
      await input("review-dashboard", {
        title: "Release review",
        charts: [
          { id: "total", title: "Total", type: "metric", y: "total", query },
        ],
      }),
    ]);
    const draft = await cli([
      "drafts",
      "create",
      await input("release-draft", {
        name: "Installed release",
        assets: [
          {
            kind: "semanticView",
            id: view.id,
            expectedVersion: 3,
            definition: { ...viewDefinition, name: "Published metrics" },
          },
        ],
      }),
    ]);
    const releaseOptions = await input("release-options", {
      expectedVersion: 1,
      validation: { [dataset.id]: validation },
    });
    assert.equal(
      (await cli(["drafts", "check", draft.id, releaseOptions])).valid,
      true,
    );
    const preview = await cli([
      "drafts",
      "preview",
      draft.id,
      await input("release-preview", {
        expectedVersion: 1,
        validation: { [dataset.id]: validation },
        query: {
          datasetId: dataset.id,
          semantic: { viewId: view.id, metrics: ["orders"] },
          parameters: { minimum: 0 },
          identity: { tenant: "alpha" },
        },
      }),
    ]);
    assert.equal(preview.published, false);
    const reviewPath = join(dir, "review-session.json");
    const receipt = await cli([
      "drafts",
      "embed",
      draft.id,
      await input("draft-embed", {
        expectedVersion: 1,
        validation: { [dataset.id]: validation },
        dashboardId: reviewDashboard.id,
        policy: {
          allowedOrigins: ["http://localhost:4173"],
          identity: { [dataset.id]: { tenant: "alpha" } },
        },
      }),
      reviewPath,
    ]);
    assert.equal(receipt.published, false);
    assert.equal(receipt.token, undefined);
    assert.equal(receipt.url, undefined);
    assert.equal((await stat(reviewPath)).mode & 0o777, 0o600);
    const reviewSession = JSON.parse(await readFile(reviewPath, "utf8"));
    assert.equal(
      Number(
        (
          await cli(["chart", "query", reviewDashboard.id, "total"], {
            ...scoped,
            FLASHBOARD_TOKEN: reviewSession.token,
          })
        ).rows[0].total,
      ),
      5400,
    );
    const published = await cli([
      "drafts",
      "publish",
      draft.id,
      releaseOptions,
    ]);
    assert.equal(
      (await cli(["views", "get", view.id])).name,
      "Published metrics",
    );
    await cli(["releases", "rollback", published.id, releaseOptions]);
    await cli(["dashboard", "delete", reviewDashboard.id]);
    assert.equal(
      (await cli(["views", "get", view.id])).name,
      viewDefinition.name,
    );
    connectorChecks.push(
      "installed CLI draft, SQL-context preview, dependency publication and complete release rollback",
    );
    await cli(["views", "delete", view.id]);
    await cli(["views", "delete", relatedView.id]);
    await cli(["datasets", "delete", dataset.id]);
    connectorChecks.push(
      "installed CLI SQL validate/preview/save/check, semantic view CRUD/version/usage/grain, metric discovery/dependencies/indirect usage, named ratio query/dashboard/signed identity/embed/filtered CSV",
    );
  }
  for (const [engine, uri, schema] of [
    ["clickhouse", process.env.TEST_CLICKHOUSE_URL, "flashboard_fixture"],
    ["trino", process.env.TEST_TRINO_URL, "default"],
    ["mssql", process.env.TEST_MSSQL_URL, "dbo"],
    ["mariadb", process.env.TEST_MARIADB_URL, "flashboard_fixture"],
    ["tidb", process.env.TEST_TIDB_URL, "flashboard_fixture"],
    ["starrocks", process.env.TEST_STARROCKS_URL, "flashboard_fixture"],
    ["doris", process.env.TEST_DORIS_URL, "flashboard_fixture"],
    ["sqlite", "sqlite://" + sqlitePath, "main"],
  ]) {
    if (!uri) continue;
    const ch = await cli(["connect", `${engine} installed CLI`], {
      FLASHBOARD_CONNECTION_STRING: uri,
    });
    assert.equal(
      (await cli(["connections", "connector", ch.connection.id])).id,
      engine,
    );
    const dataset = await cli([
      "datasets",
      "create",
      await input(`${engine}-dataset`, {
        name: "Events",
        connectionId: ch.connection.id,
        schema,
        table: "events",
        columns: ["country", "amount", "tenant"],
      }),
    ]);
    const saved = await cli([
      "dashboard",
      "create",
      await input(`${engine}-dashboard`, {
        title: engine,
        filters: [{ field: "country", label: "Country", type: "text" }],
        charts: [
          {
            id: "total",
            title: "Total",
            type: "metric",
            y: "total",
            query: {
              datasetId: dataset.id,
              metrics: [{ field: "amount", op: "sum", as: "total" }],
            },
          },
        ],
      }),
    ]);
    const session = await cli([
      "embed",
      saved.id,
      await input(`${engine}-policy`, {
        allowedOrigins: ["http://localhost:4173"],
        rowFilters: [{ field: "tenant", op: "eq", value: "alpha" }],
      }),
    ]);
    const scoped = {
      FLASHBOARD_TOKEN: session.token,
      FLASHBOARD_ORIGIN: "http://localhost:4173",
    };
    assert.equal(
      Number(
        (await cli(["chart", "query", saved.id, "total"], scoped)).rows[0]
          .total,
      ),
      3050,
    );
    assert.equal(
      Number(
        (
          await cli(
            [
              "chart",
              "query",
              saved.id,
              "total",
              await input(`${engine}-filter`, [
                { field: "country", op: "eq", value: "US" },
              ]),
            ],
            scoped,
          )
        ).rows[0].total,
      ),
      1250,
    );
    await cli(["dashboard", "delete", saved.id]);
    await cli(["datasets", "delete", dataset.id]);
    await cli(["connections", "delete", ch.connection.id]);
    connectorChecks.push(
      `installed CLI ${engine} connect/dataset/dashboard/embed/filtered query`,
    );
  }
  const ds = await cli([
    "datasets",
    "create",
    await input("dataset", {
      name: "Sales",
      connectionId: connected.connection.id,
      schema: "public",
      table: "sales",
      columns: ["country", "revenue", "tenant_id"],
    }),
  ]);
  assert.equal((await cli(["datasets", "check", ds.id])).status, "ok");
  const joined = await cli([
    "datasets",
    "create",
    await input("joined-dataset", {
      name: "Joined sales",
      connectionId: connected.connection.id,
      schema: "public",
      table: "sales",
      columns: ["tenant_id", "revenue", "market", "month", "id"],
      joins: [
        {
          type: "left",
          schema: "public",
          table: "sales",
          on: [
            { base: "id", joined: "id" },
            { base: "tenant_id", joined: "tenant_id" },
          ],
          columns: [{ field: "country", as: "market" }],
        },
      ],
    }),
  ]);
  assert.equal(
    (await cli(["datasets", "check", joined.id])).relations.length,
    2,
  );
  const joinedDashboard = await cli([
    "dashboard",
    "create",
    await input("joined-dashboard", {
      title: "Joined markets",
      filters: [
        {
          field: "market",
          label: "Market",
          type: "text",
          targets: [
            { chartId: "markets", field: "market" },
            { chartId: "countries", field: "country" },
          ],
        },
      ],
      charts: [
        {
          id: "countries",
          title: "Country total",
          type: "metric",
          query: {
            datasetId: ds.id,
            metrics: [{ op: "sum", field: "revenue", as: "total" }],
          },
        },
        {
          id: "unmapped",
          title: "All markets",
          type: "metric",
          query: {
            datasetId: ds.id,
            metrics: [{ op: "sum", field: "revenue", as: "total" }],
          },
        },
        {
          id: "markets",
          title: "Revenue",
          type: "bar",
          showExplanation: true,
          x: "market",
          y: "total",
          drilldown: {
            dimensions: ["month"],
            details: {
              columns: ["id", "market", "month", "revenue"],
              orderBy: [{ field: "id", direction: "asc" }],
              limit: 1,
            },
          },
          query: {
            datasetId: joined.id,
            dimensions: ["market"],
            metrics: [{ op: "sum", field: "revenue", as: "total" }],
            orderBy: [{ field: "market", direction: "asc" }],
          },
        },
      ],
    }),
  ]);
  const joinedSession = await cli([
    "embed",
    joinedDashboard.id,
    await input("joined-policy", {
      allowedOrigins: ["http://localhost:4173"],
      rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
    }),
  ]);
  const joinedScope = {
    FLASHBOARD_ADMIN_TOKEN: "",
    FLASHBOARD_TOKEN: joinedSession.token,
    FLASHBOARD_ORIGIN: "http://localhost:4173",
  };
  const joinedResult = await cli(
    [
      "chart",
      "query",
      joinedDashboard.id,
      "markets",
      await input("joined-filter", [
        { field: "market", op: "eq", value: "US" },
      ]),
    ],
    joinedScope,
  );
  assert.deepEqual(
    joinedResult.rows.map((r) => [r.market, Number(r.total)]),
    [["US", 3000]],
  );
  assert.equal(
    new URL(joinedSession.url).pathname,
    `/embed/${joinedDashboard.id}`,
  );
  const mappedSelection = await input("mapped-selection", [
    { field: "market", op: "eq", value: "US" },
  ]);
  assert.equal(
    Number(
      (
        await cli(
          ["chart", "query", joinedDashboard.id, "countries", mappedSelection],
          joinedScope,
        )
      ).rows[0].total,
    ),
    3000,
  );
  assert.equal(
    Number(
      (
        await cli(
          ["chart", "query", joinedDashboard.id, "unmapped", mappedSelection],
          joinedScope,
        )
      ).rows[0].total,
    ),
    5400,
  );
  const mappedCsv = join(dir, "mapped.csv");
  await cli(
    [
      "chart",
      "export",
      joinedDashboard.id,
      "countries",
      mappedCsv,
      mappedSelection,
    ],
    joinedScope,
  );
  assert.equal(await readFile(mappedCsv, "utf8"), '"total"\r\n"3000.00"\r\n');
  const drilled = await cli(
    [
      "chart",
      "query",
      joinedDashboard.id,
      "markets",
      await input("drill-months", { drill: { values: ["US"] } }),
    ],
    joinedScope,
  );
  assert.deepEqual(
    drilled.rows.map((r) => [r.month, Number(r.total)]),
    [
      ["2026-01", 1200],
      ["2026-02", 1800],
    ],
  );
  const detailSelection = await input("drill-source-page", {
    drill: { values: ["US"], details: true },
    page: 1,
  });
  const detailPage = await cli(
    ["chart", "query", joinedDashboard.id, "markets", detailSelection],
    joinedScope,
  );
  assert.deepEqual(detailPage.columns, ["id", "market", "month", "revenue"]);
  assert.deepEqual(
    detailPage.rows.map((r) => [Number(r.id), r.market, Number(r.revenue)]),
    [[2, "US", 1800]],
  );
  const detailCsv = join(dir, "source-rows.csv");
  const explained = await cli(
    [
      "chart",
      "query",
      joinedDashboard.id,
      "markets",
      await input("explain-selection", {
        explain: true,
        filters: [{ field: "market", op: "eq", value: "US" }],
      }),
    ],
    joinedScope,
  );
  assert.equal(explained.explanation.source.kind, "joined");
  assert.equal(explained.explanation.metrics[0].formula, "SUM(revenue)");
  assert.equal(explained.explanation.execution.dataUpdatedAt, null);
  assert.equal(explained.explanation.selection.filters[0].value, "US");
  assert.ok(!JSON.stringify(explained.explanation).includes("alpha"));
  await cli(
    [
      "chart",
      "export",
      joinedDashboard.id,
      "markets",
      detailCsv,
      detailSelection,
    ],
    joinedScope,
  );
  assert.equal(
    await readFile(detailCsv, "utf8"),
    '"id","market","month","revenue"\r\n"2","US","2026-02","1800.00"\r\n',
  );
  connectorChecks.push(
    "installed CLI declared drill, scoped source paging and CSV",
  );
  await cli(["dashboard", "delete", joinedDashboard.id]);
  await cli(["datasets", "delete", joined.id]);
  const invalidQueryFile = await input("invalid-type-query", {
    datasetId: ds.id,
    metrics: [{ field: "country", op: "sum", as: "total" }],
  });
  const failure = await run(
    process.execPath,
    [
      join(dir, "node_modules/@flash_board/cli/dist/index.js"),
      "query",
      invalidQueryFile,
    ],
    env,
    dir,
    1,
  );
  const diagnostic = JSON.parse(failure.err).error;
  assert.equal(diagnostic.code, "DATABASE_ERROR");
  assert.deepEqual(diagnostic.details, {
    reason: "invalid_query",
    retryable: false,
  });
  assert.ok(
    !failure.err.includes("sum(character") &&
      !failure.err.includes(process.env.TEST_DATABASE_URL),
  );

  const { id: datasetId, ...datasetDefinition } = ds;
  assert.equal(
    (
      await cli([
        "datasets",
        "update",
        datasetId,
        await input("dataset-update", {
          ...datasetDefinition,
          name: "Updated sales",
        }),
        "--if-version",
        String((await cli(["asset", "dataset", datasetId])).version),
      ])
    ).id,
    datasetId,
  );
  assert.equal((await cli(["schema", "query"])).schema.type, "object");
  const query = {
    datasetId: ds.id,
    metrics: [{ field: "revenue", op: "sum", as: "revenue" }],
    aggregateFilters: [{ field: "revenue", op: "gt", value: 0 }],
  };
  assert.deepEqual(
    (await cli(["query", "validate", await input("query-check", query)]))
      .outputFields,
    ["revenue"],
  );
  assert.equal(
    (
      await cli([
        "dashboard",
        "check",
        await input("dashboard-check", {
          title: "Preflight",
          charts: [{ id: "total", title: "Revenue", type: "metric", query }],
        }),
      ])
    ).databaseExecuted,
    false,
  );
  const authorDiagnostic = await cli([
    "query",
    "diagnose",
    await input("author-query", query),
  ]);
  assert.equal(authorDiagnostic.outcome, "completed");
  assert.equal(authorDiagnostic.result.rows, undefined);
  assert.ok(authorDiagnostic.requestId);
  const ratioQuery = {
    ...query,
    metrics: [...query.metrics, { op: "count", as: "rows" }],
    ratios: [{ numerator: "revenue", denominator: "rows", as: "average" }],
  };
  assert.deepEqual(
    (await cli(["query", "validate", await input("ratio-check", ratioQuery)]))
      .outputFields,
    ["revenue", "rows", "average"],
  );
  const conditionalQuery = {
    datasetId: ds.id,
    metrics: [
      { op: "sum", field: "revenue", as: "all_revenue" },
      {
        op: "sum",
        field: "revenue",
        as: "us_revenue",
        filters: [{ field: "country", op: "eq", value: "US" }],
      },
    ],
    ratios: [
      {
        numerator: "us_revenue",
        denominator: "all_revenue",
        as: "us_share",
        scale: 100,
      },
    ],
  };
  const dashboard = await cli([
    "dashboard",
    "create",
    await input("dashboard", {
      title: "Installed CLI",
      filters: [{ field: "country", label: "Country", type: "text" }],
      charts: [
        { id: "total", title: "Revenue", type: "metric", query },
        {
          id: "expression",
          title: "Scoped OR",
          type: "metric",
          y: "selected",
          query: {
            datasetId: ds.id,
            where: {
              any: [
                { field: "tenant_id", op: "eq", value: "beta" },
                {
                  all: [
                    { field: "country", op: "eq", value: "US" },
                    { field: "revenue", op: "gte", value: 1500 },
                  ],
                },
              ],
            },
            metrics: [
              {
                op: "sum",
                field: "revenue",
                as: "selected",
                where: {
                  any: [
                    { field: "country", op: "eq", value: "US" },
                    { field: "country", op: "eq", value: "CN" },
                  ],
                },
              },
            ],
            aggregateWhere: {
              any: [
                { field: "selected", op: "gt", value: 0 },
                { field: "selected", op: "eq", value: null },
              ],
            },
          },
        },
        {
          layout: { span: 8, newRow: true },
          id: "comparison",
          title: "Revenue comparison",
          type: "bar",
          x: "country",
          series: [
            { field: "all_revenue", label: "Total" },
            { field: "us_revenue", label: "US subtotal", color: "#087f74" },
          ],
          query: {
            ...conditionalQuery,
            dimensions: ["country"],
            orderBy: [{ field: "country", direction: "asc" }],
          },
        },
        {
          id: "conditional",
          title: "US share",
          type: "metric",
          y: "us_share",
          query: conditionalQuery,
        },
        {
          id: "ratio",
          title: "Average revenue",
          type: "metric",
          y: "average",
          query: ratioQuery,
        },
        {
          id: "pages",
          title: "Rows",
          type: "table",
          query: {
            datasetId: ds.id,
            dimensions: ["country", "revenue"],
            orderBy: [
              { field: "revenue", direction: "asc" },
              { field: "country", direction: "asc" },
            ],
            limit: 1,
          },
        },
      ],
    }),
  ]);
  const { id: dashboardId, createdAt, updatedAt, ...definition } = dashboard;
  const revisionFile = await input("conditional-dashboard", {
    ...definition,
    title: "Conditional update",
  });
  await cli([
    "dashboard",
    "update",
    dashboardId,
    revisionFile,
    "--if-revision",
    updatedAt,
  ]);
  const conflict = await run(
    process.execPath,
    [
      join(dir, "node_modules/@flash_board/cli/dist/index.js"),
      "dashboard",
      "update",
      dashboardId,
      revisionFile,
      "--if-revision",
      updatedAt,
    ],
    env,
    dir,
    1,
  );
  assert.equal(JSON.parse(conflict.err).error.code, "REVISION_CONFLICT");
  const session = await cli([
    "embed",
    dashboard.id,
    await input("policy", {
      allowedOrigins: ["http://localhost:4173"],
      rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
    }),
  ]);
  // Launch the independently installed CLI, not the workspace executable.
  const mcp = new McpClient({
    name: "flashboard-distribution",
    version: "1.0.0",
  });
  const mcpTransport = new StdioClientTransport({
    command: process.execPath,
    args: [join(dir, "node_modules/@flash_board/cli/dist/index.js"), "mcp"],
    cwd: dir,
    env: {
      PATH: process.env.PATH,
      FLASHBOARD_URL: base,
      FLASHBOARD_TOKEN: session.token,
      FLASHBOARD_ORIGIN: "http://localhost:4173",
      FLASHBOARD_MCP_OUTPUT_DIR: dir,
    },
    stderr: "pipe",
  });
  let mcpErrors = "";
  mcpTransport.stderr.on("data", (chunk) => {
    mcpErrors += chunk;
  });
  try {
    await mcp.connect(mcpTransport);
    assert.ok(
      (await mcp.listTools()).tools.some(
        (tool) => tool.name === "flashboard_chart_query",
      ),
    );
    const queried = await mcp.callTool({
      name: "flashboard_chart_query",
      arguments: { dashboardId: dashboard.id, chartId: "ratio" },
    });
    assert.notEqual(queried.isError, true);
    assert.equal(
      Number(queried.structuredContent.result.rows[0].average),
      1350,
    );
    const exported = await mcp.callTool({
      name: "flashboard_chart_export",
      arguments: {
        dashboardId: dashboard.id,
        chartId: "ratio",
        file: "mcp-ratio.csv",
      },
    });
    assert.notEqual(exported.isError, true);
    assert.match(
      await readFile(exported.structuredContent.result.path, "utf8"),
      /1350/,
    );
    assert.equal(
      (await stat(exported.structuredContent.result.path)).mode & 0o777,
      0o600,
    );
    assert.ok(!JSON.stringify([queried, exported]).includes(session.token));
    const denied = await mcp.callTool({
      name: "flashboard_dashboard_delete",
      arguments: { id: dashboard.id },
    });
    assert.equal(denied.isError, true);
  } finally {
    await mcp.close();
  }
  assert.ok(!mcpErrors.includes(session.token));
  const mcpNotice = await readFile(
    join(dir, "node_modules/@flash_board/cli/THIRD_PARTY_NOTICES"),
    "utf8",
  );
  assert.match(mcpNotice, /Apache License/);
  const scoped = {
    FLASHBOARD_TOKEN: session.token,
    FLASHBOARD_ORIGIN: "http://localhost:4173",
  };
  assert.equal(
    Number(
      (await cli(["chart", "query", dashboard.id, "ratio"], scoped)).rows[0]
        .average,
    ),
    1350,
  );
  assert.equal(
    Number(
      (
        await cli(
          [
            "chart",
            "query",
            dashboard.id,
            "ratio",
            await input("ratio-filters", [
              { field: "country", op: "eq", value: "US" },
            ]),
          ],
          scoped,
        )
      ).rows[0].average,
    ),
    1500,
  );
  const comparison = await cli(
    ["chart", "query", dashboard.id, "comparison"],
    scoped,
  );
  assert.equal(
    comparison.rows.reduce((n, row) => n + Number(row.all_revenue), 0),
    5400,
  );
  assert.equal(
    comparison.rows.reduce((n, row) => n + Number(row.us_revenue), 0),
    3000,
  );
  assert.equal(
    dashboard.charts.find((c) => c.id === "comparison").series[1].color,
    "#087f74",
  );
  assert.deepEqual(dashboard.charts.find((c) => c.id === "comparison").layout, {
    span: 8,
    newRow: true,
  });
  const expression = await cli(
    ["chart", "query", dashboard.id, "expression"],
    scoped,
  );
  assert.equal(Number(expression.rows[0].selected), 1800);
  const expressionEmpty = await cli(
    [
      "chart",
      "query",
      dashboard.id,
      "expression",
      await input("expression-filter", [
        { field: "country", op: "eq", value: "CN" },
      ]),
    ],
    scoped,
  );
  assert.equal(expressionEmpty.rows[0].selected, null);
  const conditional = await cli(
    ["chart", "query", dashboard.id, "conditional"],
    scoped,
  );
  assert.equal(Number(conditional.rows[0].us_revenue), 3000);
  assert.ok(
    Math.abs(Number(conditional.rows[0].us_share) - (100 * 3000) / 5400) < 1e-8,
  );
  const filteredConditional = await cli(
    [
      "chart",
      "query",
      dashboard.id,
      "conditional",
      await input("conditional-filters", [
        { field: "country", op: "eq", value: "US" },
      ]),
    ],
    scoped,
  );
  assert.equal(Number(filteredConditional.rows[0].us_share), 100);
  const paged = await cli(
    [
      "chart",
      "page",
      dashboard.id,
      "pages",
      "1",
      await input("page-filters", [
        { field: "country", op: "eq", value: "US" },
      ]),
    ],
    scoped,
  );
  assert.equal(Number(paged.rows[0].revenue), 1800);
  assert.equal(paged.truncated, false);
  assert.equal(
    Number(
      (await cli(["chart", "query", dashboard.id, "total"], scoped)).rows[0]
        .revenue,
    ),
    5400,
  );
  assert.equal(
    Number(
      (
        await cli(
          [
            "chart",
            "query",
            dashboard.id,
            "total",
            await input("filters", [
              { field: "country", op: "eq", value: "US" },
            ]),
          ],
          scoped,
        )
      ).rows[0].revenue,
    ),
    3000,
  );
  const textSearch = await cli(
    [
      "chart",
      "query",
      dashboard.id,
      "total",
      await input("literal-search", [
        { field: "country", op: "contains", value: "U" },
      ]),
    ],
    scoped,
  );
  assert.equal(Number(textSearch.rows[0].revenue), 3000);
  const literalWildcard = await cli(
    [
      "chart",
      "query",
      dashboard.id,
      "total",
      await input("literal-wildcard", [
        { field: "country", op: "contains", value: "%" },
      ]),
    ],
    scoped,
  );
  assert.equal(literalWildcard.rowCount, 0);
  const exclusions = await input("exclusions", [
    { field: "country", op: "not_in", value: ["US", null] },
  ]);
  assert.equal(
    Number(
      (await cli(["chart", "query", dashboard.id, "total", exclusions], scoped))
        .rows[0].revenue,
    ),
    2400,
  );
  const exportPath = join(dir, "scoped.csv");
  const exported = await cli(
    ["chart", "export", dashboard.id, "total", exportPath],
    scoped,
  );
  assert.equal(exported.truncated, false);
  assert.equal(exported.rowCount, 1);
  assert.equal(
    await readFile(exportPath, "utf8"),
    '"revenue"\r\n"5400.00"\r\n',
  );
  assert.equal((await stat(exportPath)).mode & 0o777, 0o600);
  const duplicate = await run(
    process.execPath,
    [
      join(dir, "node_modules/@flash_board/cli/dist/index.js"),
      "chart",
      "export",
      dashboard.id,
      "total",
      exportPath,
    ],
    { ...env, ...scoped },
    dir,
    1,
  );
  assert.equal(JSON.parse(duplicate.err).error.code, "OUTPUT_EXISTS");
  assert.equal(
    await readFile(exportPath, "utf8"),
    '"revenue"\r\n"5400.00"\r\n',
  );
  const probe = netServer();
  await new Promise((r) => probe.listen(0, "127.0.0.1", r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  const origin = `http://127.0.0.1:${port}`;
  await writeFile(
    join(dir, "host", ".env"),
    `FLASHBOARD_URL=${base}\nFLASHBOARD_IFRAME_ORIGIN=http://localhost:4173\nFLASHBOARD_ADMIN_TOKEN=${admin}\nFLASHBOARD_DASHBOARD_ID=${dashboard.id}\nFLASHBOARD_ROW_FILTERS=[{"field":"tenant_id","op":"eq","value":"alpha"}]\nHOST_ORIGIN=${origin}\nPORT=${port}\n`,
    { mode: 0o600 },
  );
  host = spawn(process.execPath, ["--env-file=.env", "server.mjs"], {
    cwd: join(dir, "host"),
    env: { PATH: process.env.PATH },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((r, j) => {
    const timeout = setTimeout(
      () => j(new Error("Host startup timeout")),
      5000,
    );
    host.once("exit", () => {
      clearTimeout(timeout);
      j(new Error("Host exited"));
    });
    host.stdout.once("data", () => {
      clearTimeout(timeout);
      r();
    });
  });
  const html = await (await fetch(origin)).text();
  const controller = await fetch(origin + "/session.mjs");
  assert.equal(controller.status, 200);
  assert.match(await controller.text(), /createSessionController/);
  const observer = await fetch(origin + "/embed-events.mjs");
  assert.equal(observer.status, 200);
  assert.match(await observer.text(), /export function observeEmbed/);
  assert.match(html, /observer.navigate\(session.url\)/);
  assert.ok(!html.includes(admin));
  const response = await fetch(origin + "/api/session", {
    method: "POST",
    headers: { Origin: origin },
  });
  assert.equal(response.status, 200);
  const signed = await response.json();
  assert.ok(signed.url.includes("/embed/" + dashboard.id));
  assert.ok(!JSON.stringify(signed).includes(admin));
  const token = new URLSearchParams(new URL(signed.url).hash.slice(1)).get(
    "token",
  );
  assert.ok(token);
  const q = await fetch(
    `${base}/api/dashboards/${dashboard.id}/charts/total/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: "http://localhost:4173",
        "Content-Type": "application/json",
      },
      body: "{}",
    },
  );
  const queryResult = await q.json();
  assert.equal(Number(queryResult.rows[0].revenue), 5400);
  const requestId = queryResult.execution.requestId;
  assert.equal(q.headers.get("x-request-id"), requestId);
  assert.equal((await cli(["runs", "get", requestId])).status, "completed");
  assert.ok(
    (await cli(["runs", "list"])).runs.some(
      (run) => run.requestId === requestId,
    ),
  );
  assert.equal((await cli(["runs", "cancel", requestId])).status, "completed");
  assert.equal(
    (
      await fetch(origin + "/api/session", {
        method: "POST",
        headers: { Origin: "https://foreign.invalid" },
      })
    ).status,
    403,
  );
  const sessionTarget = join(dir, "revoke-session.json");
  const signedClaims = JSON.parse(
    Buffer.from(token.split(".")[0], "base64url").toString(),
  );
  await writeFile(
    sessionTarget,
    JSON.stringify({ sessionId: signedClaims.sessionId }),
  );
  const targeted = await cli([
    "dashboard",
    "revoke-session",
    dashboard.id,
    sessionTarget,
  ]);
  assert.equal(targeted.revoked, 1);
  assert.equal(
    (
      await fetch(`${base}/api/dashboards/${dashboard.id}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Origin: "http://localhost:4173",
        },
      })
    ).status,
    403,
  );
  assert.equal(
    (await cli(["dashboard", "revoke-session", dashboard.id, sessionTarget]))
      .revoked,
    0,
  );
  const revoked = await cli(["dashboard", "revoke-embeds", dashboard.id]);
  assert.equal(revoked.revoked, true);
  const rejectedSession = await run(
    process.execPath,
    [
      join(dir, "node_modules/@flash_board/cli/dist/index.js"),
      "chart",
      "query",
      dashboard.id,
      "total",
    ],
    { ...env, ...scoped },
    dir,
    1,
  );
  assert.equal(JSON.parse(rejectedSession.err).error.code, "FORBIDDEN");
  const reissued = await cli([
    "embed",
    dashboard.id,
    await input("reissued-policy", {
      allowedOrigins: ["http://localhost:4173"],
      rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
    }),
  ]);
  assert.equal(
    Number(
      (
        await cli(["chart", "query", dashboard.id, "total"], {
          ...scoped,
          FLASHBOARD_TOKEN: reissued.token,
        })
      ).rows[0].revenue,
    ),
    5400,
  );
  await cli(["dashboard", "delete", dashboard.id]);
  await cli(["datasets", "delete", ds.id]);
  await cli(["connections", "delete", connected.connection.id]);
  assert.deepEqual(await cli(["dashboard", "list"]), []);
  assert.deepEqual(await cli(["datasets", "list"]), []);
  assert.deepEqual(await cli(["connections", "list"]), []);
  console.log(
    JSON.stringify({
      passed: true,
      checks: [
        ...connectorChecks,
        "installed MCP stdio query and private CSV preserve PostgreSQL tenant scope and deny viewer writes; upstream notice included",
        "installed CLI comparison authoring, positional time series with both dates, scoped current/prior/difference/rate and CSV",
        "installed CLI mapped dimensions, unaffected charts, signed tenant isolation and CSV",
        "installed CLI calendar fill, running sums and moving averages preserve signed scope, NULL/zero semantics and CSV",
        "built frontend and API served together",
        "tarballs installed in clean directory",
        "installed React component exports, stylesheet and package guide",
        "release manifest and SHA-256 verified before installing matching package versions",
        "CLI has no workspace source dependency",
        "installed CLI returns precise bounded validation diagnostics without unknown keys",
        "installed CLI returns safe actionable database diagnostics",
        "init refuses overwrite",
        "setup generates independent secrets and refuses overwrite",
        "compiled server rejects invalid deployment settings before creating state",
        "installed CLI rejects unrecognized delete options without deleting the connection",
        "actual PostgreSQL connect/catalog/dataset/dashboard",
        "installed CLI reports saved partial connection and repairs/resumes without duplicates",
        "installed CLI joined dataset/catalog diagnostics/dashboard/scoped filtering and iframe URL",
        "scoped CLI chart queries 5400/3000 and exclusion result 2400",
        "installed CLI table pagination preserves tenant and interactive filters",
        "installed CLI ratio preflight and scoped averages 1350/1500",
        "installed CLI conditional aggregation retains tenant policy and interactive scope",
        "installed CLI saves multi-series charts and queries both scoped metrics",
        "installed CLI OR expressions preserve signed tenant and interactive restrictions",
        "installed CLI literal text search preserves tenant restrictions and treats wildcards literally",
        "generated host starts with only its own .env",
        "host session query succeeds",
        "installed CLI author diagnostics return SQL availability, timing and summary without result rows",
        "installed CLI correlates server request IDs with runs list/get and idempotent terminal cancellation",
        "installed CLI revokes one session idempotently and rejects its copied bearer token",
        "installed CLI revokes old embeds and reissues a working scoped session",
        "foreign origin denied",
        "no admin secret in HTML or session",
        "installed CLI exports scoped CSV without overwrite",
        "installed CLI removes dashboard/dataset/connection in dependency order",
      ],
      fixtureConfigFilesRead: false,
    }),
  );
} finally {
  if (host) {
    host.kill();
    await new Promise((r) =>
      host.exitCode !== null ? r() : host.once("exit", r),
    );
  }
  await new Promise((r) => server.close(r));
  await rm(dir, { recursive: true, force: true });
}
