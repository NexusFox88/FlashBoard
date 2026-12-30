import { createServer } from "node:http";
import {
  randomBytes,
  createHash,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import {
  readFile,
  writeFile,
  rename,
  unlink,
  readdir,
  stat,
} from "node:fs/promises";
import { createClient } from "@flash_board/client";
import { chatApi, config, profile, home, privateDir, id } from "./setup.mjs";

const digest = (s) => createHash("sha256").update(s).digest("hex");
const random = () => randomBytes(32).toString("base64url");
function check(ok) {
  if (!ok) throw Error("Access denied");
}
const lifetime = 5 * 60_000;
export async function prune() {
  for (const name of await readdir(home)) {
    if (!/^pair-[a-f0-9]{64}(\.used)?$/.test(name)) continue;
    const path = home + "/" + name;
    const info = await stat(path).catch(() => null);
    if (info && info.mtimeMs < Date.now() - lifetime)
      await unlink(path).catch(() => {});
  }
}
// Only the short-lived pairing code can decrypt this handoff. Never put a Chatwoot token in a URL.
export async function pair(c, token) {
  await privateDir();
  const agent = await profile(c, token);
  await prune();
  const code = random(),
    iv = randomBytes(12);
  const enc = createCipheriv("aes-256-gcm", Buffer.from(code, "base64url"), iv);
  const payload = JSON.stringify({
    agent,
    token,
    board: c.board,
    chat: c.chat,
    account: c.account,
    expires: Date.now() + lifetime,
  });
  const sealed = Buffer.concat([
    iv,
    enc.update(payload),
    enc.final(),
    enc.getAuthTag(),
  ]);
  await writeFile(home + "/pair-" + digest(code), sealed, {
    flag: "wx",
    mode: 0o600,
  });
  return code;
}
async function consume(c, code) {
  check(typeof code === "string" && /^[\w-]{43}$/.test(code));
  const path = home + "/pair-" + digest(code),
    used = path + ".used";
  await rename(path, used);
  try {
    const data = await readFile(used);
    const dec = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(code, "base64url"),
      data.subarray(0, 12),
    );
    dec.setAuthTag(data.subarray(-16));
    const p = JSON.parse(
      Buffer.concat([dec.update(data.subarray(12, -16)), dec.final()]),
    );
    check(
      p.board === c.board &&
        p.account === c.account &&
        p.chat === c.chat &&
        p.expires > Date.now(),
    );
    return p;
  } finally {
    await unlink(used);
  }
}
export async function service(c) {
  config(c);
  const client = createClient({
    baseUrl: c.bi,
    token: c.token,
    timeoutMs: 7000,
  });
  const sessions = new Map();
  const assets = new Map();
  for (const [path, name, type] of [
    ["/", "index.html", "text/html"],
    ["/panel.js", "panel.js", "text/javascript"],
    ["/panel.css", "panel.css", "text/css"],
  ]) {
    const text = await readFile(new URL(name, import.meta.url), "utf8");
    assets.set(path, [
      type,
      text
        .replaceAll("%CHAT%", c.chat)
        .replaceAll("%ACCOUNT%", String(c.account)),
    ]);
  }
  async function revoke(s) {
    if (s.key) await client.revokeEmbedSessions(c.board, { accessKey: s.key });
    s.key = null;
  }
  async function close(k, s) {
    sessions.delete(k);
    await revoke(s);
  }
  const maintenance = setInterval(() => {
    for (const [k, s] of sessions)
      if (s.expires <= Date.now()) void close(k, s).catch(() => {});
    void prune().catch(() => {});
  }, 30000).unref();
  async function handle(path, b) {
    if (path === "/pair") {
      check(sessions.size < 1024);
      const p = await consume(c, b.code);
      check(p.agent === id(b.agent));
      const session = random();
      sessions.set(session, {
        agent: p.agent,
        token: p.token,
        expires: Date.now() + 3600000,
      });
      return { session };
    }
    const s = sessions.get(b.session);
    check(s);
    if (path === "/close") {
      await close(b.session, s);
      return {};
    }
    check(!s.busy);
    s.busy = true;
    try {
      await revoke(s);
      if (path === "/hide") return {};
      check(path === "/viewer" && s.expires > Date.now() + 91000);
      check(
        id(b.account) === c.account &&
          id(b.agent) === s.agent &&
          (await profile(c, s.token)) === s.agent,
      );
      const conversation = await chatApi(
        c,
        s.token,
        "conversations/" + id(b.conversation),
      );
      check(
        conversation.id === b.conversation &&
          conversation.account_id === c.account,
      );
      const contact = id(conversation.meta?.sender?.id);
      check(id(b.contact) === contact && sessions.has(b.session));
      const key = random();
      const grant = await client.createEmbed(c.board, {
        expiresIn: 90,
        accessKey: key,
        quotaKey: digest(c.chat + "/" + c.account + "/" + s.agent),
        allowedOrigins: [c.bi],
        permissions: { filters: true },
        theme: { spacing: 12, radius: 10, palette: ["#1763ce", "#00847c"] },
        rowFilters: [
          { field: "account_id", op: "eq", value: String(c.account) },
          { field: "contact_id", op: "eq", value: String(contact) },
        ],
      });
      s.key = key;
      check(sessions.has(b.session) && new URL(grant.url).origin === c.bi);
      return { url: grant.url };
    } catch (e) {
      await close(b.session, s).catch(() => {});
      throw e;
    } finally {
      s.busy = false;
    }
  }
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-src " +
        c.bi +
        "; frame-ancestors " +
        c.chat +
        "; base-uri 'none'; form-action 'none'",
    );
    try {
      if (req.method === "GET" && assets.has(req.url)) {
        const [type, text] = assets.get(req.url);
        res.setHeader("Content-Type", type + "; charset=utf-8");
        return res.end(text);
      }
      check(
        req.method === "POST" &&
          req.headers.origin === c.app &&
          req.headers["content-type"] === "application/json",
      );
      check(["/pair", "/viewer", "/close", "/hide"].includes(req.url));
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        check(body.length <= 2048);
      }
      const data = await handle(req.url, JSON.parse(body));
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(data));
    } catch {
      res.writeHead(403);
      res.end();
    }
  });
  server.on("close", () => {
    clearInterval(maintenance);
    for (const [k, s] of sessions) void close(k, s).catch(() => {});
  });
  return server;
}
