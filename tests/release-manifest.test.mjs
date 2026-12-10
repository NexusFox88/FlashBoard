import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
  symlink,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  releasePackages,
  releaseVersion,
  releaseSource,
  artifactInfo,
  verifyRelease,
} from "../scripts/release-manifest.mjs";

test("release verification rejects altered, missing, linked and path-substituted artifacts", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flashboard-release-"));
  const version = "1.2.3-preview.1";
  const packages = [];
  const save = async (manifest) => {
    await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));
    await writeFile(
      join(dir, "SHA256SUMS"),
      manifest.packages
        .map((item) => `${item.sha256}  ${item.filename}\n`)
        .join(""),
    );
  };
  try {
    for (const name of releasePackages) {
      const filename = `flash_board-${name}-${version}.tgz`;
      await writeFile(join(dir, filename), `test-${name}`);
      packages.push({
        name: `@flash_board/${name}`,
        filename,
        ...(await artifactInfo(dir, filename)),
      });
    }
    const manifest = { format: 1, version, packages };
    await save(manifest);
    assert.deepEqual(await verifyRelease(dir), manifest);
    const first = join(dir, packages[0].filename);
    const original = await readFile(first);
    await writeFile(first, Buffer.alloc(original.length, 65));
    await assert.rejects(verifyRelease(dir), /integrity/);
    await rm(first);
    await assert.rejects(verifyRelease(dir));
    await writeFile(join(dir, "outside"), original);
    await symlink(join(dir, "outside"), first);
    await assert.rejects(verifyRelease(dir), /regular file/);
    await rm(first);
    await writeFile(first, original);
    await writeFile(join(dir, "SHA256SUMS"), "altered");
    await assert.rejects(verifyRelease(dir), /checksum list/);
    for (const altered of [
      { ...manifest, format: 2 },
      ...[null, 42, "private-value", "a".repeat(39), "A".repeat(40)].map(
        (sourceCommit) => ({ ...manifest, sourceCommit }),
      ),
      { ...manifest, version: "../../elsewhere" },
      { ...manifest, packages: packages.slice(1) },
      {
        ...manifest,
        packages: [
          { ...packages[0], filename: "../outside" },
          ...packages.slice(1),
        ],
      },
      {
        ...manifest,
        packages: [packages[1], packages[1], ...packages.slice(2)],
      },
    ]) {
      await save(altered);
      await assert.rejects(verifyRelease(dir));
    }
    const attributed = { ...manifest, sourceCommit: "a".repeat(40) };
    await save(attributed);
    assert.deepEqual(await verifyRelease(dir), attributed);
    await save(manifest);
    assert.deepEqual(await verifyRelease(dir), manifest);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("release packages require consistent identities, versions and pinned internal dependencies", async () => {
  const root = await mkdtemp(join(tmpdir(), "flashboard-release-versions-"));
  const version = "2.3.4";
  try {
    await writeFile(join(root, "package.json"), JSON.stringify({ version }));
    for (const name of releasePackages) {
      await mkdir(join(root, "packages", name), { recursive: true });
      await writeFile(
        join(root, "packages", name, "package.json"),
        JSON.stringify({ name: `@flash_board/${name}`, version }),
      );
    }
    assert.equal(await releaseVersion(root), version);
    const path = join(root, "packages", "react", "package.json");
    for (const pkg of [
      { name: "@flash_board/react", version: "2.3.5" },
      { name: "other", version },
      {
        name: "@flash_board/react",
        version,
        dependencies: { "@flash_board/schema": "*" },
      },
      {
        name: "@flash_board/react",
        version,
        peerDependencies: { "@flash_board/client": "^2.3.4" },
      },
      {
        name: "@flash_board/react",
        version,
        dependencies: { "@flash_board/unknown": version },
      },
    ]) {
      await writeFile(path, JSON.stringify(pkg));
      await assert.rejects(releaseVersion(root));
    }
    await writeFile(
      path,
      JSON.stringify({
        name: "@flash_board/react",
        version,
        dependencies: { "@flash_board/schema": version },
        peerDependencies: { react: "^19" },
      }),
    );
    assert.equal(await releaseVersion(root), version);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("only CI bundles receive a validated commit label", () => {
  assert.deepEqual(releaseSource({}), {});
  assert.deepEqual(releaseSource({ GITHUB_SHA: "a".repeat(40) }), {});
  assert.deepEqual(
    releaseSource({ GITHUB_ACTIONS: "true", GITHUB_SHA: "a".repeat(40) }),
    { sourceCommit: "a".repeat(40) },
  );
  for (const GITHUB_SHA of [undefined, "", "private-secret", "A".repeat(40)])
    assert.throws(() => releaseSource({ GITHUB_ACTIONS: "true", GITHUB_SHA }), {
      message: "CI source commit is missing or invalid",
    });
});
