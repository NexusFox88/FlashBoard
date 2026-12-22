import { realpath } from "node:fs/promises";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm, copyFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:net";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { verifyRelease } from "./release-manifest.mjs";
const exec = promisify(execFile);
const baseline =
  process.env.TEST_EMBED_BASELINE === "1"
    ? JSON.parse(
        await readFile(new URL("./embed-baseline.json", import.meta.url)),
      )
    : null;
const publicInstall = process.env.TEST_REQUIRE_PUBLIC === "1";
const tutorial = process.env.TEST_TUTORIAL_SOURCE === "sqlite";
const localService = process.env.TEST_LOCAL_SERVICE === "1";
const sqlModel = !tutorial && process.env.TEST_SQL_MODEL === "1";
if (
  !tutorial &&
  ((!localService && !["linux", "darwin"].includes(process.platform)) ||
    !process.env.TEST_DATABASE_URL)
)
  throw new Error(
    "Use Linux or Docker Desktop on macOS with a dedicated initialized read-only PostgreSQL fixture",
  );
const version =
  baseline?.version ??
  JSON.parse(await readFile("package.json", "utf8")).version;
const profile = tutorial
  ? "native"
  : process.env.TEST_REGISTRY_PROFILE || "base";
if (!["base", "native"].includes(profile))
  throw new Error("Unknown registry profile");
const image =
  process.env.TEST_REGISTRY_IMAGE ??
  `ghcr.io/nexusfox88/flashboard:${version}${profile === "native" ? "-native" : ""}`;
const tarballs = process.env.TEST_REGISTRY_TARBALLS;
if (
  baseline &&
  (process.env.TEST_REQUIRE_PUBLIC !== "1" ||
    profile !== "native" ||
    image !== baseline.image ||
    process.env.EXPECTED_RELEASE_COMMIT !== baseline.sourceCommit ||
    !sqlModel)
)
  throw new Error("G00 requires the pinned public release and SQL fixture");
if (process.env.TEST_REQUIRE_PUBLIC === "1" && (localService || tarballs))
  throw new Error(
    "Public acceptance forbids local services and package archives",
  );
if (
  publicInstall &&
  (!/^ghcr\.io\/nexusfox88\/flashboard@sha256:[a-f0-9]{64}$/.test(image) ||
    !/^[a-f0-9]{40}$/.test(process.env.EXPECTED_RELEASE_COMMIT ?? ""))
)
  throw new Error(
    "Public acceptance requires the upstream image digest and exact source revision",
  );
const dir = await mkdtemp(
  join(await realpath(tmpdir()), "flashboard-registry-"),
);
let host, browser, deployment, compose, localApi;
let publishedImage;
const run = async (program, args, options = {}) => {
  try {
    return (
      await exec(program, args, {
        timeout: 120000,
        maxBuffer: 1024 * 1024,
        ...options,
      })
    ).stdout;
  } catch (error) {
    const npmCode =
      program === "npm"
        ? /npm (?:error|ERR!) code ([A-Z0-9_]+)/.exec(error.stderr || "")?.[1]
        : undefined;
    throw new Error(
      `${program} operation failed${npmCode ? " (" + npmCode + ")" : ""}; output withheld to protect credentials`,
    );
  }
};
const freePort = async () => {
  const probe = createServer();
  await new Promise((r) => probe.listen(0, "127.0.0.1", r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  return port;
};
try {
  await writeFile(join(dir, ".npmrc"), "registry=https://registry.npmjs.org\n");
  if (publicInstall)
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({ name: "embed-public-baseline", private: true }),
    );
  const packageNames = ["schema", "client", "react", "cli"].map(
    (p) => "@flash_board/" + p,
  );
  const install = tarballs
    ? (await verifyRelease(resolve(tarballs))).packages.map((p) =>
        resolve(tarballs, p.filename),
      )
    : packageNames.map((name) => name + "@" + version);
  await run(
    "npm",
    [
      "install",
      "--prefix",
      dir,
      "--userconfig",
      join(dir, ".npmrc"),
      "--registry=https://registry.npmjs.org",
      "--ignore-scripts",
      "--prefer-online",
      ...(tarballs ? [] : ["--cache", join(dir, "npm-cache")]),
      ...(sqlModel && !baseline
        ? [
            "react-dom@19",
            "@types/react@19",
            "echarts@" +
              JSON.parse(
                await readFile("examples/analytics/package-lock.json", "utf8"),
              ).packages["node_modules/echarts"].version,
          ]
        : []),
      ...install,
    ],
    { cwd: dir },
  );
  for (const name of ["schema", "client", "react", "cli"]) {
    const pkg = JSON.parse(
      await readFile(
        join(dir, "node_modules", "@flash_board", name, "package.json"),
        "utf8",
      ),
    );
    assert.equal(pkg.version, version);
  }
  const packages = {};
  if (publicInstall) {
    const lock = JSON.parse(
      await readFile(join(dir, "package-lock.json"), "utf8"),
    );
    for (const name of packageNames) {
      const key = "node_modules/" + name;
      const matches = Object.entries(lock.packages).filter(
        ([k]) => k === key || k.endsWith("/" + key),
      );
      assert.equal(matches.length, 1, "Expected one locked copy of " + name);
      const entry = matches[0][1];
      assert.equal(entry.version, version);
      assert.ok(
        entry.resolved?.startsWith("https://registry.npmjs.org/"),
        "Unexpected package origin",
      );
      assert.match(entry.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
      if (baseline)
        assert.equal(
          entry.integrity,
          baseline.packages[name],
          "G00.1 package integrity " + name,
        );
      packages[name] = entry.integrity;
    }
  }
  // Exercise the distributed Skill runner against published npm packages.
  const cliPath = join(dir, "flashboard-skill.mjs");
  await copyFile(resolve("skills/flashboard/scripts/flashboard.mjs"), cliPath);
  const cli = async (args, env = {}) => {
    await writeFile(
      join(dir, ".flashboard.env"),
      Object.entries(env)
        .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
        .join("\n"),
      { mode: 0o600 },
    );
    return JSON.parse(
      await run(process.execPath, [cliPath, ...args], {
        cwd: dir,
        env: { PATH: process.env.PATH },
      }),
    );
  };
  if ((await cli(["version"])).version !== version)
    throw new Error("Installed CLI version mismatch");
  deployment = join(dir, "service");
  await cli(["deploy", deployment]);
  if (tutorial)
    await run(process.execPath, [
      resolve("skills/flashboard/scripts/create-demo-source.mjs"),
      join(deployment, "reporting/orders.db"),
    ]);
  if (profile === "native") {
    const composePath = join(deployment, "compose.yaml");
    const template = await readFile(composePath, "utf8");
    await writeFile(
      composePath,
      template
        .replace(/^    image: .+$/m, `    image: ${image}`)
        .replace(/^      UPSTREAM_(?:SCHEMAS|TIMEOUT_MS):.*\n/gm, ""),
    );
  }
  const port = await freePort();
  let hostPort = await freePort();
  while (hostPort === port) hostPort = await freePort();
  const origin = `http://127.0.0.1:${port}`,
    hostOrigin = `http://127.0.0.1:${hostPort}`;
  const config = await readFile(join(deployment, ".env"), "utf8");
  const admin = config.match(/^ADMIN_TOKEN=(.+)$/m)[1];
  await writeFile(
    join(deployment, ".env"),
    config
      .replace("FLASHBOARD_PORT=4170", `FLASHBOARD_PORT=${port}`)
      .replace(
        "PUBLIC_APP_URL=http://localhost:4170",
        `PUBLIC_APP_URL=${origin}`,
      ),
    { mode: 0o600 },
  );
  await writeFile(
    join(deployment, "override.yaml"),
    `services:\n  flashboard:\n    image: ${JSON.stringify(image)}\n    extra_hosts:\n      - "host.docker.internal:host-gateway"\n`,
  );
  compose = [
    "compose",
    "--project-name",
    dir.split("/").at(-1).toLowerCase(),
    "--project-directory",
    deployment,
    "-f",
    join(deployment, "compose.yaml"),
    "-f",
    join(deployment, "override.yaml"),
  ];
  if (tutorial) {
    const overridePath = join(deployment, "override.yaml");
    await writeFile(
      overridePath,
      (await readFile(overridePath, "utf8")) +
        '    volumes:\n      - "./reporting:/sources:ro"\n',
    );
  }
  const metadataBackend = profile === "base" ? "json" : "sqlite";
  const projectFlow = sqlModel && !baseline;
  const startLocal = async (projectPreview = []) => {
    const { createServer } = await import("../apps/server/dist/index.js");
    const secrets = parseEnv(await readFile(join(deployment, ".env"), "utf8"));
    localApi = await createServer({
      port,
      projectPreview,
      metadataBackend,
      publicAppUrl: origin,
      adminToken: secrets.ADMIN_TOKEN,
      tokenSecret: secrets.TOKEN_SECRET,
      connectionKey: secrets.CONNECTION_KEY,
      dataDir: join(dir, "metadata"),
      staticDir: resolve("apps/playground/dist"),
    });
    await new Promise((done, fail) => {
      localApi.once("error", fail);
      localApi.listen(port, "127.0.0.1", done);
    });
  };
  if (localService) {
    compose = undefined;
    await startLocal();
  } else {
    if (projectFlow) {
      const path = join(deployment, "override.yaml");
      await writeFile(
        path,
        (await readFile(path, "utf8")) +
          "    environment:\n      METADATA_BACKEND: " +
          metadataBackend +
          "\n",
      );
    }
    await run("docker", [...compose, "pull"]);
    await run("docker", [...compose, "up", "-d", "--no-build"]);
    const imageId = (
      await run("docker", [...compose, "images", "-q", "flashboard"])
    ).trim();
    const [inspected] = JSON.parse(
      await run("docker", ["image", "inspect", imageId]),
    );
    if (baseline) {
      const platform = baseline.platforms.find(
        (p) => p.architecture === inspected.Architecture,
      );
      assert.ok(platform, "G00.1 unknown image architecture");
      assert.equal(
        inspected.Id,
        platform.configDigest,
        "G00.1 image config mismatch",
      );
    }
    if (publicInstall) {
      assert.equal(inspected.Os, "linux");
      assert.equal(
        inspected.Architecture,
        process.arch === "x64" ? "amd64" : process.arch,
      );
    }
    publishedImage = {
      architecture: inspected.Architecture,
      id: inspected.Id,
      digests: inspected.RepoDigests,
      sourceCommit:
        inspected.Config.Labels?.["org.opencontainers.image.revision"],
    };
    if (process.env.EXPECTED_RELEASE_COMMIT) {
      assert.equal(
        publishedImage.sourceCommit,
        process.env.EXPECTED_RELEASE_COMMIT,
      );
      assert.equal(
        inspected.Config.Labels?.["org.opencontainers.image.version"],
        version,
      );
    }
  }
  async function waitForService() {
    let ready = false;
    for (let i = 0; i < 90; i++) {
      try {
        if (
          (
            await fetch(origin + "/api/health", {
              signal: AbortSignal.timeout(1000),
            })
          ).ok
        ) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (!ready) throw new Error("Published service did not become ready");
  }
  await waitForService();
  const restart = async (rules) => {
    if (localService) {
      await new Promise((done) => localApi.close(done));
      await startLocal(rules);
    } else {
      const path = join(deployment, ".env");
      await writeFile(
        path,
        (await readFile(path, "utf8")) +
          "\nFLASHBOARD_PROJECT_PREVIEW='" +
          JSON.stringify(rules) +
          "'\n",
      );
      await run("docker", [
        ...compose,
        "up",
        "-d",
        "--no-build",
        "--pull",
        "never",
        "--force-recreate",
      ]);
    }
    await waitForService();
  };
  const source = new URL(
    tutorial
      ? `sqlite://${localService ? join(deployment, "reporting/orders.db") : "/sources/orders.db"}`
      : process.env.TEST_DATABASE_URL,
  );
  if (!localService && ["localhost", "127.0.0.1"].includes(source.hostname))
    source.hostname = "host.docker.internal";
  const env = {
    FLASHBOARD_URL: origin,
    FLASHBOARD_ADMIN_TOKEN: admin,
    FLASHBOARD_CONNECTION_STRING: source.href,
  };
  await cli(["doctor"], env);
  const connected = await cli(["connect", "Registry acceptance"], env);
  const file = async (name, value) => {
    const p = join(dir, name);
    await writeFile(p, JSON.stringify(value), { mode: 0o600 });
    return p;
  };
  const validation = { values: { minimum: 0 }, identity: { tenant: "alpha" } };
  const sql = {
    text: "WITH scoped AS (SELECT id, tenant_id, country, revenue FROM public.sales WHERE tenant_id=:tenant AND revenue>=:minimum) SELECT id, tenant_id, country, revenue, SUM(revenue) OVER () AS tenant_total FROM scoped",
    parameters: [
      { name: "tenant", type: "string", source: "identity" },
      { name: "minimum", type: "number", source: "user" },
    ],
  };
  if (sqlModel) {
    const authorInput = { connectionId: connected.connection.id, sql };
    assert.equal(
      (await cli(["sql", "validate", await file("sql.json", authorInput)], env))
        .databaseExecuted,
      false,
    );
    const preview = await cli(
      [
        "sql",
        "preview",
        await file("preview.json", { ...authorInput, ...validation }),
      ],
      env,
    );
    assert.equal(preview.rowCount, 4);
    assert.ok(
      preview.rows.every(
        (row) => row.tenant_id === "alpha" && Number(row.tenant_total) === 5400,
      ),
    );
    const injected = await cli(
      [
        "sql",
        "preview",
        await file("injected.json", {
          ...authorInput,
          ...validation,
          identity: { tenant: "alpha' OR '1'='1" },
        }),
      ],
      env,
    );
    assert.equal(injected.rowCount, 0);
  }
  const dataset = await cli(
    [
      "datasets",
      "create",
      await file("dataset.json", {
        name: "Sales",
        connectionId: connected.connection.id,
        ...(sqlModel
          ? {
              columns: [
                "id",
                "tenant_id",
                "country",
                "revenue",
                "tenant_total",
              ],
              sql,
              validation,
            }
          : {
              schema: tutorial ? "main" : "public",
              table: tutorial ? "orders" : "sales",
              columns: tutorial
                ? ["id", "tenant_id", "ordered_at", "country", "revenue"]
                : ["tenant_id", "country", "revenue"],
            }),
      }),
    ],
    env,
  );
  let view;
  if (sqlModel) {
    assert.equal(Object.hasOwn(dataset, "validation"), false);
    view = await cli(
      [
        "views",
        "create",
        await file("view.json", {
          name: "Published SQL revenue",
          datasetId: dataset.id,
          grain: { kind: "rows", keys: ["tenant_id", "id"], enforce: true },
          dimensions: [
            { field: "country", type: "string", label: "Country" },
            { field: "tenant_id", type: "string", label: "Tenant" },
          ],
          metrics: [
            {
              id: "total",
              label: "Revenue",
              kind: "aggregate",
              op: "sum",
              field: "revenue",
            },
          ],
        }),
      ],
      env,
    );
    assert.equal(
      (
        await cli(
          [
            "views",
            "check",
            view.id,
            await file("validation.json", validation),
          ],
          env,
        )
      ).status,
      "valid",
    );
  }
  const definition = {
    title: tutorial ? "Revenue overview" : "Registry installed analytics",
    charts: [
      {
        id: "total",
        title: "Revenue",
        type: "metric",
        y: "total",
        query: {
          datasetId: dataset.id,
          ...(sqlModel
            ? {
                parameters: validation.values,
                semantic: { viewId: view.id, metrics: ["total"] },
              }
            : { metrics: [{ field: "revenue", op: "sum", as: "total" }] }),
        },
      },
    ],
    filters: [{ field: "country", label: "Country", type: "text" }],
  };
  if (tutorial) {
    const base = { datasetId: dataset.id };
    definition.charts.push(
      {
        id: "monthly",
        title: "Monthly revenue",
        type: "line",
        x: "month",
        y: "revenue",
        query: {
          ...base,
          timeDimensions: [
            { field: "ordered_at", grain: "month", as: "month" },
          ],
          metrics: [{ field: "revenue", op: "sum", as: "revenue" }],
          orderBy: [{ field: "month", direction: "asc" }],
        },
      },
      {
        id: "countries",
        title: "Revenue by country",
        type: "bar",
        x: "country",
        y: "revenue",
        query: {
          ...base,
          dimensions: ["country"],
          metrics: [{ field: "revenue", op: "sum", as: "revenue" }],
        },
      },
      {
        id: "details",
        title: "Order details",
        type: "table",
        query: {
          ...base,
          dimensions: ["id", "tenant_id", "country", "revenue"],
          orderBy: [{ field: "id", direction: "asc" }],
        },
      },
    );
  }
  await cli(
    ["dashboard", "check", await file("dashboard.json", definition)],
    env,
  );
  const dashboard = await cli(
    ["dashboard", "create", join(dir, "dashboard.json")],
    env,
  );
  const clientModule = await import(
    pathToFileURL(join(dir, "node_modules/@flash_board/client/dist/index.js"))
      .href
  );
  const adminClient = clientModule.createClient({
    baseUrl: origin,
    token: admin,
  });
  // Verify new contracts in the installed packages and pulled image, not workspace builds.
  await assert.rejects(
    adminClient.updateDashboard(dashboard.id, definition),
    (error) => error.status === 428 && error.code === "PRECONDITION_REQUIRED",
  );
  const observed = await adminClient.getAssetRevision(
    "dashboard",
    dashboard.id,
  );
  await adminClient.updateDashboard(
    dashboard.id,
    { ...definition, description: `Published ${version} acceptance` },
    { expectedVersion: observed.version },
  );
  await assert.rejects(
    adminClient.updateDashboard(dashboard.id, definition, {
      expectedVersion: observed.version,
    }),
    (error) => error.status === 412 && error.code === "REVISION_CONFLICT",
  );
  const diagnosed = await cli(
    [
      "query",
      "diagnose",
      await file("diagnose.json", {
        ...definition.charts[0].query,
        ...(sqlModel ? { identity: validation.identity } : {}),
      }),
    ],
    env,
  );
  assert.equal(diagnosed.outcome, "completed");
  assert.ok(diagnosed.requestId);
  assert.equal(diagnosed.result.rowCount, 1);
  assert.equal("rows" in diagnosed.result, false);
  if (sqlModel) assert.equal(diagnosed.statementCapture, "available");
  assert.equal(
    (await adminClient.getRun(diagnosed.requestId)).status,
    "completed",
  );
  if (tutorial) {
    const sql = await adminClient.createDataset({
      name: "Published SQL dataset",
      connectionId: connected.connection.id,
      columns: ["id", "tenant_id", "revenue"],
      sql: {
        text: "SELECT id, tenant_id, revenue FROM orders",
        parameters: [],
      },
    });
    const view = await adminClient.createSemanticView({
      name: "Published revenue",
      datasetId: sql.id,
      grain: { kind: "rows", keys: ["id"] },
      dimensions: [{ field: "tenant_id", type: "string", label: "Tenant" }],
      metrics: [
        {
          id: "revenue",
          label: "Revenue",
          kind: "aggregate",
          op: "sum",
          field: "revenue",
        },
      ],
    });
    const semantic = await adminClient.diagnoseQuery({
      datasetId: sql.id,
      semantic: { viewId: view.id, metrics: ["revenue"] },
    });
    assert.equal(semantic.outcome, "completed");
    assert.equal(semantic.statementCapture, "available");
    assert.ok(
      semantic.statements.some((statement) => statement.sql.includes("SELECT")),
    );
  }
  const session = await adminClient.createEmbed(dashboard.id, {
    allowedOrigins: [origin],
    rowFilters: [
      { field: "tenant_id", op: "eq", value: tutorial ? "acme" : "alpha" },
    ],
    ...(sqlModel ? { identity: { [dataset.id]: validation.identity } } : {}),
  });
  const scoped = clientModule.createClient({
    baseUrl: origin,
    token: session.token,
    fetch: (url, init) =>
      fetch(url, { ...init, headers: { ...init?.headers, Origin: origin } }),
  });
  const total = await scoped.queryChart(dashboard.id, "total");
  if (Number(total.rows[0].total) !== (tutorial ? 4000 : 5400))
    throw new Error("Scoped fixture total mismatch");
  if (sqlModel) {
    const denied = await fetch(
      `${origin}/api/dashboards/${dashboard.id}/charts/total/query`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.token}`,
          Origin: origin,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ identity: { tenant: "beta" } }),
      },
    );
    assert.equal(denied.status, 400);
    const betaSession = await adminClient.createEmbed(dashboard.id, {
      allowedOrigins: [origin],
      identity: { [dataset.id]: { tenant: "beta" } },
    });
    const beta = clientModule.createClient({
      baseUrl: origin,
      token: betaSession.token,
      fetch: (url, init) =>
        fetch(url, { ...init, headers: { ...init?.headers, Origin: origin } }),
    });
    assert.equal(
      Number((await beta.queryChart(dashboard.id, "total")).rows[0].total),
      99700,
    );
  }
  if (tutorial) {
    const all = await adminClient.queryChart(dashboard.id, "total");
    if (Number(all.rows[0].total) !== 13000)
      throw new Error("Tutorial all-row total mismatch");
    const details = await scoped.queryChart(dashboard.id, "details");
    if (
      details.rows.length !== 4 ||
      details.rows.some((row) => row.tenant_id !== "acme")
    )
      throw new Error("Tutorial tenant isolation failed");
    const betaSession = await adminClient.createEmbed(dashboard.id, {
      allowedOrigins: [origin],
      rowFilters: [{ field: "tenant_id", op: "eq", value: "beta" }],
    });
    const beta = clientModule.createClient({
      baseUrl: origin,
      token: betaSession.token,
      fetch: (url, init) =>
        fetch(url, { ...init, headers: { ...init?.headers, Origin: origin } }),
    });
    if (
      Number((await beta.queryChart(dashboard.id, "total")).rows[0].total) !==
      9000
    )
      throw new Error("Tutorial second tenant failed");
  }
  const hostDir = join(dir, "host");
  await cli(["init", hostDir]);
  if (tutorial) {
    const { createAuthenticatedSessionHandler } = await import(
      pathToFileURL(join(hostDir, "authenticated-session.mjs")).href
    );
    const handler = createAuthenticatedSessionHandler({
      hostOrigin,
      authenticate: (request) =>
        request.headers.get("Cookie") === "test-session=acme"
          ? { id: "acme-user" }
          : null,
      authorize: () => ({
        dashboardId: dashboard.id,
        rowFilters: [{ field: "tenant_id", op: "eq", value: "acme" }],
      }),
      issue: (grant) =>
        adminClient.createEmbed(grant.dashboardId, {
          allowedOrigins: [origin],
          rowFilters: grant.rowFilters,
        }),
    });
    const noLogin = await handler(
      new Request(hostOrigin + "/api/session", {
        method: "POST",
        headers: { Origin: hostOrigin },
      }),
    );
    if (noLogin.status !== 401)
      throw new Error("Tutorial logged-out session was accepted");
    const wrongOrigin = await handler(
      new Request(hostOrigin + "/api/session", {
        method: "POST",
        headers: {
          Origin: "https://outside.example",
          Cookie: "test-session=acme",
        },
      }),
    );
    if (wrongOrigin.status !== 403)
      throw new Error("Tutorial foreign origin was accepted");
    const authorized = await handler(
      new Request(hostOrigin + "/api/session", {
        method: "POST",
        headers: {
          Origin: hostOrigin,
          Cookie: "test-session=acme",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ rowFilters: [], tenant_id: "beta" }),
      }),
    );
    if (authorized.status !== 200)
      throw new Error("Tutorial authenticated session failed");
    const authSession = await authorized.json();
    const token = new URLSearchParams(
      new URL(authSession.url).hash.slice(1),
    ).get("token");
    const authClient = clientModule.createClient({
      baseUrl: origin,
      token,
      fetch: (url, init) =>
        fetch(url, { ...init, headers: { ...init?.headers, Origin: origin } }),
    });
    if (
      Number(
        (await authClient.queryChart(dashboard.id, "total")).rows[0].total,
      ) !== 4000
    )
      throw new Error("Browser policy replaced server authorization");
  }
  const policyPath = join(dir, "host-policy.json");
  await writeFile(
    policyPath,
    JSON.stringify([
      { field: "tenant_id", op: "eq", value: tutorial ? "acme" : "alpha" },
    ]),
  );
  const configureHost = join(dir, "configure-host.mjs");
  await copyFile(
    resolve("skills/flashboard/scripts/configure-host.mjs"),
    configureHost,
  );
  const configured = JSON.parse(
    await run(
      process.execPath,
      [configureHost, hostDir, dashboard.id, policyPath],
      {
        cwd: dir,
        env: {
          PATH: process.env.PATH,
          FLASHBOARD_SERVICE_ENV: join(deployment, ".env"),
        },
      },
    ),
  );
  if (!configured.configured) throw new Error("Skill host setup failed");
  // Change only public test settings; the helper owns private credential transfer.
  const hostConfig = await readFile(join(hostDir, ".env"), "utf8");
  await writeFile(
    join(hostDir, ".env"),
    hostConfig
      .replace(
        "HOST_ORIGIN='http://127.0.0.1:4175'",
        `HOST_ORIGIN='${hostOrigin}'`,
      )
      .replace("PORT='4175'", `PORT='${hostPort}'`)
      .replace("SESSION_TTL_SECONDS='900'", "SESSION_TTL_SECONDS='30'") +
      (sqlModel
        ? `\nFLASHBOARD_IDENTITY=${JSON.stringify({ [dataset.id]: validation.identity })}\n`
        : ""),
    { mode: 0o600 },
  );
  host = spawn(process.execPath, ["--env-file=.env", "server.mjs"], {
    cwd: hostDir,
    env: { PATH: process.env.PATH },
    stdio: "ignore",
  });
  let hostReady = false;
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(hostOrigin + "/health")).ok) {
        hostReady = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!hostReady) throw new Error("Generated host did not start");
  const renewals = [];
  const { chromium, expect } = await import("@playwright/test");
  browser = await chromium.launch({ headless: true });
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    const page = await browser.newPage({ viewport });
    await page.goto(hostOrigin);
    const frame = page.frameLocator("#dashboard");
    await expect(
      frame.getByRole("heading", { name: definition.title, exact: true }),
    ).toBeVisible();
    await expect(page.locator("#query-status")).toContainText(
      `${definition.charts.length} complete · 0 running · 0 failed`,
    );
    if (
      tutorial &&
      viewport.width === 1280 &&
      process.env.TEST_TUTORIAL_SCREENSHOT
    ) {
      await page.locator("#dashboard").evaluate((frame) => {
        frame.style.height = "1400px";
      });
      await page.screenshot({
        path: resolve(process.env.TEST_TUTORIAL_SCREENSHOT),
        fullPage: true,
      });
    }
    await frame
      .getByRole("textbox", { name: "Country", exact: true })
      .fill("US");
    await expect(frame.locator(".fb-metric")).toContainText(
      tutorial ? /2,?600/ : /3,?000/,
    );
    if (tutorial) {
      await page.waitForResponse(
        (response) =>
          response.url() === hostOrigin + "/api/session" &&
          response.status() === 200,
        { timeout: 35000 },
      );
      await expect(
        frame.getByRole("textbox", { name: "Country", exact: true }),
      ).toHaveValue("US");
      await expect(frame.locator(".fb-metric")).toContainText(/2,?600/);
      const detailsDownload = page.waitForEvent("download");
      await frame
        .getByRole("button", {
          name: "Download CSV for Order details",
          exact: true,
        })
        .click();
      const detailsCsv = await readFile(
        await (await detailsDownload).path(),
        "utf8",
      );
      if (
        !detailsCsv.includes("acme") ||
        detailsCsv.includes("beta") ||
        detailsCsv.includes("9000")
      )
        throw new Error("Tutorial CSV tenant leak");
    }
    const renewal = page.waitForResponse(
      (r) => r.url() === hostOrigin + "/api/session" && r.ok(),
    );
    await page.getByRole("button", { name: "Refresh session" }).click();
    const newSession = await (await renewal).json();
    await page.waitForFunction((url) => {
      const frame = document.querySelector("#dashboard");
      return (
        frame?.src &&
        new URLSearchParams(new URL(frame.src).hash.slice(1)).get("token") ===
          new URLSearchParams(new URL(url).hash.slice(1)).get("token")
      );
    }, newSession.url);
    await expect(page.locator("#query-status")).toContainText(
      `${definition.charts.length} complete · 0 running · 0 failed`,
    );
    await expect(
      frame.getByRole("textbox", { name: "Country", exact: true }),
    ).toHaveValue("US");
    await expect(frame.locator(".fb-metric").first()).toHaveText(
      tutorial ? /^2,?600(?:\.00)?$/ : /^3,?000(?:\.00)?$/,
    );
    renewals.push(
      Number(
        (await frame.locator(".fb-metric").first().innerText()).replaceAll(
          ",",
          "",
        ),
      ),
    );
    const download = page.waitForEvent("download");
    await frame
      .getByRole("button", { name: "Download CSV for Revenue", exact: true })
      .click();
    const saved = await download;
    const csv = await readFile(await saved.path(), "utf8");
    if (!csv.includes(tutorial ? "2600" : "3000"))
      throw new Error("Scoped CSV mismatch");
    await page.close();
  }
  const analyticsInstall =
    sqlModel && !baseline
      ? await (
          await import("./verify-analytics-install.mjs")
        ).verifyAnalyticsInstall({
          dir,
          browser,
          expect,
          admin: adminClient,
          connectionId: connected.connection.id,
          origin,
          hostOrigin,
          createClient: clientModule.createClient,
        })
      : undefined;
  const reactInstall =
    sqlModel && !baseline
      ? await (
          await import("./verify-react-install.mjs")
        ).verifyReactInstall({
          dir,
          run,
          browser,
          expect,
          admin: adminClient,
          dataset,
          validation,
          origin,
          hostOrigin,
        })
      : undefined;
  const orderReturn =
    sqlModel && !baseline
      ? await (
          await import("./verify-order-return.mjs")
        ).verifyOrderReturn({
          admin: adminClient,
          browser,
          expect,
          dir,
          origin,
          hostOrigin,
          dataset,
          validation,
        })
      : undefined;
  const embeddedRelease = sqlModel
    ? await (
        await import("./verify-embedded-release.mjs")
      ).verifyEmbeddedRelease({
        admin: adminClient,
        cli: (args) => cli(args, env),
        file,
        dir,
        browser,
        expect,
        origin,
        hostOrigin,
        connectionId: connected.connection.id,
      })
    : undefined;
  const projectInstall = projectFlow
    ? await (
        await import("./verify-project-install.mjs")
      ).verifyProjectInstall({
        dir,
        admin: adminClient,
        origin,
        hostOrigin,
        browser,
        expect,
        connectionString: source.href,
        restart,
        metadataBackend,
      })
    : undefined;
  let lifecycle;
  if (baseline) {
    // Keep the frozen host and renderer intact. Exercise only the candidate
    // parent controller against the public v1 iframe in an additional page.
    const compatibility = await browser.newPage();
    await compatibility.goto(hostOrigin + "/health");
    await compatibility.route(hostOrigin + "/candidate.mjs", (route) =>
      route.fulfill({
        path: resolve("packages/cli/templates/embed-events.mjs"),
        contentType: "text/javascript",
      }),
    );
    const outcome = await compatibility.evaluate(async (url) => {
      const { createDashboard } = await import("/candidate.mjs");
      const frame = document.body.appendChild(document.createElement("iframe"));
      let success = false;
      const controller = createDashboard({
        frame,
        session: { url },
        onEvent: (event) => {
          if (event.kind === "chart" && event.status === "success")
            success = true;
        },
      });
      const code = await controller.ready().then(
        () => "unexpected",
        (error) => error.code,
      );
      controller.destroy();
      return { success, code };
    }, session.url);
    assert.deepEqual(outcome, { success: true, code: "UNSUPPORTED_PROTOCOL" });
    await compatibility.close();
    const endpoint = origin + "/api/dashboards/" + dashboard.id;
    const read = async (token) =>
      (
        await fetch(endpoint, {
          headers: { Origin: origin, Authorization: "Bearer " + token },
        })
      ).status;
    const grant = {
      allowedOrigins: [origin],
      identity: { [dataset.id]: validation.identity },
      accessKey: "g00-synthetic-login",
    };
    const first = await adminClient.createEmbed(dashboard.id, grant);
    const renewed = await adminClient.createEmbed(dashboard.id, grant);
    assert.equal(await read(first.token), 200);
    assert.equal(await read(renewed.token), 200);
    const { revoked } = await adminClient.revokeEmbedSessions(dashboard.id, {
      accessKey: grant.accessKey,
    });
    assert.equal(revoked, 2);
    const expired = await adminClient.createEmbed(dashboard.id, {
      ...grant,
      expiresIn: 2,
    });
    assert.equal(await read(expired.token), 200);
    await expect
      .poll(() => read(expired.token), { timeout: 6000 })
      .toEqual(403);
    lifecycle = {
      revoked,
      logout: [await read(first.token), await read(renewed.token)],
      expired: await read(expired.token),
      independent: await read(session.token),
    };
    assert.deepEqual(lifecycle, {
      revoked: 2,
      logout: [403, 403],
      expired: 403,
      independent: 200,
    });
  }
  const demos = {};
  if (tutorial && publicInstall) {
    // Exercise the very same npm installation and anonymous digest as the receipt.
    const demosToRun =
      version === "0.2.2" ? ["onboarding"] : ["onboarding", "demo-controls"];
    for (const name of demosToRun) {
      const result = await run(
        process.execPath,
        [resolve("scripts/verify-" + name + ".mjs")],
        {
          timeout: 360000,
          env: {
            ...process.env,
            TEST_CLI_ENTRY: join(
              dir,
              "node_modules/@flash_board/cli/dist/index.js",
            ),
            FLASHBOARD_DEMO_IMAGE: image,
          },
        },
      );
      demos[name] = JSON.parse(result);
      assert.equal(demos[name].passed, true);
    }
  }
  const receipt = {
    ...(publicInstall ? { packages } : {}),
    ...(tutorial && publicInstall ? { demos } : {}),
    lifecycle,
    renewals,
    embeddedRelease,
    orderReturn,
    reactInstall,
    projectInstall,
    analyticsInstall,
    passed: true,
    packageSource: tarballs ? "verified-tarballs" : "npm",
    version,
    profile,
    image,
    ...(publishedImage ? { publishedImage } : {}),
    sourceBuildPerformed: localService,
    source: tutorial ? "tutorial-sqlite" : "postgresql-fixture",
    sqlModel,
    scopedTotal: Number(total.rows[0].total),
    browserViewports: 2,
    checks: [
      "install",
      "deploy generation",
      localService ? "local built service" : "image pull",
      "doctor",
      "catalog",
      "required versions and stale write rejection",
      "private author diagnostics and correlated run",
      ...(tutorial ? ["published SQL dataset and semantic query"] : []),
      ...(sqlModel
        ? [
            "CLI SQL validation and identity-bound window preview",
            "saved SQL dataset and enforced semantic grain",
            "SQL identity override denied and second tenant verified",
            "SQL-backed iframe filtering CSV and renewal",
          ]
        : []),
      "dataset",
      "dashboard",
      "scoped query",
      "private host configuration",
      "iframe",
      "filter",
      "CSV",
      "renewal",
      "notifications",
      ...(tutorial
        ? [
            "two-tenant isolation",
            "unauthenticated rejection",
            "foreign-origin rejection",
            "browser policy override rejected",
            "automatic renewal",
            "scoped details CSV",
          ]
        : []),
    ],
  };
  if (process.env.TEST_REGISTRY_RECEIPT)
    await writeFile(
      process.env.TEST_REGISTRY_RECEIPT,
      JSON.stringify(receipt, null, 2) + "\n",
    );
  console.log(JSON.stringify(receipt));
} finally {
  if (browser) await browser.close();
  if (localApi) {
    localApi.closeAllConnections();
    await new Promise((done) => localApi.close(done));
  }
  if (host && host.exitCode === null) {
    host.kill("SIGTERM");
    await new Promise((r) => host.once("exit", r));
  }
  if (compose)
    try {
      await run("docker", [...compose, "down", "-v"]);
    } catch {}
  await rm(dir, { recursive: true, force: true });
}
