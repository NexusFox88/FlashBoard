import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  rm,
  mkdir,
  writeFile,
  readdir,
} from "node:fs/promises";
import { cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { fetchPreview, previewEvidence } from "../scripts/fetch-preview.mjs";
const repo = { full_name: "NexusFox88/FlashBoard" };
const run = {
  id: 123,
  run_attempt: 2,
  head_sha: "a".repeat(40),
  repository: repo,
  head_repository: repo,
  path: ".github/workflows/upstream.yml",
  event: "push",
  status: "completed",
  conclusion: "success",
};
const check = { ...run, id: 456, path: ".github/workflows/verify.yml" };

test("preview requires successful canonical workflows for the exact source", () => {
  assert.equal(previewEvidence(run, [check]).sourceCommit, run.head_sha);
  for (const patch of [
    { conclusion: "failure" },
    { status: "in_progress" },
    { event: "pull_request" },
    { head_sha: "bad" },
    { run_attempt: 0 },
    { repository: { full_name: "fork/repo" } },
    { head_repository: { full_name: "fork/repo" } },
    { path: ".github/workflows/other.yml" },
  ]) {
    assert.throws(() => previewEvidence({ ...run, ...patch }, [check]));
  }
  for (const patch of [
    { head_sha: "b".repeat(40) },
    { conclusion: "failure" },
    { event: "pull_request" },
    { head_repository: { full_name: "fork/repo" } },
  ])
    assert.throws(() => previewEvidence(run, [{ ...check, ...patch }]));
  assert.throws(() => previewEvidence(run, []));
});

test("preview installs only verified matching bytes, records evidence and preserves existing destinations", async () => {
  const root = await mkdtemp(join(tmpdir(), "flashboard-fetch-test-"));
  try {
    const source = join(root, "source");
    await mkdir(source);
    for (const filename of [
      "README.md",
      "verify-release.mjs",
      "release-manifest.mjs",
    ])
      await writeFile(join(source, filename), "synthetic companion fixture");
    const packages = [];
    for (const name of ["schema", "client", "react", "cli"]) {
      const filename = `flash_board-${name}-0.1.0.tgz`;
      const content = Buffer.from(`synthetic integrity fixture ${name}`);
      await writeFile(join(source, filename), content);
      packages.push({
        name: `@flash_board/${name}`,
        filename,
        size: content.length,
        sha256: createHash("sha256").update(content).digest("hex"),
      });
    }
    const manifest = {
      format: 1,
      version: "0.1.0",
      sourceCommit: run.head_sha,
      packages,
    };
    await writeFile(join(source, "manifest.json"), JSON.stringify(manifest));
    await writeFile(
      join(source, "SHA256SUMS"),
      packages.map((p) => `${p.sha256}  ${p.filename}\n`).join(""),
    );
    let downloads = 0;
    const gh = (args) => {
      if (args[0] === "api")
        return JSON.stringify(
          args.includes("--paginate") ? [{ workflow_runs: [check] }] : run,
        );
      downloads++;
      assert.equal(
        args[args.indexOf("--name") + 1],
        `flashboard-preview-${run.head_sha}-2`,
      );
      cpSync(source, args.at(-1), { recursive: true });
      return "";
    };
    const target = join(root, "received");
    const result = await fetchPreview(["123", target], gh);
    assert.equal(result.version, "0.1.0");
    assert.equal(
      JSON.parse(await readFile(join(target, "SOURCE.json"))).sourceCommit,
      run.head_sha,
    );
    await assert.rejects(fetchPreview(["123", target], gh));
    assert.equal(downloads, 1);
    assert.equal(
      JSON.parse(await readFile(join(target, "SOURCE.json"))).version,
      "0.1.0",
    );
    await rm(join(source, "README.md"));
    await assert.rejects(fetchPreview(["123", join(root, "incomplete")], gh));
    await writeFile(join(source, "README.md"), "synthetic companion fixture");
    await writeFile(
      join(source, "manifest.json"),
      JSON.stringify({ ...manifest, sourceCommit: "b".repeat(40) }),
    );
    await assert.rejects(fetchPreview(["123", join(root, "wrong")], gh));
    await writeFile(join(source, "manifest.json"), JSON.stringify(manifest));
    await writeFile(join(source, packages[0].filename), "corrupt");
    await assert.rejects(fetchPreview(["123", join(root, "corrupt")], gh));
    assert.deepEqual((await readdir(root)).sort(), ["received", "source"]);
    await assert.rejects(
      fetchPreview(["123", "extra", "bad"], () => assert.fail("no request")),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
