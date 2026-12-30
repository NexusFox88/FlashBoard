import { build } from "esbuild";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  copyFileSync,
  mkdirSync,
} from "node:fs";
const { origin } = JSON.parse(readFileSync("portal.json", "utf8"));
if (
  !/^https:\/\/[a-z0-9.-]+$/.test(origin) ||
  new URL(origin).origin !== origin
)
  throw new Error("Exact HTTPS origin required");
const manifest = "manifest.yml";
const previous = existsSync(manifest)
  ? readFileSync(manifest, "utf8").match(
      /ari:cloud:ecosystem::app\/([0-9a-f-]{36})/,
    )?.[1]
  : "00000000-0000-0000-0000-000000000000";
if (!previous) throw new Error("Cannot preserve Forge ID");
writeFileSync(
  manifest,
  readFileSync("manifest.template.yml", "utf8")
    .replace("__ORIGIN__", origin)
    .replace("__APP_ID__", previous),
);
mkdirSync("dist", { recursive: true });
for (const file of ["index.html", "report.css"])
  copyFileSync("ui/" + file, "dist/" + file);
await build({
  entryPoints: ["ui/index.js"],
  outfile: "dist/index.js",
  bundle: true,
  minify: true,
  legalComments: "linked",
  define: { "process.env.NODE_ENV": '"production"' },
});
