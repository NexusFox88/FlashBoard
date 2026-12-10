import { readFile, lstat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
const commitPattern = /^[a-f0-9]{40}$/;
export function releaseSource(env) {
  if (env.GITHUB_ACTIONS !== "true") return {};
  if (typeof env.GITHUB_SHA !== "string" || !commitPattern.test(env.GITHUB_SHA))
    throw new Error("CI source commit is missing or invalid");
  return { sourceCommit: env.GITHUB_SHA };
}
export const releasePackages = ["schema", "client", "react", "cli"];
const versionPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
export async function releaseVersion(root) {
  const { version } = JSON.parse(
    await readFile(join(root, "package.json"), "utf8"),
  );
  if (typeof version !== "string" || !versionPattern.test(version))
    throw new Error("Invalid release version");
  for (const name of releasePackages) {
    const pkg = JSON.parse(
      await readFile(join(root, "packages", name, "package.json"), "utf8"),
    );
    if (pkg.name !== `@flash_board/${name}` || pkg.version !== version)
      throw new Error(
        "Release package names and versions must match the workspace release",
      );
    for (const section of [
      "dependencies",
      "devDependencies",
      "peerDependencies",
      "optionalDependencies",
    ])
      for (const [dependency, range] of Object.entries(pkg[section] ?? {}))
        if (
          dependency.startsWith("@flash_board/") &&
          (!releasePackages.includes(
            dependency.slice("@flash_board/".length),
          ) ||
            range !== version)
        )
          throw new Error(
            "Internal release dependencies must pin the matching release version",
          );
  }
  return version;
}
export async function artifactInfo(directory, filename) {
  const path = join(directory, filename);
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size <= 0)
    throw new Error("Release artifact must be a nonempty regular file");
  return {
    size: stat.size,
    sha256: createHash("sha256")
      .update(await readFile(path))
      .digest("hex"),
  };
}
export async function verifyRelease(directory) {
  const manifest = JSON.parse(
    await readFile(join(directory, "manifest.json"), "utf8"),
  );
  if (
    manifest.format !== 1 ||
    (manifest.sourceCommit !== undefined &&
      (typeof manifest.sourceCommit !== "string" ||
        !commitPattern.test(manifest.sourceCommit))) ||
    typeof manifest.version !== "string" ||
    !versionPattern.test(manifest.version) ||
    !Array.isArray(manifest.packages) ||
    manifest.packages.length !== releasePackages.length
  )
    throw new Error("Invalid release manifest");
  for (const [i, name] of releasePackages.entries()) {
    const item = manifest.packages[i];
    const filename = `flash_board-${name}-${manifest.version}.tgz`;
    if (
      !item ||
      item.name !== `@flash_board/${name}` ||
      item.filename !== filename ||
      !Number.isSafeInteger(item.size) ||
      item.size <= 0 ||
      typeof item.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(item.sha256)
    )
      throw new Error("Invalid release artifact entry");
    const actual = await artifactInfo(directory, filename);
    if (actual.size !== item.size || actual.sha256 !== item.sha256)
      throw new Error("Release artifact integrity check failed");
  }
  const expected = manifest.packages
    .map((item) => `${item.sha256}  ${item.filename}\n`)
    .join("");
  if ((await readFile(join(directory, "SHA256SUMS"), "utf8")) !== expected)
    throw new Error("Release checksum list does not match manifest");
  return manifest;
}
