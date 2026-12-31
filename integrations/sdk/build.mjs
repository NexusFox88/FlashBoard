import { build } from "esbuild";
import { readFile, copyFile, mkdir, writeFile, chmod } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
await mkdir("dist", { recursive: true });
execFileSync(
  resolve("../../node_modules/.bin/tsc"),
  [
    "index.ts",
    "react.tsx",
    "--skipLibCheck",
    "--strict",
    "--jsx",
    "react-jsx",
    "--module",
    "nodenext",
    "--target",
    "es2022",
    "--declaration",
    "--emitDeclarationOnly",
    "--rootDir",
    "../..",
    "--outDir",
    "dist/types",
  ],
  { stdio: "inherit" },
);
for (const name of ["index", "react", "runtime", "queries", "headless"]) {
  const path = "dist/types/integrations/sdk/" + name + ".d.ts";
  if ((await readFile(path, "utf8")).includes("../"))
    throw Error("Server types leaked into declarations");
  await copyFile(path, "dist/" + name + ".d.ts");
  if (name === "runtime" || name === "queries") continue;
  await build({
    entryPoints: [name + (name === "react" ? ".tsx" : ".ts")],
    bundle: true,
    packages: "external",
    alias:
      name === "react"
        ? {
            "@flash_board/react/chart": resolve(
              "../../packages/react/src/chart.tsx",
            ),
          }
        : undefined,
    format: "esm",
    platform: name !== "index" ? "browser" : "node",
    target: "es2022",
    jsx: "automatic",
    outfile: "dist/" + name + ".js",
  });
}
await writeFile(
  "dist/styles.css",
  (await readFile("../../packages/react/src/styles.css", "utf8")) +
    "\n" +
    (await readFile("styles.css", "utf8")),
);
await build({
  entryPoints: ["cli.mjs"],
  bundle: true,
  packages: "external",
  format: "esm",
  platform: "node",
  target: "node22",
  outfile: "dist/cli.js",
  banner: { js: "#!/usr/bin/env node" },
});
await chmod("dist/cli.js", 0o755);
await build({
  entryPoints: ["../../packages/cli/src/telemetry-send.ts"],
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  outfile: "dist/telemetry-send.js",
});
