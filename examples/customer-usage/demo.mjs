import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { sample } from "./sample.mjs";

// Serve just the browser bundle and two synthetic reports on loopback.
const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(new URL(".", import.meta.url)),
  entryPoints: ["view.jsx"],
  outdir: "dist",
  bundle: true,
  write: false,
  define: { "process.env.NODE_ENV": '"production"' },
});
const files = new Map(
  outputFiles.map((file) => [
    file.path.endsWith(".css") ? "/view.css" : "/view.js",
    file.contents,
  ]),
);
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'",
  );
  if (req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Customer usage · FlashBoard</title><link rel="stylesheet" href="/view.css"><main></main><script src="/view.js"></script></html>`,
    );
  }
  if (files.has(req.url)) {
    res.writeHead(200, {
      "Content-Type": req.url.endsWith("css") ? "text/css" : "text/javascript",
    });
    return res.end(files.get(req.url));
  }
  if (req.url === "/demo/0" || req.url === "/demo/1") {
    try {
      const data = await sample(Number(req.url.at(-1)));
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(data));
    } catch {
      return res.writeHead(500).end();
    }
  }
  res.writeHead(404).end();
});
server.listen(Number(process.env.PORT ?? 4216), "127.0.0.1", () =>
  console.log("Sample usage • http://127.0.0.1:" + server.address().port),
);
