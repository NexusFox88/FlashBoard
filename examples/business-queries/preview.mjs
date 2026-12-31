import { build } from "esbuild";
import { createServer } from "node:http";
import { dashboard } from "./sdk.mjs";

const bundle = await build({
  entryPoints: ["charts.jsx"],
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Two renderers, one report</title>
<style>body{max-width:720px;margin:auto;padding:20px;color:#162539;font:16px/1.6 system-ui}h1{letter-spacing:-.04em}h2{font-size:16px}button{font:inherit;padding:5px 10px;margin:0 6px 6px 0;background:#f1f6fa;color:inherit;border:1px solid #d2deea;border-radius:6px;cursor:pointer}td,th{text-align:right;padding:8px}table{width:100%}</style>
<main></main><script src="/charts.js"></script></html>`;
const server = createServer(async (req, res) => {
  if (req.url === "/" || req.url === "/charts.js") {
    const script = req.url === "/charts.js";
    res.writeHead(200, {
      "Content-Type": script ? "application/javascript" : "text/html",
    });
    return res.end(script ? bundle.outputFiles[0].contents : html);
  }
  if (req.url !== "/report" || req.method !== "POST") {
    res.writeHead(404);
    return res.end();
  }
  // This loopback example has only synthetic orders. In an app use the signed-in viewer.
  try {
    const result = await dashboard.handle(
      new Request("http://localhost/report", {
        method: "POST",
        headers: { "Content-Type": req.headers["content-type"] ?? "" },
        body: req,
        duplex: "half",
      }),
      { viewer: "Ada" },
    );
    res.writeHead(result.status, Object.fromEntries(result.headers));
    res.end(await result.text());
  } catch {
    res.writeHead(400);
    res.end();
  }
});
server.listen(Number(process.env.PORT ?? 4152), "127.0.0.1", () =>
  console.log("http://127.0.0.1:" + server.address().port),
);
export default server;
