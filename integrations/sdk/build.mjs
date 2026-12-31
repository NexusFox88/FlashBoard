import { build } from "esbuild";
import { readFile, copyFile, mkdir } from "node:fs/promises";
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
for (const name of ["index", "react"]) {
  const path = "dist/types/integrations/sdk/" + name + ".d.ts";
  if ((await readFile(path, "utf8")).includes("../"))
    throw Error("Server types leaked into declarations");
  await copyFile(path, "dist/" + name + ".d.ts");
  await build({
    entryPoints: [name + (name === "react" ? ".tsx" : ".ts")],
    bundle: true,
    packages: "external",
    format: "esm",
    platform: name === "react" ? "browser" : "node",
    target: "es2022",
    jsx: "automatic",
    outfile: "dist/" + name + ".js",
  });
}
await copyFile("styles.css", "dist/styles.css");
