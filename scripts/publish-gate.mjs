import { execFileSync } from "node:child_process";
import { appendFile } from "node:fs/promises";
import { releaseVersion } from "./release-manifest.mjs";
const sha = process.env.RELEASE_COMMIT;
if (!/^[a-f0-9]{40}$/.test(sha ?? ""))
  throw new Error("A full source commit is required");
const head = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
if (head !== sha || process.env.GITHUB_REPOSITORY !== "NexusFox88/FlashBoard")
  throw new Error("Unexpected publication source");
for (const workflow of [
  "verify.yml",
  "upstream.yml",
  "onboarding.yml",
  "docs.yml",
]) {
  const response = JSON.parse(
    execFileSync(
      "gh",
      [
        "api",
        `repos/NexusFox88/FlashBoard/actions/workflows/${workflow}/runs?head_sha=${sha}&status=success&per_page=100`,
      ],
      { encoding: "utf8" },
    ),
  );
  if (
    !response.workflow_runs.some(
      (run) =>
        run.head_sha === sha &&
        run.status === "completed" &&
        run.conclusion === "success" &&
        ["push", "workflow_dispatch"].includes(run.event) &&
        run.head_repository?.full_name === "NexusFox88/FlashBoard",
    )
  )
    throw new Error(`Missing successful ${workflow} for this source`);
}
const version = await releaseVersion(process.cwd());
if (process.env.GITHUB_OUTPUT)
  await appendFile(process.env.GITHUB_OUTPUT, `version=${version}\n`);
console.log(JSON.stringify({ sourceCommit: sha, version, verified: true }));
