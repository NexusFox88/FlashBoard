// Observer-side only. No participant installs this tool or sends telemetry.
import { execFileSync } from "node:child_process";
import {
  appendFile,
  lstat,
  readdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { scoreOnboarding, validateRoster } from "./score-onboarding.mjs";

class Invalid extends Error {}
function check(ok, message) {
  if (!ok) throw new Invalid("U01 " + message);
}
const keys = (o, fields) =>
  isDeepStrictEqual(Object.keys(o).sort(), fields.split(" ").sort());
const stamp = (s) => typeof s === "string" && Number.isFinite(Date.parse(s));

export function publication(release, tag, receipt) {
  const { sourceCommit, publicRegistries: registry, verifiedAt } = receipt;
  check(
    tag.isDraft === false &&
      tag.tagName === "v" + release &&
      stamp(tag.publishedAt) &&
      receipt.version === release &&
      stamp(verifiedAt) &&
      /^[a-f0-9]{40}$/.test(sourceCommit) &&
      receipt.publication?.headSha === sourceCommit &&
      receipt.publication?.conclusion === "success" &&
      registry?.sourceCommit === sourceCommit &&
      registry.version === release &&
      registry.anonymousRegistryChecks === true,
    "requires a published release with matching registry evidence.",
  );
  for (const name of ["schema", "client", "react", "cli"])
    check(
      registry.packages.some(
        (p) => p.name === "@flash_board/" + name && p.version === release,
      ),
      "missing npm package.",
    );
  for (const [profile, source] of [
    ["base", "postgres"],
    ["native", "postgres"],
    ["native", "tutorial-sqlite"],
  ]) {
    const run = receipt.publicAcceptance.find(
      (r) => r.profile === profile && r.source === source,
    );
    const digest = registry.images.find(
      (i) => i.tag === release + (profile === "base" ? "" : "-" + profile),
    )?.digest;
    check(
      run?.workflow?.conclusion === "success" &&
        run.workflow.headSha === sourceCommit &&
        /^sha256:[a-f0-9]{64}$/.test(digest) &&
        ["ubuntu-24.04", "ubuntu-24.04-arm"].every((runner) =>
          run.receipts.some(
            (r) =>
              r.runner === runner &&
              r.passed === true &&
              r.version === release &&
              r.profile === profile &&
              r.source ===
                (source === "postgres" ? "postgresql-fixture" : source) &&
              r.packageSource === "npm" &&
              r.sourceBuildPerformed === false &&
              r.publishedImage?.sourceCommit === sourceCommit &&
              Array.isArray(r.publishedImage.digests) &&
              r.publishedImage.digests.includes(r.image) &&
              r.image === "ghcr.io/nexusfox88/flashboard@" + digest,
          ),
        ),
      "missing public installation evidence for " +
        profile +
        "/" +
        source +
        ".",
    );
  }
  return { sourceCommit, verifiedAt, publishedAt: tag.publishedAt };
}

export function publicRelease(release) {
  check(/^\d+\.\d+\.\d+$/.test(release), "invalid release.");
  const gh = (args) =>
    JSON.parse(
      execFileSync(
        "gh",
        ["release", ...args, "--repo", "NexusFox88/FlashBoard"],
        {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 30000,
        },
      ),
    );
  try {
    const tag = gh([
      "view",
      "v" + release,
      "--json",
      "tagName,publishedAt,isDraft",
    ]);
    return publication(
      release,
      tag,
      gh([
        "download",
        "v" + release,
        "--pattern",
        "release-evidence.json",
        "--output",
        "-",
      ]),
    );
  } catch (e) {
    if (e instanceof Invalid) throw e;
    throw new Invalid(
      "U01 could not verify the public GitHub release and its release-evidence.json. Check the tag and gh access.",
    );
  }
}

const checkpoints = {
  readme: "Opened the README for the first time",
  "demo-filter": "Verified a changed value after filtering the public demo",
  "metric-match": "Matched a filtered metric to the project's sealed reference",
  "host-filter": "Verified the real iframe and host filter after signing in",
  "switch-denied":
    "Switched accounts and verified denial of the previous scope",
  "logout-denied": "Signed out and verified the old session was refused",
  finish: "Closed the observation",
};
const steps = Object.keys(checkpoints);
const stoppedAt = {
  "demo-filter": "demo",
  "metric-match": "reconcile",
  "host-filter": "iframe",
  "switch-denied": "switch",
  "logout-denied": "logout",
};
const flags = {
  assisted: ["unassisted", false],
  "local-build": ["publicOnly", false],
  repeat: ["firstAttempt", false],
  missing: ["missingEvidence", true],
  unauthorized: ["unauthorized", true],
  mismatch: ["undetectedMismatch", true],
  loss: ["dataLoss", true],
};
const issue =
  /^block:(install|image|demo|credentials|connector|model|reconcile|login|iframe|filter|switch|logout|other)$/;

// Replay the original timestamps. No stopwatch restart or hand-entered durations.
export function replay([registration, ...events]) {
  const { release, people, registeredAt, publication: pub } = registration;
  validateRoster(release, people);
  check(
    keys(registration, "release people registeredAt publication") &&
      people.every((p) =>
        keys(p, "participant project evidence agent database databaseVersion"),
      ) &&
      stamp(registeredAt),
    "use only the anonymous roster fields.",
  );
  if (pub !== null)
    check(
      keys(pub, "sourceCommit verifiedAt publishedAt") &&
        /^[a-f0-9]{40}$/.test(pub.sourceCommit) &&
        [pub.verifiedAt, pub.publishedAt].every(
          (d) => stamp(d) && Date.parse(d) <= Date.parse(registeredAt),
        ),
      "registration must follow public acceptance.",
    );
  const attempts = people.map((p, i) => ({
    ...p,
    release,
    sequence: i + 1,
    demo: null,
    source: null,
    embed: null,
    firstAttempt: true,
    publicOnly: true,
    unassisted: true,
    missingEvidence: false,
    unauthorized: false,
    undetectedMismatch: false,
    dataLoss: false,
    blocker: null,
    blockers: [],
  }));
  const positions = people.map(() => 0);
  const start = [];
  let last = Date.parse(registeredAt);
  for (const row of events) {
    const { project, action, at } = row;
    const i = people.findIndex((p) => p.project === project);
    const a = attempts[i];
    check(
      keys(row, "project action at") &&
        a &&
        typeof action === "string" &&
        stamp(at) &&
        Date.parse(at) >= last,
      "unknown project, unexpected field or non-monotonic time.",
    );
    last = Date.parse(at);
    const next = steps[positions[i]];
    // Discovery of an incident after the timer stops must still block sign-off.
    check(next || Object.hasOwn(flags, action), "attempt already closed.");
    if (next === "readme") {
      check(
        action === next && start.length === i,
        "start from README in registered order.",
      );
      start.push(last);
    }
    if (action === "stop") {
      check(next !== "finish", "record finish after the logout check.");
      if (!a.blockers.length) a.blockers.push(stoppedAt[next]);
      positions[i] = steps.length;
    } else if (issue.test(action)) {
      const step = action.slice(6);
      if (!a.blockers.includes(step)) a.blockers.push(step);
    } else if (Object.hasOwn(flags, action)) {
      const [field, value] = flags[action];
      a[field] = value;
    } else {
      check(
        action === next,
        "expected " + next + " or a defined blocker/incident.",
      );
      positions[i]++;
      const seconds = (last - start[i]) / 1000;
      if (action === "demo-filter") a.demo = seconds;
      if (action === "metric-match") a.source = seconds;
      if (action === "logout-denied") a.embed = seconds;
    }
    a.blocker = a.blockers[0] ?? null;
  }
  const pending = attempts.flatMap((a, i) =>
    positions[i] < steps.length
      ? [
          {
            project: a.project,
            next: steps[positions[i]],
            ...(start[i] === undefined
              ? {}
              : { startedAt: new Date(start[i]).toISOString() }),
          },
        ]
      : [],
  );
  return { release, attempts, pending, journal: [registration, ...events] };
}

function materialize(journal) {
  const { release, attempts, pending } = replay(journal);
  check(
    !pending.length,
    "finish or explicitly stop all five attempts before exporting.",
  );
  const report = { release, attempts, journal };
  const timelines = attempts.map((a) => {
    const records = journal.slice(1).filter((e) => e.project === a.project);
    const lines = records.map(({ at, action }) =>
      [
        (Date.parse(at) - Date.parse(records[0].at)) / 1000,
        checkpoints[action] ?? action,
      ].join(" s | "),
    );
    return [
      a.evidence + ".md",
      [
        "# " + a.project + " · " + release,
        "",
        journal[0].publication
          ? "External observation · " + a.evidence
          : "Practice only",
        "",
        a.participant +
          " · " +
          a.agent +
          " · " +
          a.database +
          " " +
          a.databaseVersion,
        "",
        "| Elapsed | Observation |",
        "| ---: | --- |",
        ...lines.map((line) => "| " + line + " |"),
        "",
      ].join("\n"),
    ];
  });
  return { report, timelines, score: scoreOnboarding(report) };
}

async function loadCohort(file) {
  const saved = JSON.parse(await readFile(file, "utf8"));
  const { report, timelines, score } = materialize(saved.journal);
  const pub = report.journal[0].publication;
  check(pub !== null, "practice records cannot be signed off.");
  check(
    isDeepStrictEqual(saved, report),
    "report disagrees with the observed events.",
  );
  for (const [name, content] of timelines)
    check(
      (await readFile(join(dirname(file), name), "utf8")) === content,
      "timeline differs from the recorded events.",
    );
  return { report, score };
}

export async function reviewCohort(file, remote = false) {
  const dir = dirname(file);
  const { report, score } = await loadCohort(file);
  const history = [report];
  for (const name of await readdir(dir)) {
    if (name !== basename(file) && /^u01-[a-z0-9-]+[.]json$/.test(name))
      history.push((await loadCohort(join(dir, name))).report);
  }
  const all = history.flatMap((r) => r.attempts);
  for (const key of ["participant", "project", "evidence"])
    check(
      new Set(all.map((a) => a[key].toLowerCase())).size === all.length,
      "reused " + key + " across cohorts.",
    );
  const start = (r) => Date.parse(r.journal[0].registeredAt);
  history.sort((a, b) => start(a) - start(b));
  for (const [i, previous] of history.slice(0, -1).entries())
    check(
      Date.parse(previous.journal.at(-1).at) <= start(history[i + 1]),
      "cohort registrations overlap.",
    );
  check(history.at(-1) === report, "link the latest completed cohort.");
  if (remote)
    check(
      isDeepStrictEqual(
        report.journal[0].publication,
        publicRelease(report.release),
      ),
      "release records changed.",
    );
  return score;
}

async function main([command, file, arg, action, ...extra]) {
  check(
    !extra.length,
    "unexpected arguments. Do not include any credentials or notes.",
  );
  const options = { mode: 0o600, flag: "wx" };
  const time = () => new Date().toISOString();
  if (command === "init" || command === "practice") {
    const { release, people } = JSON.parse(await readFile(arg, "utf8"));
    validateRoster(release, people);
    const pub = command === "practice" ? null : publicRelease(release);
    const registration = {
      release,
      people,
      publication: pub,
      registeredAt: time(),
    };
    const state = replay([registration]);
    await writeFile(file, JSON.stringify(registration) + "\n", options);
    return { practice: !pub, pending: state.pending };
  }
  const journal = (await readFile(file, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const practice = journal[0].publication === null;
  if (command === "mark" || command === "status") {
    const entry = { project: arg, action, at: time() };
    if (command === "mark") journal.push(entry);
    const { pending, attempts } = replay(journal);
    if (command === "mark")
      await appendFile(file, JSON.stringify(entry) + "\n");
    return {
      practice,
      pending: pending.map((p) =>
        p.startedAt
          ? {
              ...p,
              elapsedSeconds: (Date.now() - Date.parse(p.startedAt)) / 1000,
            }
          : p,
      ),
      critical: attempts.filter(
        (a) => a.unauthorized || a.undetectedMismatch || a.dataLoss,
      ).length,
    };
  }
  check(command === "export", "use init, practice, mark, status or export.");
  const { report, timelines, score } = materialize(journal);
  check(arg?.endsWith(".json"), "supply a new .json report path.");
  const files = [
    ...timelines.map(([name, data]) => [join(dirname(arg), name), data]),
    [arg, JSON.stringify(report, null, 2) + "\n"],
  ];
  for (const [path] of files) {
    try {
      await lstat(path);
    } catch (e) {
      if (e.code === "ENOENT") continue;
      throw e;
    }
    throw new Invalid(
      "U01 an evidence file already exists. Use a new directory.",
    );
  }
  for (const [path, data] of files) await writeFile(path, data, options);
  if (!score.passed && !score.wouldPass) process.exitCode = 1;
  return score;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2))
    .then((data) => console.log(JSON.stringify(data)))
    .catch((e) => {
      console.error(
        e instanceof Invalid || e.message?.startsWith("Invalid U01 report at ")
          ? e.message
          : "U01 could not read inputs or create new output files. Check paths, format and existing records.",
      );
      process.exitCode = 2;
    });
}
