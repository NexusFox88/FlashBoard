import { syntheticRelease } from "./support/release-receipt.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  rm,
  readFile,
  writeFile,
  mkdir,
  readdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  collectRelease,
  readRegistries,
  selectRuns,
} from "../scripts/collect-release.mjs";
import { bundlePreview } from "../scripts/bundle-preview.mjs";
import { artifactInfo, releasePackages } from "../scripts/release-manifest.mjs";

const repository = { full_name: "NexusFox88/FlashBoard" };
const sha = "d".repeat(40);
const version = "0.3.0";
const runs = [
  "upstream",
  "verify",
  "onboarding",
  "docs",
  "publish",
  "registry-acceptance",
  "registry-acceptance",
  "registry-acceptance",
].map((name, i) => ({
  id: i + 1,
  name,
  path: ".github/workflows/" + name + ".yml",
  head_sha: sha,
  run_attempt: 1,
  repository,
  head_repository: repository,
  status: "completed",
  conclusion: "success",
  event: i < 4 ? "push" : "workflow_dispatch",
}));

test("release collector pins CI, publication and three distinct acceptance runs to one revision", () => {
  const ids = [5, 6, 7, 8];
  assert.equal(selectRuns(runs, 1, ids).sourceRuns.length, 4);
  assert.throws(() => selectRuns(runs, 1, [5, 6, 7, 7]));
  assert.throws(() => selectRuns(runs, 1, [5, 6, 7, 4]));
  for (const patch of [
    { head_sha: "a".repeat(40) },
    { head_repository: { full_name: "other/repo" } },
    { conclusion: "failure" },
    { status: "in_progress" },
    { event: "pull_request" },
  ]) {
    for (const index of [0, 2, 4, 5])
      assert.throws(() =>
        selectRuns(
          runs.map((r, i) => (i === index ? { ...r, ...patch } : r)),
          1,
          ids,
        ),
      );
  }
});

async function build(t) {
  const root = await mkdtemp(join(tmpdir(), "fb-release-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, "packages");
  await mkdir(dir);
  const packages = [];
  for (const name of releasePackages) {
    const filename = `flash_board-${name}-${version}.tgz`;
    await writeFile(join(dir, filename), name);
    packages.push({
      name: "@flash_board/" + name,
      filename,
      ...(await artifactInfo(dir, filename)),
    });
  }
  const manifest = { format: 1, version, sourceCommit: sha, packages };
  await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));
  await writeFile(
    join(dir, "SHA256SUMS"),
    packages.map((p) => p.sha256 + "  " + p.filename + "\n").join(""),
  );
  for (const file of [
    "README.md",
    "verify-release.mjs",
    "release-manifest.mjs",
  ])
    await writeFile(join(dir, file), "test only");
  const info = await bundlePreview(dir, join(root, "upload"));
  return {
    root,
    manifest,
    info,
    bytes: await readFile(join(root, "upload", info.filename)),
  };
}

test("only the verified CI archive is staged, without executing its helper scripts or publishing", async (t) => {
  const { root, info, bytes } = await build(t);
  const target = join(root, "new");
  const io = {
    runs: async () => runs,
    download: async (id, name, dir) => {
      assert.equal(id, 1);
      assert.equal(name, "flashboard-portable-" + sha + "-1");
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, info.filename), bytes);
      await writeFile(
        join(dir, info.filename + ".sha256"),
        info.sha256 + "  " + info.filename + "\n",
      );
    },
  };
  const args = ["1", target];
  const result = await collectRelease(args, io);
  assert.equal(result.stage, "candidate");
  assert.equal(result.sourceCommit, sha);
  const staged = `flashboard-preview-${version}.tar.gz`;
  assert.deepEqual(await readFile(join(target, staged)), bytes);
  assert.equal(
    await readFile(join(target, staged + ".sha256"), "utf8"),
    info.sha256 + "  " + staged + "\n",
  );
  assert.ok(!(await readdir(target)).includes("release-evidence.json"));
  await assert.rejects(collectRelease(args, io));
  bytes[0] ^= 1;
  await assert.rejects(
    collectRelease(["1", join(root, "broken")], io),
    /checksum/i,
  );
  assert.ok(!(await readdir(root)).includes("broken"));
  assert.deepEqual((await readFile(join(target, staged)))[0], bytes[0] ^ 1);
});

function fakeRegistries() {
  const json = (value) => Buffer.from(JSON.stringify(value));
  const sha256 = (b) =>
    "sha256:" + createHash("sha256").update(b).digest("hex");
  const entries = new Map();
  const metadata = {};
  const npm = "https://registry.npmjs.org/";
  for (const name of releasePackages) {
    const pkg = "@flash_board/" + name;
    const tarball = npm + pkg + "/-/" + name + "-" + version + ".tgz";
    const integrity =
      "sha512-" + createHash("sha512").update(name).digest("base64");
    entries.set(
      npm + pkg.replace("/", "%2f") + "/" + version,
      json({ name: pkg, version, dist: { tarball, integrity } }),
    );
    entries.set(tarball, Buffer.from(name));
    metadata[pkg] = integrity;
  }
  const url = "https://ghcr.io/v2/nexusfox88/flashboard/manifests/";
  const images = new Map();
  for (const tag of [version, version + "-native", version + "-trino"]) {
    const configs = {};
    const manifests = ["amd64", "arm64"].map((architecture) => {
      const digest = sha256(tag + architecture);
      configs[architecture] = digest;
      const body = json({ config: { digest } });
      entries.set(url + sha256(body), body);
      return { platform: { os: "linux", architecture }, digest: sha256(body) };
    });
    const index = json({ manifests });
    entries.set(url + tag, index);
    images.set(tag, { configs, digest: sha256(index) });
  }
  const read = (path, headers) => {
    if (path.startsWith("https://ghcr.io/token?"))
      return json({ token: "synthetic-pull-only" });
    if (path.startsWith(url))
      assert.equal(headers.Authorization, "Bearer synthetic-pull-only");
    else assert.equal(headers, undefined);
    assert.ok(entries.has(path));
    return entries.get(path);
  };
  return { read, entries, metadata, images };
}

test("collector refuses npm bytes or a platform manifest differing from the advertised digest", async (t) => {
  const { manifest } = await build(t);
  for (const [part, expected] of [
    [".tgz", /npm archive/],
    ["/sha256:", /platform manifest/],
  ]) {
    const { entries, read } = fakeRegistries();
    const url = [...entries.keys()].find((u) => u.includes(part));
    entries.set(url, Buffer.concat([entries.get(url), Buffer.from(" ")]));
    await assert.rejects(readRegistries(manifest, read), expected);
  }
});

test("release collector needs all six real-install results and never copies the registry token", async (t) => {
  const { root, info, bytes } = await build(t);
  const { read, metadata, images } = fakeRegistries();
  const { receipt } = syntheticRelease(version, sha);
  const io = {
    runs: async () => runs,
    read,
    download: async (id, name, dir) => {
      await mkdir(dir, { recursive: true });
      if (id === 1) {
        await writeFile(join(dir, info.filename), bytes);
        await writeFile(
          join(dir, info.filename + ".sha256"),
          info.sha256 + "  " + info.filename + "\n",
        );
        return;
      }
      const group = receipt.publicAcceptance[id - 6];
      const row = group.receipts.find(
        (r) =>
          name ===
          ["public-install", group.profile, group.source, r.runner].join("-"),
      );
      assert.ok(row);
      const { runner, ...r } = structuredClone(row);
      const im = images.get(
        group.profile === "base" ? version : version + "-native",
      );
      r.packages = metadata;
      r.image = "ghcr.io/nexusfox88/flashboard@" + im.digest;
      if (r.demos) r.demos.onboarding.image = r.image;
      r.publishedImage.id = im.configs[r.publishedImage.architecture];
      r.publishedImage.digests = [r.image];
      await writeFile(join(dir, "public-install.json"), JSON.stringify(r));
    },
  };
  const target = join(root, "ready");
  const args = ["1", target, "5", "6", "7", "8"];
  const result = await collectRelease(args, io);
  assert.equal(result.stage, "registry-verified");
  const saved = await readFile(result.output, "utf8");
  assert.ok(!saved.includes("synthetic-pull-only"));
  const report = JSON.parse(saved);
  assert.equal(report.publicAcceptance.flatMap((v) => v.receipts).length, 6);
  assert.equal(report.bundle.sha256, info.sha256);
  receipt.publicAcceptance[2].receipts[1].sourceBuildPerformed = true;
  const blocked = join(root, "blocked");
  await assert.rejects(
    collectRelease(["1", blocked, ...args.slice(2)], io),
    /without a source build/,
  );
  assert.ok(!(await readdir(root)).includes("blocked"));
});

test("a workflow-only Trino correction keeps the signed build and both runner receipts pinned", () => {
  const source = "a677ce1aea3d2cbfa8f40c6d483768236b9c3f1e";
  const head = "4144d140b20e232d806180df0884bb1ec283a580";
  const id = 51971171130;
  const rows = runs.map((r) => ({ ...r, head_sha: source }));
  rows[5] = { ...rows[5], id, head_sha: head };
  const selected = selectRuns(rows, 1, [5, id, 7, 8]);
  assert.equal(selected.acceptance[0].headSha, head);
  assert.equal(selected.publication.headSha, source);
  assert.throws(() => selectRuns(rows, 1, [5, 7, id, 8]));
  for (const change of [
    { id: id + 1 },
    { head_sha: sha },
    { conclusion: "failure" },
    { path: rows[4].path },
  ]) {
    const altered = rows.map((r) => (r.id === id ? { ...r, ...change } : r));
    assert.throws(() => selectRuns(altered, 1, [5, altered[5].id, 7, 8]));
  }
});
