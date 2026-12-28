import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdir, readFile, writeFile, cp } from "node:fs/promises";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { randomBytes } from "node:crypto";
import { createClient, ApiError } from "@flash_board/client";
import { initDeployment } from "./deploy.js";
import {
  scenarioFor,
  createScenarioSource,
  scenarioDashboard,
  columnsFor,
  demoSummary,
} from "./add-scenarios.js";
import { controlsDashboard } from "./controls-demo.js";
import { initHost } from "./init.js";

function run(command: string, args: string[], cwd: string, timeout?: number) {
  return new Promise<void>((accept, reject) => {
    const child = spawn(command, args, {
      cwd,
      timeout,
      killSignal: "SIGKILL",
      stdio: ["ignore", "ignore", "pipe"],
    });
    // Docker errors can contain environment interpolation; return a safe diagnostic.
    child.stderr?.resume();
    child.on("error", () => reject(new Error("process")));
    child.on("exit", (code) =>
      code === 0 ? accept() : reject(new Error("process")),
    );
  });
}
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((yes, no) => {
    server.once("error", no);
    server.listen(0, "127.0.0.1", yes);
  });
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((yes) => server.close(() => yes()));
  return port;
}
export async function createDemo(
  target: string,
  controls = false,
  embedded?: { port: number; project: string; target: string },
) {
  if (
    Number(process.versions.node.split(".")[0]) < 22 ||
    (Number(process.versions.node.split(".")[0]) === 22 &&
      Number(process.versions.node.split(".")[1]) < 20)
  )
    throw new ApiError(
      0,
      "NODE_VERSION",
      "The demo needs Node 22.20 or newer.",
    );
  try {
    await run("docker", ["info"], process.cwd(), 15_000);
  } catch {
    throw new ApiError(
      0,
      "DOCKER_UNAVAILABLE",
      "Check that docker info responds within 15 seconds and Docker Compose is available, then retry. No files were created.",
    );
  }
  const directory = resolve(target);
  try {
    await mkdir(directory, { mode: 0o700 });
  } catch {
    throw new ApiError(
      0,
      "TARGET_EXISTS",
      "Choose a new directory; existing files are never overwritten.",
    );
  }
  const service = resolve(directory, "service");
  const host = resolve(directory, "host");
  const project =
    embedded?.project ?? `flashboard-demo-${randomBytes(6).toString("hex")}`;
  const compose = ["compose", "--project-name", project];
  let started = false;
  let stage = "configuration";
  try {
    await initDeployment(service);
    if (controls) {
      await mkdir(host);
      for (const name of ["config.mjs", "embed-events.mjs", "package.json"]) {
        await cp(
          new URL("../templates/" + name, import.meta.url),
          resolve(host, name),
        );
      }
      for (const name of [
        "index.html",
        "server.mjs",
        "controls.mjs",
        "controls.css",
      ]) {
        await cp(
          new URL("../demo/controls/" + name, import.meta.url),
          resolve(host, name),
        );
      }
      await cp(
        new URL("../dist/logo.svg", import.meta.url),
        resolve(host, "logo.svg"),
      );
      await cp(
        new URL("../LICENSE", import.meta.url),
        resolve(host, "LICENSE"),
      );
      await writeFile(resolve(host, ".gitignore"), ".env\nnode_modules/\n");
    } else await initHost(host);
    let port = await freePort();
    while (port === embedded?.port) port = await freePort();
    let hostPort = embedded?.port ?? (await freePort());
    while (hostPort === port) hostPort = await freePort();
    const origin = `http://127.0.0.1:${port}`;
    const hostOrigin = `http://127.0.0.1:${hostPort}`;
    const env = parseEnv(await readFile(resolve(service, ".env"), "utf8"));
    await writeFile(
      resolve(service, ".env"),
      Object.entries({
        ...env,
        PUBLIC_APP_URL: origin,
        FLASHBOARD_PORT: String(port),
        COMPOSE_PROJECT_NAME: project,
        EMBED_PARENT_ORIGINS: JSON.stringify([hostOrigin]),
      })
        .map(([k, v]) => `${k}=${v}`)
        .join("\n") + "\n",
      { mode: 0o600 },
    );
    let yaml = await readFile(resolve(service, "compose.yaml"), "utf8");
    yaml = yaml
      .replace(
        /(image: ghcr.io\/nexusfox88\/flashboard:[^\n]+)\n/,
        "$1-native\n",
      )
      .replace(/^      UPSTREAM_.*\n/gm, "")
      .replace(
        "      - metadata:/data",
        "      - metadata:/data\n      - ./reporting:/sources:ro",
      );
    if (embedded)
      yaml = yaml.replace("pull_policy: always", "pull_policy: missing");
    const imageOverride = embedded
      ? undefined
      : process.env.FLASHBOARD_DEMO_IMAGE;
    if (imageOverride) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._/:@-]+$/.test(imageOverride))
        throw new Error("image");
      yaml = yaml
        .replace(/^    image:.*$/m, `    image: ${imageOverride}`)
        .replace("pull_policy: always", "pull_policy: missing");
    }
    await writeFile(resolve(service, "compose.yaml"), yaml);
    const scenario = embedded && scenarioFor(embedded.target);
    if (scenario && embedded) {
      await mkdir(resolve(service, "reporting"));
      await createScenarioSource(
        embedded.target,
        resolve(service, "reporting/orders.db"),
      );
    } else {
      await cp(
        new URL(
          controls
            ? "../demo/controls/create-source.mjs"
            : "../demo/create-source.mjs",
          import.meta.url,
        ),
        resolve(directory, "create-source.mjs"),
      );
      await run(
        process.execPath,
        [
          resolve(directory, "create-source.mjs"),
          resolve(service, "reporting/orders.db"),
        ],
        directory,
      );
    }
    process.stderr.write(
      "Starting the sample database and FlashBoard service…\n",
    );
    stage = "container startup";
    started = true;
    await run(
      "docker",
      [...compose, "up", "-d", "--wait", "--wait-timeout", "120"],
      service,
    );
    stage = "service health";
    const client = createClient({
      baseUrl: origin,
      token: env.ADMIN_TOKEN!,
      timeoutMs: 10000,
    });
    let healthy = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      try {
        await client.health();
        healthy = true;
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    if (!healthy) throw new Error("health");
    stage = "source connection";
    const connection = await client.createConnection({
      name: scenario?.title ?? "Sample orders",
      connectionString: "sqlite:///sources/orders.db",
    });
    stage = "dataset registration";
    const dataset = await client.createDataset({
      name: scenario?.title ?? "Orders",
      connectionId: connection.id,
      schema: "main",
      table: scenario ? "activity" : "orders",
      columns: scenario
        ? columnsFor(scenario)
        : controls
          ? ["id", "tenant_id", "day", "market", "amount"]
          : ["id", "tenant_id", "ordered_at", "country", "revenue"],
    });
    stage = "dashboard creation";
    const dashboard = await client.createDashboard(
      scenario
        ? scenarioDashboard(scenario, dataset.id)
        : controls
          ? controlsDashboard(dataset.id)
          : sampleDashboard(dataset.id),
    );
    if (controls) {
      // Check the running image before returning a URL that requires the control protocol.
      stage = "controls compatibility check";
      const probe = await client.createEmbed(dashboard.id, {
        allowedOrigins: [origin],
        controlOrigin: hostOrigin,
        theme: { controls: "collapsed" },
        permissions: {},
        expiresIn: 30,
        rowFilters: [{ field: "tenant_id", op: "eq", value: "alpha" }],
      });
      if (!probe.sessionId) throw new Error("Missing session ID");
      await client.revokeEmbedSessions(dashboard.id, {
        sessionId: probe.sessionId,
      });
    }
    stage = "host configuration";
    const issuer = embedded
      ? await client.createServiceCredential({
          name: "Local analytics host",
          connectionIds: [connection.id],
          scopes: ["embeds:write"],
          expiresIn: 86400,
        })
      : null;
    const settings = {
      FLASHBOARD_URL: origin,
      FLASHBOARD_IFRAME_ORIGIN: origin,
      ...(issuer
        ? { FLASHBOARD_ISSUER: issuer.token }
        : { FLASHBOARD_ADMIN_TOKEN: env.ADMIN_TOKEN }),
      FLASHBOARD_DASHBOARD_ID: dashboard.id,
      FLASHBOARD_ROW_FILTERS: JSON.stringify([
        { field: "tenant_id", op: "eq", value: controls ? "alpha" : "acme" },
      ]),
      HOST_ORIGIN: hostOrigin,
      PORT: String(hostPort),
      SESSION_TTL_SECONDS: "900",
    };
    await writeFile(
      resolve(host, ".env"),
      Object.entries(settings)
        .map(([k, v]) => `${k}=${v}`)
        .join("\n") + "\n",
      { flag: "wx", mode: 0o600 },
    );
    await writeFile(
      resolve(directory, ".flashboard.env"),
      `FLASHBOARD_URL=${origin}\nFLASHBOARD_ADMIN_TOKEN=${env.ADMIN_TOKEN}\n`,
      { flag: "wx", mode: 0o600 },
    );
    await writeFile(resolve(directory, ".gitignore"), ".flashboard.env\n");
    await writeFile(
      resolve(directory, "README.md"),
      scenario
        ? `# ${scenario.title}\n\nRun flashboard run-app from your app root. ${demoSummary(scenario)}\n`
        : controls
          ? `# Compare revenue in your app

From this directory run \`cd host && npm start\` and open ${hostOrigin}.
Select US and March 10 for $120 against $100. Extend both windows by a day for $200 against $100. The fixed US figure stays at $350. Switch to Visitor to check that the prior session is retired and order details are denied.

This loopback exercise uses synthetic data and a role simulator. Never deploy its role switcher. For real login, follow https://flashboard.mintlify.app/embedding. Keep .flashboard.env and host/.env private.

From service/ use docker compose down to stop and docker compose up -d to restart.
`
          : `# Your first embedded dashboard\n\nSynthetic SQLite data, scoped to Acme. This local preview has no login.\n\nStart the host: \`cd host && npm start\`. Open ${hostOrigin}.\nExpected revenue: 4000; filter Country to US: 2600. Beta's 9000 must never appear.\n\nStop the service: \`cd service && docker compose down\`. Data is retained. Restart: \`docker compose up -d\`.\n\nAgent credentials are private in .flashboard.env. Never paste them into chat.\nConnect your own read-only database using the Skill's connect workflow.\nFor verified user login, see https://flashboard.mintlify.app/embedding.\n`,
    );
    return {
      directory,
      synthetic: true,
      dashboardId: dashboard.id,
      url: hostOrigin,
      start: { cwd: host, command: "npm start" },
      authentication: controls
        ? "local synthetic role simulation"
        : "local fixed-policy preview; not a public deployment",
      expected: scenario
        ? demoSummary(scenario)
        : controls
          ? {
              usOneDay: [120, 100],
              usTwoDays: [200, 100],
              euTwoDays: [50, 100],
              fixed: 350,
            }
          : { revenue: 4000, countryUS: 2600 },
    };
  } catch (error) {
    if (started)
      await run("docker", [...compose, "down"], service).catch(() => {});
    throw new ApiError(
      0,
      "DEMO_FAILED",
      `Setup failed during ${stage}${error instanceof ApiError ? " (" + error.code + ")" : ""}. Containers were stopped where possible; generated files and data were retained. ${controls ? "Use FLASHBOARD_DEMO_IMAGE with a matching native service build, check Docker and retry in a new directory." : "Check Docker connectivity and retry in a new directory."}`,
    );
  }
}

export function sampleDashboard(
  datasetId: string,
): import("@flash_board/schema").DashboardInput {
  return {
    title: "Revenue overview",
    description: "Synthetic orders · USD",
    filters: [{ field: "country", label: "Country", type: "text" }],
    charts: [
      {
        id: "total",
        title: "Total revenue",
        type: "metric",
        query: {
          datasetId,
          metrics: [{ field: "revenue", op: "sum", as: "revenue" }],
        },
      },
      {
        id: "monthly",
        title: "Monthly revenue",
        type: "line",
        x: "month",
        y: "revenue",
        query: {
          datasetId,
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
          datasetId,
          dimensions: ["country"],
          metrics: [{ field: "revenue", op: "sum", as: "revenue" }],
        },
      },
      {
        id: "orders",
        title: "Orders",
        type: "table",
        query: {
          datasetId,
          dimensions: ["id", "tenant_id", "country", "revenue"],
          orderBy: [{ field: "id", direction: "asc" }],
        },
      },
    ],
  };
}
