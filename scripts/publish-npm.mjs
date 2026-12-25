import { execFileSync, spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { verifyRelease } from "./release-manifest.mjs";
const directory = resolve("release");
const manifest = await verifyRelease(directory);
for (const pkg of manifest.packages) {
  const archive = resolve(directory, pkg.filename);
  const existing = spawnSync(
    "npm",
    [
      "view",
      `${pkg.name}@${manifest.version}`,
      "dist.integrity",
      "--json",
      "--registry=https://registry.npmjs.org",
    ],
    { encoding: "utf8" },
  );
  if (existing.status === 0) {
    const expected =
      "sha512-" +
      createHash("sha512")
        .update(await readFile(archive))
        .digest("base64");
    if (JSON.parse(existing.stdout) !== expected)
      throw new Error(
        "Existing npm version differs from the verified archive; increment the version instead of overwriting",
      );
    console.log(
      JSON.stringify({
        alreadyPublished: pkg.name,
        version: manifest.version,
        integrityVerified: true,
      }),
    );
    continue;
  }
  let code;
  try {
    code = JSON.parse(existing.stdout).error?.code;
  } catch {}
  if (code !== "E404")
    throw new Error(
      "Could not verify npm version availability; check registry authentication and retry",
    );
  execFileSync(
    "npm",
    [
      "publish",
      archive,
      "--registry=https://registry.npmjs.org",
      "--access=public",
      "--tag=latest",
      "--provenance",
      "--ignore-scripts",
    ],
    { stdio: "inherit" },
  );
}
console.log(
  JSON.stringify({
    published: manifest.packages.map((p) => p.name),
    version: manifest.version,
  }),
);
