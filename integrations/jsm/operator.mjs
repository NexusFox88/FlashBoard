import { DatabaseSync } from "node:sqlite";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  rmSync,
} from "node:fs";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { check, id, post } from "./src/report.mjs";

// A reopened request gets one vote. An active clock supersedes previous cycles.
export function outcome(metric) {
  if (metric?.ongoingCycle) {
    const active = metric.ongoingCycle;
    check(
      typeof active.breached === "boolean" &&
        typeof active.paused === "boolean",
    );
    return active.breached ? "overdue" : active.paused ? "paused" : "running";
  }
  const cycles = metric?.completedCycles ?? [];
  check(Array.isArray(cycles));
  if (!cycles.length) return "unmeasured";
  for (const cycle of cycles)
    check(
      Number.isSafeInteger(cycle.stopTime?.epochMillis) &&
        typeof cycle.breached === "boolean",
    );
  const latest = cycles.reduce((a, b) =>
    a.stopTime.epochMillis > b.stopTime.epochMillis ? a : b,
  );
  return latest.breached ? "missed" : "met";
}

async function readSla(get, issue, sla) {
  let start = 0;
  for (let page = 0; page < 20; ++page) {
    const part = await get(
      `/rest/servicedeskapi/request/${issue}/sla?start=${start}&limit=50`,
    );
    check(
      part.start === start &&
        Array.isArray(part.values) &&
        typeof part.isLastPage === "boolean",
    );
    const metric = part.values.find((entry) => id(entry.id) === sla);
    if (metric) return metric;
    if (part.isLastPage) return null;
    check(part.values.length);
    start += part.values.length;
  }
  throw new Error("Incomplete SLA response");
}

export async function sync(env, fetcher = fetch, expected) {
  const {
    JIRA_SITE: site,
    JIRA_EMAIL: email,
    JIRA_API_TOKEN: token,
    SNAPSHOT_PATH: file,
  } = env;
  const desk = id(env.JSM_DESK_ID),
    sla = id(env.JSM_PUBLIC_SLA_ID);
  check(
    /^https:\/\/[a-z0-9][a-z0-9-]*\.atlassian\.net$/.test(site) &&
      email &&
      token &&
      isAbsolute(file) &&
      file.endsWith(".sqlite"),
    "Check site, agent and snapshot path",
  );
  const auth = "Basic " + Buffer.from(email + ":" + token).toString("base64");
  async function get(path, body) {
    const response = await fetcher(site + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        Accept: "application/json",
        ...(path.startsWith("/rest/") ? { Authorization: auth } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body && JSON.stringify(body),
    });
    check(response.ok, "Jira returned HTTP " + response.status);
    return response.json();
  }
  const snapshot = Date.now();
  const { cloudId: cloud } = await get("/_edge/tenant_info");
  check(/^[0-9a-f-]{36}$/.test(cloud));
  const service = await get("/rest/servicedeskapi/servicedesk/" + desk);
  check(id(service.id) === desk);
  const project = id(service.projectId);
  const requestType = env.JSM_REQUEST_TYPE_FIELD_ID
    ? "cf[" + id(env.JSM_REQUEST_TYPE_FIELD_ID) + "]"
    : '"Customer Request Type"';
  const keys = new Set();
  let nextPageToken;
  for (let page = 0; page < 100; ++page) {
    const batch = await get("/rest/api/3/search/jql", {
      jql: `project = ${project} AND created >= -91d AND ${requestType} IS NOT EMPTY ORDER BY created DESC, key DESC`,
      fields: ["project"],
      maxResults: 100,
      nextPageToken,
    });
    check(Array.isArray(batch.issues));
    for (const issue of batch.issues) {
      check(id(issue.fields?.project?.id) === project);
      keys.add(id(issue.id));
    }
    if (
      batch.isLast === true ||
      (batch.isLast === undefined && !batch.nextPageToken)
    )
      break;
    check(
      page < 99 && batch.nextPageToken && batch.nextPageToken !== nextPageToken,
      "Incomplete Jira search",
    );
    nextPageToken = batch.nextPageToken;
  }
  let name;
  const rows = [];
  for (const issue of keys) {
    const metric = await readSla(get, issue, sla);
    if (metric) {
      check(
        typeof metric.name === "string" &&
          metric.name.length &&
          (!name || metric.name === name),
      );
      name = metric.name;
    }
    rows.push([cloud, desk, sla, issue, outcome(metric), snapshot]);
  }
  check(
    name,
    "No matching SLA in the last 91 days. Check the selected metric and the request type field.",
  );
  if (expected)
    check(
      cloud === expected.cloud && name === expected.name,
      "Site, desk or SLA changed",
    );
  check(Date.now() - snapshot < 3600000, "Snapshot expired during sync");
  const tmp = file + "." + process.pid + ".tmp";
  try {
    const db = new DatabaseSync(tmp);
    try {
      db.exec(
        "CREATE TABLE cycles(cloud TEXT,desk TEXT,sla TEXT,issue TEXT PRIMARY KEY,outcome TEXT,snapshot INTEGER); BEGIN",
      );
      const write = db.prepare("INSERT INTO cycles VALUES (?,?,?,?,?,?)");
      for (const row of rows) write.run(...row);
      db.exec("COMMIT");
    } finally {
      db.close();
    }
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
  return { cloud, desk, sla, site, name };
}

export async function setup(env, config, fetcher = fetch) {
  const {
    FLASHBOARD_ORIGIN: origin,
    ADMIN_TOKEN: admin,
    SNAPSHOT_PATH: file,
  } = env;
  const create = (path, data) => post(fetcher, origin, path, admin, data);
  const connection = await create("connections", {
    name: "JSM · " + config.desk,
    connectionString: pathToFileURL(file).href.replace(/^file:/, "sqlite:"),
  });
  const dataset = await create("datasets", {
    name: "Customer SLA",
    connectionId: connection.id,
    schema: "main",
    table: "cycles",
    columns: ["cloud", "desk", "sla", "issue", "outcome", "snapshot"],
  });
  const query = {
    datasetId: dataset.id,
    dimensions: ["issue", "outcome", "snapshot"],
    metrics: [{ op: "count", as: "tickets" }],
    limit: 100,
  };
  const board = await create("dashboards", {
    title: "Service report",
    charts: [
      { id: "cycles", title: "Current SLA by request", type: "table", query },
    ],
  });
  const grant = await create("service-credentials", {
    name: "JSM portal " + config.desk,
    scopes: ["embeds:write"],
    connectionIds: [connection.id],
    expiresIn: 90 * 86400,
  });
  return { config: { ...config, origin, board: board.id }, grant };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.umask(0o077);
  try {
    const action = process.argv[2],
      env = process.env;
    check(["sync", "setup"].includes(action), "Use setup or sync");
    const file = "portal.json";
    if (action === "setup") {
      check(
        !existsSync(file) &&
          env.ADMIN_TOKEN &&
          /^https:\/\/[a-z0-9.-]+$/.test(env.FLASHBOARD_ORIGIN) &&
          isAbsolute(env.ISSUER_FILE) &&
          !existsSync(env.ISSUER_FILE),
        "Set a fresh external ISSUER_FILE, HTTPS origin and admin token. Run setup only once.",
      );
      const { config, grant } = await setup(env, await sync(env));
      writeFileSync(env.ISSUER_FILE, grant.token, { flag: "wx", mode: 0o600 });
      writeFileSync(file, JSON.stringify(config, null, 2) + "\n", {
        flag: "wx",
      });
      console.log(
        "Dashboard created. Rotate issuer within 90 days.",
        grant.credential.id,
      );
    } else {
      const expected = JSON.parse(readFileSync(file, "utf8"));
      check(
        expected.site === env.JIRA_SITE &&
          expected.sla === env.JSM_PUBLIC_SLA_ID &&
          expected.desk === env.JSM_DESK_ID,
        "Site, desk or SLA changed",
      );
      await sync(env, fetch, expected);
      console.log("Snapshot replaced");
    }
  } catch (error) {
    console.error(
      /^(Check |Site, |No matching |Jira returned HTTP \d+$|FlashBoard returned HTTP \d+$|Set a fresh |Snapshot expired |Incomplete Jira )/.test(
        error.message,
      )
        ? error.message
        : "Could not build the service report. Check configuration, permissions and response format.",
    );
    process.exitCode = 1;
  }
}
