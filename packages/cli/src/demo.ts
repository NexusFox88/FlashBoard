import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdir, readFile, writeFile, cp } from "node:fs/promises";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { randomBytes } from "node:crypto";
import { createClient, ApiError } from "@flash_board/client";
import { initDeployment } from "./deploy.js";
import { initHost } from "./init.js";

function run(command: string, args: string[], cwd: string) {
  return new Promise<void>((accept, reject) => {
    const child = spawn(command, args, {
      cwd,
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
export async function createDemo(target: string) {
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
    await run("docker", ["info"], process.cwd());
  } catch {
    throw new ApiError(
      0,
      "DOCKER_UNAVAILABLE",
      "Start Docker with Compose support, then retry. No files were created.",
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
  const project = `flashboard-demo-${randomBytes(6).toString("hex")}`;
  const compose = ["compose", "--project-name", project];
  let started = false;
  let stage = "configuration";
  try {
    await initDeployment(service);
    await initHost(host);
    const port = await freePort();
    let hostPort = await freePort();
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
    const imageOverride = process.env.FLASHBOARD_DEMO_IMAGE;
    if (imageOverride) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._/:@-]+$/.test(imageOverride))
        throw new Error("image");
      yaml = yaml
        .replace(/^    image:.*$/m, `    image: ${imageOverride}`)
        .replace("pull_policy: always", "pull_policy: missing");
    }
    await writeFile(resolve(service, "compose.yaml"), yaml);
    await cp(
      new URL("../demo/create-source.mjs", import.meta.url),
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
      name: "Sample orders",
      connectionString: "sqlite:///sources/orders.db",
    });
    stage = "dataset registration";
    const dataset = await client.createDataset({
      name: "Orders",
      connectionId: connection.id,
      schema: "main",
      table: "orders",
      columns: ["id", "tenant_id", "ordered_at", "country", "revenue"],
    });
    stage = "dashboard creation";
    const dashboard = await client.createDashboard({
      title: "Revenue overview",
      description: "Synthetic sample orders · Acme workspace",
      filters: [{ field: "country", label: "Country", type: "text" }],
      charts: [
        {
          id: "total",
          title: "Total revenue",
          type: "metric",
          query: {
            datasetId: dataset.id,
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
            datasetId: dataset.id,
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
            datasetId: dataset.id,
            dimensions: ["country"],
            metrics: [{ field: "revenue", op: "sum", as: "revenue" }],
          },
        },
        {
          id: "orders",
          title: "Orders",
          type: "table",
          query: {
            datasetId: dataset.id,
            dimensions: ["id", "tenant_id", "country", "revenue"],
            orderBy: [{ field: "id", direction: "asc" }],
          },
        },
      ],
    });
    stage = "host configuration";
    const settings = {
      FLASHBOARD_URL: origin,
      FLASHBOARD_IFRAME_ORIGIN: origin,
      FLASHBOARD_ADMIN_TOKEN: env.ADMIN_TOKEN,
      FLASHBOARD_DASHBOARD_ID: dashboard.id,
      FLASHBOARD_ROW_FILTERS: JSON.stringify([
        { field: "tenant_id", op: "eq", value: "acme" },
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
      `# Your first embedded dashboard\n\nSynthetic SQLite data, scoped to Acme. This local preview has no login.\n\nStart the host: \`cd host && npm start\`. Open ${hostOrigin}.\nExpected revenue: 4000; filter Country to US: 2600. Beta's 9000 must never appear.\n\nStop the service: \`cd service && docker compose down\`. Data is retained. Restart: \`docker compose up -d\`.\n\nAgent credentials are private in .flashboard.env. Never paste them into chat.\nConnect your own read-only database using the Skill's connect workflow.\nFor verified user login, see https://flashboard.mintlify.site/embedding.\n`,
    );
    return {
      directory,
      synthetic: true,
      dashboardId: dashboard.id,
      url: hostOrigin,
      start: { cwd: host, command: "npm start" },
      authentication: "local fixed-policy preview; not a public deployment",
      expected: { revenue: 4000, countryUS: 2600 },
    };
  } catch (error) {
    if (started)
      await run("docker", [...compose, "down"], service).catch(() => {});
    throw new ApiError(
      0,
      "DEMO_FAILED",
      `Setup failed during ${stage}${error instanceof ApiError ? " (" + error.code + ")" : ""}. Containers were stopped where possible; generated files and data were retained. Check Docker connectivity and retry in a new directory.`,
    );
  }
}
