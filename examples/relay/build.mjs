import { build } from "esbuild";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const read = (file) => readFile(file, "utf8");
const pkg = JSON.parse(await read("package.json"));
const { outputFiles } = await build({
  entryPoints: ["app.jsx"],
  bundle: true,
  minify: true,
  write: false,
  outdir: "dist",
  jsx: "automatic",
  loader: { ".woff2": "dataurl" },
  legalComments: "inline",
  define: {
    "process.env.NODE_ENV": '"production"',
    REPORT_SOURCE: JSON.stringify(await read("report.jsx")),
    INSTALL: JSON.stringify(
      "npm install @flash_board/ai-usage@" +
        pkg.dependencies["@flash_board/ai-usage"],
    ),
  },
});
const asset = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text;
const licenses = await Promise.all(
  [
    "@flash_board/ai-usage",
    "@fontsource-variable/host-grotesk",
    "react",
    "react-dom",
    "scheduler",
  ].map((n) => read("node_modules/" + n + "/LICENSE")),
);
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Relay · AI gateway usage dashboard for React</title>
<meta name="description" content="Replay a usage event, switch sample workspaces and inspect the React integration. An interactive FlashBoard example with synthetic AI gateway data.">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 34 30'%3E%3Cpath fill='%2308a184' d='M0 28 12 2h8L8 28zm12 0L24 2h8L20 28zm12 0 5-11 5 11z'/%3E%3C/svg%3E">
<style>${asset(".css")}</style></head><body><div id="app"></div>
<noscript>This interactive example needs JavaScript.</noscript>
<script>${asset(".js")}</script>
<!--${licenses.join("\n").replaceAll("--", "- -")}--></body></html>`;
await mkdir("dist", { recursive: true });
await writeFile("dist/index.html", html);
if (process.argv.includes("--serve")) {
  const server = createServer((req, res) => {
    if (req.url !== "/") return res.writeHead(404).end();
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(html);
  });
  server.listen(Number(process.env.PORT ?? 4296), "127.0.0.1", () =>
    console.log("Relay • http://127.0.0.1:" + server.address().port),
  );
}
