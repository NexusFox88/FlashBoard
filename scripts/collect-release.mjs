// Release operator only. Read public registries and canonical CI, never publish.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  writeFile,
  readdir,
  rm,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { matchesInstallRun } from "./release-revisions.mjs";
import { verifyRuns } from "./check-release-runs.mjs";
import { installationEvidence } from "./record-onboarding.mjs";
import { releasePackages, verifyRelease } from "./release-manifest.mjs";

const repo = "NexusFox88/FlashBoard";
const imageRepo = "nexusfox88/flashboard";
const digest = (b) => createHash("sha256").update(b).digest("hex");
const digestPattern = /^sha256:[a-f0-9]{64}$/;
const today = () => new Date().toISOString();
function need(ok, why) {
  if (!ok) throw new Error(why);
}
function gh(...args) {
  try {
    return execFileSync("gh", args, {
      encoding: "utf8",
      timeout: 90000,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    throw new Error(
      "GitHub read failed. Check gh access, run ID and artifact retention.",
    );
  }
}
const github = {
  runs(id, acceptanceIds) {
    const prefix = "repos/" + repo + "/actions/runs";
    const run = JSON.parse(gh("api", prefix + "/" + id));
    need(/^[a-f0-9]{40}$/.test(run.head_sha), "Invalid upstream revision");
    const rows = JSON.parse(
      gh(
        "api",
        "--paginate",
        "--slurp",
        prefix + "?head_sha=" + run.head_sha + "&per_page=100",
      ),
    ).flatMap((p) => p.workflow_runs);
    for (const runId of acceptanceIds) {
      if (!rows.some((row) => row.id === runId))
        rows.push(JSON.parse(gh("api", prefix + "/" + runId)));
    }
    return rows;
  },
  download(id, name, dir) {
    gh(
      "run",
      "download",
      String(id),
      "--repo",
      repo,
      "--name",
      name,
      "--dir",
      dir,
    );
  },
};

export function selectRuns(rows, upstream, ids) {
  const sha = rows.find((r) => r.id === upstream)?.head_sha;
  need(/^[a-f0-9]{40}$/.test(sha), "Missing upstream run");
  need(
    ids.length === 0 || (ids.length === 4 && new Set(ids).size === 4),
    "Supply distinct publication and acceptance runs",
  );
  const valid = rows.filter(
    (r) =>
      r.head_repository?.full_name === repo &&
      r.repository?.full_name === repo &&
      r.conclusion === "success" &&
      r.status === "completed" &&
      ["push", "workflow_dispatch"].includes(r.event),
  );
  const get = (file, id, manual = false) => {
    const r = valid.find(
      (r) =>
        r.path === ".github/workflows/" + file + ".yml" &&
        (file === "registry-acceptance"
          ? matchesInstallRun(
              sha,
              r.head_sha,
              r.id,
              id === ids[1] ? "base" : "native",
            )
          : r.head_sha === sha) &&
        (id === undefined || r.id === id) &&
        (!manual || r.event === "workflow_dispatch"),
    );
    need(
      r && Number.isSafeInteger(r.run_attempt) && r.run_attempt > 0,
      "Missing successful " + file + " workflow for this revision",
    );
    return {
      workflowName: r.name,
      headSha: r.head_sha,
      status: r.status,
      event: r.event,
      conclusion: r.conclusion,
      databaseId: r.id,
      attempt: r.run_attempt,
      url: "https://github.com/" + repo + "/actions/runs/" + r.id,
    };
  };
  const sourceRuns = [
    get("upstream", upstream),
    ...["verify", "onboarding", "docs"].map((name) => get(name)),
  ];
  if (
    rows.some(
      (r) => r.head_sha === sha && r.path === ".github/workflows/showcase.yml",
    )
  )
    sourceRuns.push(get("showcase"));
  verifyRuns(
    { gate: "Release", sha, ids: sourceRuns.map((r) => String(r.databaseId)) },
    rows,
  );
  return {
    sourceCommit: sha,
    sourceRuns,
    ...(ids.length
      ? {
          publication: get("publish", ids[0], true),
          acceptance: ids
            .slice(1)
            .map((id) => get("registry-acceptance", id, true)),
        }
      : {}),
  };
}

// Only read the expected members to memory. No extraction of arbitrary paths or execution of archived code.
async function bundle(work, run, io) {
  const sourceCommit = run.headSha;
  const dir = join(work, "archive");
  await io.download(
    run.databaseId,
    "flashboard-portable-" + sourceCommit + "-" + run.attempt,
    dir,
  );
  const files = await readdir(dir);
  const name = files.find((n) =>
    /^flashboard-preview-\d+\.\d+\.\d+-[0-9a-f]{12}\.tar\.gz$/.test(n),
  );
  need(
    name && files.length === 2 && files.includes(name + ".sha256"),
    "Invalid portable artifact",
  );
  const archive = join(dir, name);
  const bytes = await readFile(archive);
  const sha256 = digest(bytes);
  need(
    (await readFile(archive + ".sha256", "utf8")).trim() ===
      sha256 + "  " + name,
    "Portable archive checksum mismatch",
  );
  const version = name.split("-")[2];
  need(
    name ===
      "flashboard-preview-" +
        version +
        "-" +
        sourceCommit.slice(0, 12) +
        ".tar.gz",
    "Archive revision mismatch",
  );
  const pkgDir = join(work, "packages");
  await mkdir(pkgDir);
  const names = [
    ...releasePackages.map((n) => "flash_board-" + n + "-" + version + ".tgz"),
    "manifest.json",
    "SHA256SUMS",
    "README.md",
    "release-manifest.mjs",
    "verify-release.mjs",
  ];
  const tar = (...args) =>
    execFileSync("tar", args, {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 10000,
      maxBuffer: 16 * 1024 * 1024,
    });
  need(
    tar("-tzf", archive).toString().trim().split("\n").sort().join("\n") ===
      names.sort().join("\n"),
    "Unexpected archive contents",
  );
  for (const entry of names)
    await writeFile(join(pkgDir, entry), tar("-xOzf", archive, entry), {
      flag: "wx",
    });
  const manifest = await verifyRelease(pkgDir);
  need(
    manifest.version === version && manifest.sourceCommit === sourceCommit,
    "Archive manifest mismatch",
  );
  return {
    bytes,
    bundle: {
      filename: "flashboard-preview-" + version + ".tar.gz",
      bytes: bytes.length,
      sha256,
      sourceRun: run.databaseId,
      manifest,
      localRebuild: false,
    },
  };
}

async function getBytes(url, headers = {}) {
  const res = await fetch(url, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  need(
    res.ok,
    "Anonymous registry read failed for " +
      new URL(url).pathname +
      " (" +
      res.status +
      ")",
  );
  return Buffer.from(await res.arrayBuffer());
}
export async function readRegistries(manifest, read = getBytes) {
  const { version, sourceCommit } = manifest;
  const packages = await Promise.all(
    manifest.packages.map(async (entry) => {
      const name = entry.name;
      const base = "https://registry.npmjs.org/";
      const pkg = JSON.parse(
        await read(base + name.replace("/", "%2f") + "/" + version),
      );
      const tarball =
        base + name + "/-/" + name.split("/")[1] + "-" + version + ".tgz";
      need(
        pkg.name === name &&
          pkg.version === version &&
          pkg.dist?.tarball === tarball,
        "Unexpected npm source for " + name,
      );
      const bytes = await read(tarball);
      const integrity =
        "sha512-" + createHash("sha512").update(bytes).digest("base64");
      need(
        pkg.dist.integrity === integrity &&
          digest(bytes) === entry.sha256 &&
          bytes.length === entry.size,
        "npm archive differs from CI for " + name,
      );
      return { name, version, tarball, integrity, sha256: entry.sha256 };
    }),
  );
  const auth = JSON.parse(
    await read(
      "https://ghcr.io/token?service=ghcr.io&scope=repository:" +
        imageRepo +
        ":pull",
    ),
  );
  need(auth.token, "Anonymous GHCR access unavailable");
  const headers = {
    Authorization: "Bearer " + auth.token,
    Accept: [
      "application/vnd.oci.image.index.v1+json",
      "application/vnd.docker.distribution.manifest.list.v2+json",
      "application/vnd.oci.image.manifest.v1+json",
      "application/vnd.docker.distribution.manifest.v2+json",
    ].join(", "),
  };
  const get = (ref) =>
    read("https://ghcr.io/v2/" + imageRepo + "/manifests/" + ref, headers);
  const images = await Promise.all(
    [version, version + "-native", version + "-trino"].map(async (tag) => {
      const bytes = await get(tag);
      const index = JSON.parse(bytes);
      const platforms = await Promise.all(
        ["amd64", "arm64"].map(async (architecture) => {
          const found = index.manifests?.filter(
            (m) =>
              m.platform?.os === "linux" &&
              m.platform.architecture === architecture,
          );
          need(
            found?.length === 1 && digestPattern.test(found[0].digest),
            "Missing unique platform " + tag + " " + architecture,
          );
          const manifestDigest = found[0].digest;
          const body = await get(manifestDigest);
          const configDigest = JSON.parse(body).config?.digest;
          need(
            "sha256:" + digest(body) === manifestDigest &&
              digestPattern.test(configDigest),
            "Invalid platform manifest " + tag + " " + architecture,
          );
          return { architecture, manifestDigest, configDigest };
        }),
      );
      return { tag, digest: "sha256:" + digest(bytes), platforms };
    }),
  );
  return {
    version,
    sourceCommit,
    checkedAt: today(),
    anonymousRegistryChecks: true,
    packages,
    images,
  };
}

async function receipts(work, acceptance, io) {
  const result = [];
  for (const [i, [profile, source]] of [
    ["base", "postgres"],
    ["native", "postgres"],
    ["native", "tutorial-sqlite"],
  ].entries()) {
    const workflow = acceptance[i];
    const receipts = [];
    for (const runner of ["ubuntu-24.04", "ubuntu-24.04-arm"]) {
      const name = ["public-install", profile, source, runner].join("-");
      const dir = join(work, name);
      await io.download(workflow.databaseId, name, dir);
      const r = JSON.parse(
        await readFile(join(dir, "public-install.json"), "utf8"),
      );
      need(!Object.hasOwn(r, "runner"), "Unexpected runner override");
      receipts.push({ runner, ...r });
    }
    result.push({ workflow, profile, source, receipts });
  }
  return result;
}
export async function collectRelease([id, target, ...ids], io = github) {
  need(
    target &&
      [id, ...ids].every(
        (v) => /^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)),
      ) &&
      [0, 4].includes(ids.length),
    "Usage: collect-release.mjs UPSTREAM_ID NEW_DIRECTORY [PUBLISH_ID BASE_PG_ID NATIVE_PG_ID TUTORIAL_ID]",
  );
  const { sourceCommit, sourceRuns, publication, acceptance } = selectRuns(
    await io.runs(Number(id), ids.slice(1).map(Number)),
    Number(id),
    ids.map(Number),
  );
  const work = await mkdtemp(join(tmpdir(), "flashboard-collect-"));
  try {
    const { bundle: archive, bytes } = await bundle(work, sourceRuns[0], io);
    const version = archive.manifest.version;
    const report = {
      format: 1,
      version,
      sourceCommit,
      sourceRuns,
      bundle: archive,
    };
    const stage = publication ? "registry-verified" : "candidate";
    if (publication) {
      report.publication = publication;
      report.publicAcceptance = await receipts(work, acceptance, io);
      report.publicRegistries = await readRegistries(archive.manifest, io.read);
      report.verifiedAt = today();
      installationEvidence(version, report);
    }
    const output = publication ? "release-evidence.json" : "candidate.json";
    await mkdir(target, { mode: 0o700 });
    const write = (name, data) =>
      writeFile(join(target, name), data, { flag: "wx" });
    await write(archive.filename, bytes);
    await write(
      archive.filename + ".sha256",
      archive.sha256 + "  " + archive.filename + "\n",
    );
    await write(output, JSON.stringify(report, null, 2) + "\n");
    return {
      stage,
      sourceCommit,
      version,
      sha256: archive.sha256,
      output: join(target, output),
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    console.log(JSON.stringify(await collectRelease(process.argv.slice(2))));
  } catch (e) {
    console.error(
      e.code === "EEXIST"
        ? "Output exists. Choose a new directory."
        : e instanceof SyntaxError
          ? "Invalid JSON in release input."
          : e.message,
    );
    process.exitCode = 1;
  }
}
