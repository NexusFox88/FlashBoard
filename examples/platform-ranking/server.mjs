import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import express from "express";
import { build } from "esbuild";
import { ReportError } from "@flash_board/sdk";
import { fixture, reference } from "./fixture.mjs";
import { rankingReport, validRequest } from "./ranking.mjs";

// In an app, pass the existing pool and an authorization function that reads
// current permissions from the host. Never derive scope from the request body.
export function attachRanking(app, db, authorize) {
  const ranking = rankingReport(db, authorize);
  app.post("/report", async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    if (!validRequest(req.body)) return res.sendStatus(400);
    try {
      const result = await ranking.run(req, {
        filters: req.body.filters,
        drill: { chartId: "top_users", index: 0 },
      });
      res.json(result);
    } catch (error) {
      res.sendStatus(error instanceof ReportError ? error.status : 500);
    }
  });
}

// Loopback-only simulator for synthetic data. Never mount these session controls
// in a real application. No role or user identifier comes from a report filter.
export function demo(db) {
  const app = express();
  const sessions = new Map();
  function key(req) {
    const auth = req.get("Authorization");
    if (auth !== undefined) return /^Bearer (\S+)$/.exec(auth)?.[1];
    return /(?:^|; *)ranking_demo=([^;]+)/.exec(req.get("cookie") || "")?.[1];
  }
  const authorize = (req) => {
    const viewer = sessions.get(key(req));
    return viewer?.allowed
      ? { workspace: "studio", viewerId: viewer.viewerKey }
      : null;
  };
  app.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    const origin = req.get("origin");
    if (origin && origin !== "http://" + req.get("host"))
      return res.sendStatus(403);
    next();
  });
  app.use(express.json({ limit: "2kb" }));
  app.get("/session", (req, res) => {
    let viewer = sessions.get(key(req));
    if (!viewer) {
      const id = randomUUID();
      viewer = { allowed: true, viewerKey: randomUUID() };
      sessions.set(id, viewer);
      if (req.query.demo === "bearer")
        return res.json({ ...viewer, demoToken: id });
      res.cookie("ranking_demo", id, { httpOnly: true, sameSite: "strict" });
    }
    res.json(viewer);
  });
  app.use(["/admin", "/session", "/report"], (req, res, next) => {
    if (!sessions.has(key(req))) return res.sendStatus(401);
    next();
  });
  app.post("/session", (req, res) => {
    if (typeof req.body?.allowed !== "boolean") return res.sendStatus(400);
    const viewer = { allowed: req.body.allowed, viewerKey: randomUUID() };
    sessions.set(key(req), viewer);
    res.json(viewer);
  });
  app.get(
    ["/admin/engagement-stats", "/admin/top-users", "/admin/reward-stats"],
    async (req, res) => {
      const viewer = authorize(req);
      if (!viewer) return res.sendStatus(403);
      const result = await reference(db, viewer.workspace);
      if (authorize(req)?.viewerId !== viewer.viewerId)
        return res.sendStatus(403);
      if (req.path.endsWith("reward-stats"))
        return res.json([
          { reward_type: "badge", total_rewards: 38, total_amount: 100 },
        ]);
      if (req.path.endsWith("engagement-stats"))
        return res.json({ platforms: result.platforms });
      res.json({ top_users: result.top_users });
    },
  );
  attachRanking(app, db, authorize);
  app.use((error, req, res, next) =>
    res.sendStatus(error.status === 400 ? 400 : 500),
  );
  return app;
}

export async function serve(port = 0) {
  const db = await fixture();
  const app = demo(db);
  const js = await build({
    entryPoints: ["app.jsx"],
    jsx: "automatic",
    write: false,
    bundle: true,
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  app.get("/app.js", (_, res) => res.type("js").send(js.outputFiles[0].text));
  app.get("/style.css", (_, res) =>
    res.sendFile("style.css", { root: process.cwd() }),
  );
  app.get("/", (_, res) =>
    res.type("html").send(`<!doctype html>
  <html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Platform rankings · FlashBoard</title><link rel="stylesheet" href="/style.css">
  <div id="root"></div><script src="/app.js"></script></html>`),
  );
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(port, "127.0.0.1", (err) =>
      err ? reject(err) : resolve(listener),
    );
  });
  return {
    url: "http://127.0.0.1:" + server.address().port,
    async close() {
      server.close();
      server.closeAllConnections();
      await db.close();
    },
  };
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = await serve(Number(process.env.PORT || 4391));
  console.log("Synthetic ranking demo at", host.url);
}
