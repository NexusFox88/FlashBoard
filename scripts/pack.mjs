import { mkdir, mkdtemp, writeFile, rename, rm, cp } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
import {
  releasePackages,
  releaseVersion,
  releaseSource,
  artifactInfo,
  verifyRelease,
} from "./release-manifest.mjs";
const root = resolve(".");
const version = await releaseVersion(root);
const source = releaseSource(process.env);
const output = join(root, "release");
await mkdir(output, { recursive: true });
const staging = await mkdtemp(join(output, ".pack-"));
try {
  const packages = [];
  for (const name of releasePackages) {
    const filename = `flash_board-${name}-${version}.tgz`;
    const result = spawnSync(
      "npm",
      [
        "pack",
        "--workspace",
        `@flash_board/${name}`,
        "--pack-destination",
        staging,
        "--ignore-scripts",
        "--json",
      ],
      { encoding: "utf8" },
    );
    if (result.status !== 0)
      throw new Error(`Packing @flash_board/${name} failed`);
    const packed = JSON.parse(result.stdout);
    if (
      packed.length !== 1 ||
      packed[0].filename !== filename ||
      packed[0].name !== `@flash_board/${name}` ||
      packed[0].version !== version
    )
      throw new Error("Unexpected packed artifact identity");
    packages.push({
      name: `@flash_board/${name}`,
      filename,
      ...(await artifactInfo(staging, filename)),
    });
  }
  const manifest = { format: 1, version, ...source, packages };
  await writeFile(
    join(staging, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  await writeFile(
    join(staging, "SHA256SUMS"),
    packages.map((item) => `${item.sha256}  ${item.filename}\n`).join(""),
  );
  const companionFiles = ["verify-release.mjs", "release-manifest.mjs"];
  for (const filename of companionFiles)
    await cp(join(root, "scripts", filename), join(staging, filename));
  await cp(
    join(root, "docs", "PACKAGE_INSTALL.md"),
    join(staging, "README.md"),
  );
  await verifyRelease(staging);
  // Publish the manifest last. A partial replacement fails verification, never installs silently.
  for (const filename of [
    ...packages.map((item) => item.filename),
    ...companionFiles,
    "README.md",
    "SHA256SUMS",
    "manifest.json",
  ])
    await rename(join(staging, filename), join(output, filename));
  await verifyRelease(output);
  process.stdout.write(JSON.stringify({ packed: true, ...manifest }) + "\n");
} finally {
  await rm(staging, { recursive: true, force: true });
}
