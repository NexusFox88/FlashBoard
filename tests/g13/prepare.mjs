// Create two isolated Next builds, never resolve a workspace package as the public control.
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
const dir = resolve(process.argv[2]);
const fromRegistry = process.argv[3] === "--public";
const manifest = fromRegistry
  ? null
  : JSON.parse(await readFile("release/manifest.json"));
const registryVersion = fromRegistry
  ? JSON.parse(await readFile("pkg.json", "utf8")).version
  : null;
const tarballs = fromRegistry
  ? ["client", "react", "schema"].map(
      (name) => "@flash_board/" + name + "@" + registryVersion,
    )
  : manifest.packages
      .filter((p) => p.name !== "@flash_board/cli")
      .map((p) => resolve("release", p.filename));
const run = (cwd, bin, args, options = {}) =>
  execFileSync(bin, args, {
    cwd,
    stdio: "inherit",
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
    ...options,
  });
await mkdir(dir);
for (const version of ["baseline", "candidate"]) {
  const root = join(dir, version);
  const app = join(root, "app");
  await mkdir(join(app, "api/viewer"), { recursive: true });
  for (const file of ["package.json", "package-lock.json"])
    await copyFile("tests/g13/" + file, join(root, file));
  run(root, "npm", [
    "ci",
    "--no-audit",
    "--no-fund",
    "--ignore-scripts",
    "--prefer-offline",
  ]);
  const candidate = version === "candidate";
  if (candidate) {
    run(root, "npm", [
      "install",
      "--ignore-scripts",
      "--no-save",
      "--no-fund",
      "--no-audit",
      "--prefer-offline",
      ...tarballs,
    ]);
    for (const name of ["schema", "client", "react"]) {
      const folder = join(root, "node_modules/@flash_board", name);
      assert.deepEqual(
        await readFile(join(folder, "dist/index.js")),
        await readFile(
          (fromRegistry ? "node_modules/@flash_board/" : "packages/") +
            name +
            "/dist/index.js",
        ),
      );
    }
    await copyFile("tests/g13/saved.jsx", join(app, "saved.jsx"));
    await mkdir(join(app, "compare"));
    await copyFile("tests/g13/page.jsx", join(app, "compare/page.jsx"));
    await copyFile("tests/g13/compare.jsx", join(app, "compare/saved.jsx"));
  } else {
    await writeFile(
      join(app, "saved.jsx"),
      `import { Chart } from "@flash_board/react";
  export function Saved({grant}) {return <Chart {...grant} chartId="markets"/>}`,
    );
  }
  const size = run(
    process.cwd(),
    process.execPath,
    [
      "scripts/check-viewer-size.mjs",
      root,
      ...(candidate ? [] : ["--baseline"]),
    ],
    { stdio: "pipe" },
  );
  await writeFile(join(dir, version + ".json"), size);
  await copyFile("tests/g13/page.jsx", join(app, "page.jsx"));
  await copyFile(
    "examples/next-postgres/app/api/viewer/route.js",
    join(app, "api/viewer/route.js"),
  );
  await copyFile(
    "examples/next-postgres/next.config.mjs",
    join(root, "next.config.mjs"),
  );
  await writeFile(
    join(app, "layout.jsx"),
    "export default function Layout({children}){return <html lang='en'><body>{children}</body></html>}",
  );
  run(root, process.execPath, [
    "node_modules/next/dist/bin/next",
    "build",
    "--webpack",
  ]);
}
