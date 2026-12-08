import { mkdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
await mkdir("release", { recursive: true });
for (const name of ["schema", "client", "react", "cli"]) {
  const r = spawnSync(
    "npm",
    [
      "pack",
      "--workspace",
      `@flashboard/${name}`,
      "--pack-destination",
      "release",
    ],
    { stdio: "inherit" },
  );
  if (r.status !== 0) process.exit(r.status ?? 1);
}
