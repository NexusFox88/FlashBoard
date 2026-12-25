import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtemp,
  readFile,
  rm,
  writeFile,
  symlink,
  mkdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

const pin = JSON.parse(
  await readFile(new URL("./embed-baseline.json", import.meta.url)),
);
if (!process.env.TEST_DATABASE_URL)
  throw new Error("G00 requires a dedicated read-only PostgreSQL fixture");
if (process.env.TEST_LOCAL_SERVICE || process.env.TEST_REGISTRY_TARBALLS)
  throw new Error("G00 cannot use a local service or local packages");
const dir = await mkdtemp(join(tmpdir(), "flashboard-g00-"));
const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
try {
  await db.connect();
  await db.query("BEGIN READ ONLY");
  await db.query("SET LOCAL TIME ZONE 'UTC'");
  const result = await db.query(
    await readFile("docs/acceptance/embedded-baseline.sql", "utf8"),
  );
  const samples = result.rows.map(({ tenant, segment, ...values }) => [
    tenant,
    segment,
    ...Object.values(values).map((v) => (v === null ? null : Number(v))),
  ]);
  assert.deepEqual(
    samples,
    [
      ["alpha", "EU", 175, 50, 100, 50, 100, 5400, 3000, 2400],
      ["alpha", "US", 350, 120, 100, 200, 100, 5400, 3000, 2400],
      ["beta", "US", 199998, 99999, 99999, 99999, 99999, 99700, 99000, null],
    ],
    "G00.1 reference fixture mismatch",
  );
  await db.query("COMMIT");
  const [, , all, current, previous, , , total, us] = samples[1];
  const dockerConfig = join(dir, "docker");
  await mkdir(dockerConfig);
  const host =
    process.env.DOCKER_HOST ||
    execFileSync(
      "docker",
      ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
      { encoding: "utf8" },
    ).trim();
  if (process.platform === "darwin") {
    const plugins = join(dockerConfig, "cli-plugins");
    await mkdir(plugins);
    await symlink(
      "/Applications/Docker.app/Contents/Resources/cli-plugins/docker-compose",
      join(plugins, "docker-compose"),
    );
  }
  let first;
  for (const n of [1, 2]) {
    const receipt = join(dir, "run-" + n + ".json");
    execFileSync(process.execPath, ["scripts/verify-registry.mjs"], {
      stdio: ["ignore", "ignore", "inherit"],
      env: {
        ...process.env,
        DOCKER_CONFIG: dockerConfig,
        DOCKER_HOST: host,
        TEST_TUTORIAL_SOURCE: "",
        TEST_REGISTRY_PROFILE: "native",
        TEST_SQL_MODEL: "1",
        TEST_EMBED_BASELINE: "1",
        TEST_REQUIRE_PUBLIC: "1",
        TEST_REGISTRY_IMAGE: pin.image,
        EXPECTED_RELEASE_COMMIT: pin.sourceCommit,
        TEST_REGISTRY_RECEIPT: receipt,
      },
    });
    const run = JSON.parse(await readFile(receipt));
    assert.equal(run.packageSource, "npm");
    assert.equal(run.sourceBuildPerformed, false);
    assert.equal(run.publishedImage.sourceCommit, pin.sourceCommit);
    assert.equal(run.image, pin.image);
    assert.equal(run.scopedTotal, total);
    assert.deepEqual(run.renewals, [us, us]);
    const review = run.embeddedRelease;
    assert.equal(review.restoredTotal, all);
    assert.equal(review.previous, previous);
    for (const key of [
      "draftPreview",
      "previousCsv",
      "published",
      "stalePreviewRejected",
      "rollback",
    ])
      assert.equal(review[key], true, key);
    const check = (expected) =>
      execFileSync(
        process.execPath,
        [
          "scripts/check-embed-amount.mjs",
          String(expected),
          String(review.current),
        ],
        { stdio: "pipe" },
      );
    assert.throws(
      () => check(121),
      (error) =>
        error.status === 1 &&
        error.stderr.toString().trim() ===
          "G00.2 current expected=121 actual=120",
    );
    check(current);
    const normalized = {
      ...run,
      publishedImage: {
        id: run.publishedImage.id,
        sourceCommit: run.publishedImage.sourceCommit,
      },
    };
    if (first)
      assert.deepEqual(
        normalized,
        first,
        "G00.1 repeated installation differs",
      );
    else first = normalized;
    console.log("G00 run " + n + " passed, including the 121 negative control");
  }
  const report =
    JSON.stringify(
      {
        runs: 2,
        pin,
        samples,
        negativeControl: {
          expected: 121,
          actual: first.embeddedRelease.current,
          exit: 1,
        },
        receipt: first,
      },
      null,
      2,
    ) + "\n";
  if (process.env.G00_RECEIPT) await writeFile(process.env.G00_RECEIPT, report);
  console.log(report);
} finally {
  await db.end();
  await rm(dir, { recursive: true, force: true });
}
