import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
  symlink,
  readdir,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { bundlePreview } from "../scripts/bundle-preview.mjs";
import { artifactInfo, verifyRelease } from "../scripts/release-manifest.mjs";

test("portable bundle preserves verified files, excludes unrelated data and refuses overwrite/corruption", async () => {
  const root = await mkdtemp(join(tmpdir(), "flashboard-bundle-test-"));
  try {
    const source = join(root, "source");
    await mkdir(source);
    const packages = [];
    for (const name of ["schema", "client", "react", "cli"]) {
      const filename = `flash_board-${name}-0.1.0.tgz`;
      await writeFile(join(source, filename), `synthetic archive ${name}`);
      packages.push({
        name: `@flash_board/${name}`,
        filename,
        ...(await artifactInfo(source, filename)),
      });
    }
    await writeFile(
      join(source, "manifest.json"),
      JSON.stringify({
        format: 1,
        version: "0.1.0",
        sourceCommit: "a".repeat(40),
        packages,
      }),
    );
    await writeFile(
      join(source, "SHA256SUMS"),
      packages.map((p) => `${p.sha256}  ${p.filename}\n`).join(""),
    );
    for (const file of [
      "README.md",
      "verify-release.mjs",
      "release-manifest.mjs",
      "SOURCE.json",
    ])
      await writeFile(join(source, file), "synthetic companion");
    await writeFile(join(source, ".env"), "must-not-ship");
    const output = join(root, "output");
    const result = await bundlePreview(source, output);
    const archive = join(output, result.filename);
    assert.equal(
      createHash("sha256")
        .update(await readFile(archive))
        .digest("hex"),
      result.sha256,
    );
    assert.equal(
      await readFile(archive + ".sha256", "utf8"),
      `${result.sha256}  ${result.filename}\n`,
    );
    const names = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" })
      .trim()
      .split("\n");
    assert.equal(names.length, 10);
    assert.ok(!names.includes(".env"));
    assert.ok(names.includes("SOURCE.json"));
    const extracted = join(root, "extracted");
    await mkdir(extracted);
    execFileSync("tar", ["-xzf", archive, "-C", extracted]);
    assert.equal((await verifyRelease(extracted)).sourceCommit, "a".repeat(40));
    for (const name of names)
      assert.deepEqual(
        await readFile(join(source, name)),
        await readFile(join(extracted, name)),
      );
    await assert.rejects(bundlePreview(source, output));
    assert.equal(
      (await artifactInfo(output, result.filename)).sha256,
      result.sha256,
    );
    await rm(join(source, "README.md"));
    await symlink(join(source, ".env"), join(source, "README.md"));
    await assert.rejects(bundlePreview(source, join(root, "symlink-output")));
    await writeFile(join(source, packages[0].filename), "corrupt");
    await assert.rejects(bundlePreview(source, join(root, "corrupt-output")));
    assert.deepEqual((await readdir(root)).sort(), [
      "extracted",
      "output",
      "source",
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
