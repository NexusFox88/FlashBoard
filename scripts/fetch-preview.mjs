import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { artifactInfo, verifyRelease } from "./release-manifest.mjs";

const repository = "NexusFox88/FlashBoard";
const upstream = ".github/workflows/upstream.yml";
const independent = ".github/workflows/verify.yml";
function validateRun(run) {
  if (
    run.repository?.full_name !== repository ||
    run.head_repository?.full_name !== repository ||
    run.path !== upstream ||
    !["push", "workflow_dispatch"].includes(run.event) ||
    run.status !== "completed" ||
    run.conclusion !== "success" ||
    !/^[a-f0-9]{40}$/.test(run.head_sha) ||
    !Number.isSafeInteger(run.id) ||
    run.id <= 0 ||
    !Number.isSafeInteger(run.run_attempt) ||
    run.run_attempt <= 0
  )
    throw new Error("A successful canonical preview run is required");
}
export function previewEvidence(run, checks) {
  validateRun(run);
  const matching = checks.find(
    (item) =>
      item.path === independent &&
      item.head_sha === run.head_sha &&
      item.status === "completed" &&
      item.conclusion === "success" &&
      ["push", "workflow_dispatch"].includes(item.event) &&
      item.repository?.full_name === repository &&
      item.head_repository?.full_name === repository &&
      Number.isSafeInteger(item.id) &&
      item.id > 0,
  );
  if (!matching)
    throw new Error("Independent distribution has not passed for this commit");
  return {
    repository,
    sourceCommit: run.head_sha,
    artifact: `flashboard-preview-${run.head_sha}-${run.run_attempt}`,
    previewRun: `https://github.com/${repository}/actions/runs/${run.id}`,
    independentRun: `https://github.com/${repository}/actions/runs/${matching.id}`,
  };
}

export async function fetchPreview(
  args,
  gh = (args) =>
    execFileSync("gh", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 8 * 1024 * 1024,
    }),
) {
  if (args.length !== 2 || !/^[1-9][0-9]*$/.test(args[0]))
    throw new Error(
      "Usage: node scripts/fetch-preview.mjs RUN_ID NEW_DIRECTORY",
    );
  const [runId, destination] = args;
  const run = JSON.parse(
    gh(["api", `repos/${repository}/actions/runs/${runId}`]),
  );
  // Validate provenance before constructing another API request from its SHA.
  validateRun(run);
  if (String(run.id) !== runId) throw new Error("Run identity mismatch");
  const checks = JSON.parse(
    gh([
      "api",
      "--paginate",
      "--slurp",
      `repos/${repository}/actions/workflows/verify.yml/runs?head_sha=${run.head_sha}&status=success&per_page=100`,
    ]),
  ).flatMap((page) => page.workflow_runs);
  const evidence = previewEvidence(run, checks);
  const target = resolve(destination);
  await mkdir(dirname(target), { recursive: true });
  // Reserve the destination exclusively. Never merge with an existing bundle.
  await mkdir(target);
  let staging;
  try {
    staging = await mkdtemp(join(dirname(target), ".flashboard-preview-"));
    gh([
      "run",
      "download",
      runId,
      "--repo",
      repository,
      "--name",
      evidence.artifact,
      "--dir",
      staging,
    ]);
    const manifest = await verifyRelease(staging);
    for (const filename of [
      "README.md",
      "verify-release.mjs",
      "release-manifest.mjs",
    ])
      await artifactInfo(staging, filename);
    if (manifest.sourceCommit !== evidence.sourceCommit)
      throw new Error("Artifact source commit does not match its run");
    await writeFile(
      join(staging, "SOURCE.json"),
      JSON.stringify(
        {
          ...evidence,
          version: manifest.version,
        },
        null,
        2,
      ) + "\n",
      { flag: "wx" },
    );
    await rename(staging, target);
    return { ...evidence, version: manifest.version, directory: target };
  } catch (error) {
    await rm(target, { recursive: true, force: true });
    throw error;
  } finally {
    if (staging) await rm(staging, { recursive: true, force: true });
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    console.log(JSON.stringify(await fetchPreview(process.argv.slice(2))));
  } catch {
    console.error(
      JSON.stringify({
        error: {
          code: "PREVIEW_FETCH_FAILED",
          message:
            "Preview retrieval failed. Use RUN_ID NEW_DIRECTORY, authenticate gh, and select a successful canonical run with unexpired artifacts and matching independent checks. Existing destinations are not overwritten.",
        },
      }),
    );
    process.exitCode = 1;
  }
}
