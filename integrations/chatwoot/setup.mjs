import { createClient } from "@flash_board/client";
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { homedir } from "node:os";

export const home = resolve(
  process.env.CHATWOOT_REPORT_DIR || homedir() + "/.flashboard-chatwoot",
);
export const file = home + "/config.json";
export async function privateDir() {
  await mkdir(home, { recursive: true, mode: 0o700 });
  if ((await stat(home)).mode & 0o077)
    throw Error("Use a private directory (mode 0700)");
}
export function id(n) {
  if (!Number.isSafeInteger(n) || n < 1) throw Error("Invalid record");
  return n;
}
function origin(value) {
  const u = new URL(value);
  if (
    u.origin !== value ||
    !(
      u.protocol === "https:" ||
      (u.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(u.hostname))
    )
  )
    throw Error("Expected HTTPS origin or loopback");
  return u.origin;
}
export function config(input) {
  const { app, chat, bi, account } = input;
  if (new Set([origin(app), origin(chat), origin(bi)]).size !== 3)
    throw Error("Use three different origins");
  id(account);
  return { app, chat, bi, account };
}
export async function read() {
  await privateDir();
  const c = JSON.parse(await readFile(file, "utf8"));
  config(c);
  if (!c.token || !c.board) throw Error("Missing dashboard configuration");
  return c;
}
export async function chatApi(c, token, path, method = "GET", body) {
  if (!token) throw Error("Token required");
  const url =
    c.chat +
    "/api/v1/" +
    (path === "profile" ? path : "accounts/" + id(c.account) + "/" + path);
  const r = await fetch(url, {
    method,
    headers: { api_access_token: token, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(7000),
  });
  if (!r.ok) throw Error("Chatwoot refused request: " + r.status);
  return method === "DELETE" ? null : r.json();
}
export async function profile(c, token) {
  const p = await chatApi(c, token, "profile");
  if (!p.accounts?.some((a) => a.id === c.account && a.status === "active"))
    throw Error("Account unavailable");
  return id(p.id);
}
export async function register(c, token, remove = false) {
  const apps = await chatApi(c, token, "dashboard_apps");
  const matching = apps.filter((a) =>
    a.content?.some((f) => f.url === c.app + "/"),
  );
  if (
    matching.length > 1 ||
    matching.some(
      (a) =>
        a.title !== "Order history" ||
        a.content.length !== 1 ||
        a.content[0].type !== "frame",
    )
  )
    throw Error("Resolve existing app conflict in Chatwoot");
  if (remove) {
    if (matching.length)
      await chatApi(c, token, "dashboard_apps/" + id(matching[0].id), "DELETE");
    return;
  }
  if (!matching.length)
    await chatApi(c, token, "dashboard_apps", "POST", {
      dashboard_app: {
        title: "Order history",
        content: [{ type: "frame", url: c.app + "/" }],
      },
    });
}
export const columns = [
  "account_id",
  "contact_id",
  "order_ref",
  "ordered_on",
  "order_status",
  "total_usd",
];
export async function provision(c, token, connectionString) {
  const admin = createClient({ baseUrl: c.bi, token });
  const { id: connectionId } = await admin.createConnection({
    name: "Chatwoot orders",
    connectionString,
  });
  const { id: datasetId } = await admin.createDataset({
    connectionId,
    name: "Customer orders",
    schema: "public",
    table: "chatwoot_orders",
    columns,
  });
  const sales = { op: "sum", field: "total_usd", as: "revenue_usd" };
  const query = (dimensions, metrics = [sales]) => ({
    datasetId,
    dimensions,
    metrics,
  });
  const { id: board } = await admin.createDashboard({
    title: "Customer orders · USD",
    permissions: { filters: true },
    filters: [{ field: "order_status", label: "Order status", type: "text" }],
    charts: [
      {
        id: "sales",
        title: "Order value · USD",
        type: "metric",
        y: "revenue_usd",
        query: query([]),
      },
      {
        id: "count",
        title: "Orders",
        type: "metric",
        y: "orders",
        query: query([], [{ op: "count", as: "orders" }]),
      },
      {
        id: "daily",
        title: "Daily value",
        type: "bar",
        x: "ordered_on",
        y: "revenue_usd",
        query: {
          ...query(["ordered_on"]),
          orderBy: [{ field: "ordered_on", direction: "asc" }],
        },
      },
      {
        id: "orders",
        title: "Order history",
        type: "table",
        query: {
          ...query(["ordered_on", "order_ref", "order_status"]),
          orderBy: [{ field: "ordered_on", direction: "desc" }],
        },
      },
    ],
  });
  return issue(c, token, { connectionId, board });
}
export async function issue(c, adminToken, { board, connectionId }) {
  const admin = createClient({ baseUrl: c.bi, token: adminToken });
  const { token, credential } = await admin.createServiceCredential({
    name: "Chatwoot order viewer",
    connectionIds: [connectionId],
    scopes: ["embeds:write"],
    expiresIn: 2592000,
  });
  return {
    ...config(c),
    board,
    connectionId,
    token,
    credentialId: credential.id,
  };
}
export async function install(env) {
  const c = config({
    app: env.APP_ORIGIN,
    chat: env.CHATWOOT_ORIGIN,
    bi: env.FLASHBOARD_URL,
    account: id(Number(env.CHATWOOT_ACCOUNT_ID)),
  });
  await privateDir();
  if (await stat(file).catch(() => false))
    throw Error("Use an empty directory");
  if (!env.ADMIN_TOKEN || !env.DATABASE_URL)
    throw Error("Missing configuration");
  const result = await provision(c, env.ADMIN_TOKEN, env.DATABASE_URL);
  await writeFile(file, JSON.stringify(result), { flag: "wx", mode: 0o600 });
}
