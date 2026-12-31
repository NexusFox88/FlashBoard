import { spawnSync } from "node:child_process";
import { cp, chmod, rm, mkdir } from "node:fs/promises";
for (const name of ["schema", "client", "react", "cli"]) {
  const file = name === "react" ? "index.tsx" : "index.ts";
  const result = spawnSync(
    process.execPath,
    [
      "node_modules/typescript/bin/tsc",
      `packages/${name}/src/${file}`,
      ...(name === "cli" ? ["packages/cli/src/telemetry-send.ts"] : []),
      ...(name === "react" ? ["packages/react/src/chart.tsx"] : []),
      ...(name === "schema" || name === "client"
        ? [`packages/${name}/src/viewer.ts`]
        : []),
      "--target",
      "ES2022",
      "--module",
      "NodeNext",
      "--moduleResolution",
      "NodeNext",
      "--jsx",
      "react-jsx",
      "--strict",
      "--skipLibCheck",
      "--esModuleInterop",
      "--declaration",
      "--rootDir",
      `packages/${name}/src`,
      "--outDir",
      `packages/${name}/dist`,
    ],
    { stdio: "inherit" },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
  if (name === "client")
    await cp(
      "packages/cli/templates/embed-events.mjs",
      "packages/client/dist/embed.mjs",
    );
  if (name === "react")
    await cp("packages/react/src/styles.css", "packages/react/dist/styles.css");
  if (name === "cli") {
    await cp("apps/playground/public/logo.svg", "packages/cli/dist/logo.svg");
    await chmod("packages/cli/dist/index.js", 0o755);
    const examples = "packages/cli/dist/authoring";
    await rm(examples, { recursive: true, force: true });
    await mkdir(examples);
    for (const name of ["dataset", "query", "dashboard", "policy"])
      await cp(`examples/workflow/${name}.json`, `${examples}/${name}.json`);
  }
}

await rm("apps/server/dist", { recursive: true, force: true });
const server = spawnSync(
  process.execPath,
  [
    "node_modules/typescript/bin/tsc",
    "apps/server/src/index.ts",
    "--target",
    "ES2022",
    "--module",
    "NodeNext",
    "--moduleResolution",
    "NodeNext",
    "--strict",
    "--skipLibCheck",
    "--esModuleInterop",
    "--declaration",
    "--rootDir",
    "apps/server/src",
    "--outDir",
    "apps/server/dist",
  ],
  { stdio: "inherit" },
);
if (server.status !== 0) process.exit(server.status ?? 1);
