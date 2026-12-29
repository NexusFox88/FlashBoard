import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { streamText } from "ai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { openStore, reject } from "./store.mjs";
import { workspaces } from "./gateway.mjs";

async function body(req) {
  let raw = "";
  req.setEncoding("utf8");
  for await (const part of req) {
    raw += part;
    if (raw.length > 4096) reject(413, "Request too large.");
  }
  try {
    const data = JSON.parse(raw);
    if (data && typeof data === "object") return data;
  } catch {}
  reject(400, "Send a JSON object.");
}

export async function listen(env = process.env) {
  const html = await readFile(
    new URL("dist/index.html", import.meta.url),
    "utf8",
  );
  const model = env.RELAY_MODEL,
    baseURL = env.RELAY_BASE_URL;
  if (!model?.trim() || model !== model.trim() || model.length > 64 || !baseURL)
    throw Error("Set RELAY_MODEL and RELAY_BASE_URL.");
  const endpoint = new URL(baseURL);
  const container = env.RELAY_CONTAINER === "1";
  if (
    endpoint.protocol !== "https:" &&
    !(container && baseURL === "http://host.docker.internal:11434/v1") &&
    !(
      endpoint.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)
    )
  )
    throw Error("Use HTTPS or a loopback model endpoint.");
  const rates = [env.RELAY_INPUT_RATE ?? "0", env.RELAY_OUTPUT_RATE ?? "0"].map(
    (v) => Number(v),
  );
  if (rates.some((n) => !Number.isFinite(n) || n < 0 || n > 1000000))
    throw Error("Invalid USD rates.");
  const provider = createOpenAICompatible({
    name: "relay",
    includeUsage: true,
    baseURL,
    apiKey: env.RELAY_API_KEY,
  });
  const store = await openStore(env);
  let attempts = [],
    busy = false;
  const server = createServer(async (req, res) => {
    const host = "127.0.0.1:" + server.address().port;
    const send = (status, data) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      res.end(JSON.stringify(data));
    };
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    try {
      if (req.headers.host !== host) reject(403, "Use the loopback address.");
      if (req.url === "/" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(
          html.replace('<div id="app"', '<div data-live="true" id="app"'),
        );
      }
      if (
        req.method !== "POST" ||
        req.headers.origin !== "http://" + host ||
        req.headers["content-type"] !== "application/json"
      )
        reject(403, "Expected same-origin JSON.");
      const data = await body(req);
      const token =
        req.headers.cookie?.match(
          /(?:^|; *)relay=([a-f0-9]{64})(?:;|$)/,
        )?.[1] ?? "";
      const cookie = (value) =>
        res.setHeader(
          "Set-Cookie",
          "relay=" +
            value +
            "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" +
            (value ? 3600 : 0),
        );
      if (req.url === "/logout") {
        store.logout(token);
        cookie("");
        return send(200, {});
      }
      if (req.url === "/login") {
        attempts = attempts.filter((t) => Date.now() - t < 60000);
        if (attempts.length >= 12) reject(429, "Try again in one minute.");
        attempts.push(Date.now());
        const id = store.login(data.account, data.password);
        store.logout(token);
        cookie(id);
        return send(200, {});
      }
      const account = store.identity(token),
        workspace = data.workspace ?? workspaces[0];
      if (req.url === "/usage")
        return send(200, {
          ...(await store.snapshot(account, workspace)),
          model,
          rates,
        });
      await store.authorize(account, workspace, true);
      if (req.url === "/access") {
        await store.access(workspace, data.enabled);
        return send(200, {});
      }
      if (!["/generate", "/replay"].includes(req.url))
        reject(404, "Unknown operation.");
      if (
        typeof data.id !== "string" ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(data.id)
      )
        reject(400, "Expected a request UUID.");
      if (req.url === "/replay") {
        await store.replay(workspace, data.id);
        return send(200, {});
      }
      if (
        typeof data.prompt !== "string" ||
        !data.prompt.trim() ||
        data.prompt.length > 600
      )
        reject(400, "Use 1–600 characters.");
      if (busy) reject(429, "A request is already running.");
      busy = true;
      try {
        const abort = new AbortController();
        res.once("close", () => {
          if (!res.writableEnded) abort.abort();
        });
        const line = (event) => JSON.stringify(event) + "\n";
        await store.record(workspace, data.id, model, rates, async () => {
          const stream = streamText({
            model: provider.chatModel(model),
            prompt: data.prompt,
            maxOutputTokens: 96,
            maxRetries: 0,
            abortSignal: AbortSignal.any([
              abort.signal,
              AbortSignal.timeout(90000),
            ]),
          });
          let usage;
          for await (const part of stream.fullStream) {
            if (part.type === "error" || part.type === "abort")
              throw Error("Incomplete generation");
            if (part.type === "text-delta") {
              store.identity(token);
              if (!res.headersSent)
                res.writeHead(200, { "Content-Type": "application/x-ndjson" });
              res.write(line({ delta: part.text }));
            }
            if (
              part.type === "finish" &&
              !["error", "unknown"].includes(part.finishReason)
            )
              usage = part.totalUsage;
          }
          if (!usage) throw Error("Missing final usage");
          return { usage };
        });
        store.identity(token);
        await store.authorize(account, workspace, true);
        if (!res.headersSent)
          res.writeHead(200, { "Content-Type": "application/x-ndjson" });
        return res.end(line({ done: true }));
      } finally {
        busy = false;
      }
    } catch (error) {
      if (res.headersSent)
        return res.end(
          JSON.stringify({
            error: "No confirmed usage. Check the ledger before retrying.",
          }) + "\n",
        );
      send(error.http || 500, {
        error: error.http
          ? error.message
          : "Storage unavailable. Check PostgreSQL.",
      });
    }
  });
  await new Promise((resolve, reject) =>
    server
      .once("error", reject)
      .listen(
        Number(env.PORT ?? 4296),
        container ? "0.0.0.0" : "127.0.0.1",
        resolve,
      ),
  );
  return {
    url: "http://127.0.0.1:" + server.address().port,
    db: store.db,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await store.db.end();
    },
  };
}
