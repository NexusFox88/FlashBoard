// Publish a separately identifiable CLI build alongside the runnable website
// examples. All runtime dependencies resolve from the public npm registry.
import {
  mkdtemp,
  readFile,
  writeFile,
  cp,
  rm,
  mkdir,
  copyFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
const output = resolve(process.argv[2] ?? "apps/showcase/dist");
const dir = await mkdtemp(join(tmpdir(), "flashboard-cli-"));
try {
  const pkg = JSON.parse(await readFile("packages/cli/package.json", "utf8"));
  const registry = process.argv[3] === "--registry";
  if (registry) {
    // The npm CLI can ship a patch without retagging the service bundle.
    const [major, minor, patch] = pkg.version.split(".");
    if (
      pkg.name !== "@flash_board/cli" ||
      pkg.private ||
      !/^\d+\.\d+\.\d+$/.test(pkg.registryVersion) ||
      !pkg.registryVersion.startsWith(major + "." + minor + ".") ||
      Number(pkg.registryVersion.split(".")[2]) <= Number(patch)
    )
      throw Error("Expected a newer CLI patch on this service line");
    pkg.version = pkg.registryVersion;
  } else {
    pkg.private = true;
    pkg.version +=
      "-integration." +
      execFileSync("git", ["rev-parse", "--short=12", "HEAD"], {
        encoding: "utf8",
      }).trim();
  }
  delete pkg.registryVersion;
  await writeFile(join(dir, "package.json"), JSON.stringify(pkg, null, 2));
  for (const file of [...pkg.files, "README.md"])
    await cp(join("packages/cli", file), join(dir, file), { recursive: true });
  const [pack] = JSON.parse(
    execFileSync("npm", ["pack", "--ignore-scripts", "--json"], {
      cwd: dir,
      encoding: "utf8",
    }),
  );
  const filename = registry ? pack.filename : "flashboard-add.tgz";
  await mkdir(output, { recursive: true });
  await copyFile(join(dir, pack.filename), join(output, filename));
  const checksum = createHash("sha256")
    .update(await readFile(join(output, filename)))
    .digest("hex");
  await writeFile(
    join(output, filename + ".sha256"),
    checksum + "  " + filename + "\n",
  );
} finally {
  await rm(dir, { recursive: true, force: true });
}
