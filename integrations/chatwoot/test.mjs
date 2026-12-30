import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const dir = mkdtempSync(tmpdir() + "/orders-test-");
process.env.CHATWOOT_REPORT_DIR = dir;
const { service, pair } = await import("./service.mjs");
const { config, register } = await import("./setup.mjs");
const listen = async (s) => {
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  return "http://127.0.0.1:" + s.address().port;
};
test("One-time pairing, signed identity, conversation authorization and revocation", async (t) => {
  let active = true,
    allowed = true,
    apps = [];
  const grants = [],
    revocations = [];
  const host = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    res.setHeader("Content-Type", "application/json");
    const send = (data) => res.end(JSON.stringify(data));
    if (req.url.includes("dashboard_apps")) {
      if (req.method === "POST")
        apps.push({ id: 10, ...JSON.parse(body).dashboard_app });
      if (req.method === "DELETE") apps = [];
      return send(apps);
    }
    if (req.url.endsWith("profile"))
      return send({
        id: 9,
        accounts: [{ id: 1, status: active ? "active" : "suspended" }],
      });
    if (req.url.endsWith("conversations/44") && allowed)
      return send({ id: 44, account_id: 1, meta: { sender: { id: 7 } } });
    res.writeHead(403);
    res.end();
  });
  const api = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    res.setHeader("Content-Type", "application/json");
    if (req.url.endsWith("/revoke")) {
      revocations.push(JSON.parse(body));
      return res.end("{}");
    }
    grants.push(JSON.parse(body));
    res.end(JSON.stringify({ url: c.bi + "/embed/example#token=viewer" }));
  });
  const c = {
    account: 1,
    board: "orders",
    token: "issuer",
    bi: await listen(api),
    chat: await listen(host),
    app: "http://127.0.0.1:4343",
  };
  const app = await service(c);
  const url = await listen(app);
  t.after(() => {
    for (const s of [app, host, api]) s.close();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.throws(() => config({ ...c, app: "http://example.org" }));
  await register(c, "admin");
  await register(c, "admin");
  assert.equal(apps.length, 1);
  await register(c, "admin", true);
  assert.equal(apps.length, 0);
  const post = (path, b, origin = c.app) =>
    fetch(url + "/" + path, {
      method: "POST",
      headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify(b),
    });
  const who = { agent: 9, contact: 7, account: 1, conversation: 44 };
  const login = async () => {
    const body = { code: await pair(c, "personal"), agent: 9 };
    assert.equal((await post("pair", body, c.chat)).status, 403);
    const [a, b] = await Promise.all([post("pair", body), post("pair", body)]);
    assert.deepEqual([a.status, b.status].sort(), [200, 403]);
    return (await (a.ok ? a : b).json()).session;
  };
  const viewer = { ...who, session: await login() };
  const r = await post("viewer", { ...viewer, rowFilters: [] });
  assert.equal(r.status, 200);
  assert.deepEqual(grants[0].rowFilters, [
    { field: "account_id", op: "eq", value: "1" },
    { field: "contact_id", op: "eq", value: "7" },
  ]);
  assert.equal((await post("viewer", { ...viewer, contact: 8 })).status, 403);
  assert.equal(revocations[0].accessKey, grants[0].accessKey);
  assert.equal((await post("viewer", viewer)).status, 403);
  for (const invalid of [{ account: 2 }, { agent: 3 }, { conversation: 45 }]) {
    assert.equal(
      (await post("viewer", { ...who, ...invalid, session: await login() }))
        .status,
      403,
    );
  }
  const session = await login();
  allowed = false;
  assert.equal((await post("viewer", { ...who, session })).status, 403);
  allowed = true;
  const next = await login();
  active = false;
  assert.equal((await post("viewer", { ...who, session: next })).status, 403);
  await assert.rejects(pair(c, "personal"));
  assert.equal(grants.length, 1);
});
