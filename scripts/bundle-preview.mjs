import { mkdtemp, mkdir, cp, writeFile, rm, lstat } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { artifactInfo, verifyRelease } from "./release-manifest.mjs";

/** Package an already verified directory; never rebuild packages or publish remotely. */
export async function bundlePreview(source, destination) {
  const input = resolve(source);
  const output = resolve(destination);
  const manifest = await verifyRelease(input);
  const files = [
    ...manifest.packages.map((item) => item.filename),
    "manifest.json",
    "SHA256SUMS",
    "verify-release.mjs",
    "release-manifest.mjs",
    "README.md",
  ];
  try {
    await lstat(join(input, "SOURCE.json"));
    files.push("SOURCE.json");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  for (const file of files) await artifactInfo(input, file);
  // Copy only explicitly selected files: no .env, database, or unrelated artifacts.
  const staging = await mkdtemp(join(tmpdir(), "flashboard-bundle-"));
  let ownsOutput = false;
  try {
    for (const file of files) await cp(join(input, file), join(staging, file));
    await verifyRelease(staging);
    await mkdir(output); // Existing directories and missing parents fail without modification.
    ownsOutput = true;
    const filename = `flashboard-preview-${manifest.version}-${manifest.sourceCommit?.slice(0, 12) ?? "local"}.tar.gz`;
    execFileSync(
      "tar",
      ["-czf", join(output, filename), "-C", staging, ...files],
      { stdio: "pipe" },
    );
    const info = await artifactInfo(output, filename);
    await writeFile(
      join(output, `${filename}.sha256`),
      `${info.sha256}  ${filename}\n`,
      { flag: "wx" },
    );
    return {
      bundled: true,
      version: manifest.version,
      ...(manifest.sourceCommit ? { sourceCommit: manifest.sourceCommit } : {}),
      directory: output,
      filename,
      ...info,
    };
  } catch (error) {
    if (ownsOutput) await rm(output, { recursive: true, force: true });
    throw error;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    if (process.argv.length !== 4)
      throw new Error("Expected source and new destination");
    console.log(
      JSON.stringify(await bundlePreview(process.argv[2], process.argv[3])),
    );
  } catch {
    console.error(
      JSON.stringify({
        error: {
          code: "BUNDLE_FAILED",
          message:
            "Use RELEASE_DIRECTORY NEW_OUTPUT_DIRECTORY. Supply a complete verified bundle, an existing output parent and tar on PATH. Existing output is never overwritten.",
        },
      }),
    );
    process.exitCode = 1;
  }
}
