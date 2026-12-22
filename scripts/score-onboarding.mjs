import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const stages = ["demo", "source", "embed"];
const limits = [300, 900, 1800];
const id = (value) =>
  typeof value === "string" && /^[a-zA-Z0-9_-]{1,48}$/.test(value);
function requireField(condition, field) {
  if (!condition) throw new Error("Invalid U01 report at " + field);
}

// Evidence is reviewed separately. This function only checks cohort structure,
// release consistency, time limits, blockers and the end-to-end numerator.
export function scoreOnboarding(report) {
  const { release, attempts } = report;
  requireField(
    typeof release === "string" &&
      /^(0\.(?:[3-9]|[1-9]\d+)|[1-9]\d*\.\d+)\.\d+$/.test(release),
    "release",
  );
  requireField(Array.isArray(attempts) && attempts.length === 5, "attempts");
  for (const key of ["project", "participant", "evidence"])
    requireField(new Set(attempts.map((a) => a?.[key])).size === 5, key);
  const milestones = [0, 0, 0],
    blockers = new Map();
  let completed = 0,
    critical = 0;
  for (const [index, a] of attempts.entries()) {
    const check = (condition, key) =>
      requireField(condition, "attempts[" + index + "]." + key);
    for (const key of [
      "project",
      "participant",
      "database",
      "evidence",
      "agent",
    ])
      check(id(a?.[key]), key);
    check(
      typeof a.databaseVersion === "string" &&
        /^[a-z0-9._-]{1,48}$/i.test(a.databaseVersion),
      "databaseVersion",
    );
    check(a.release === release, "release");
    check(Number.isInteger(a.sequence) && a.sequence === index + 1, "sequence");
    for (const key of [
      "firstAttempt",
      "publicOnly",
      "unassisted",
      "unauthorized",
      "undetectedMismatch",
      "dataLoss",
    ])
      check(typeof a[key] === "boolean", key);
    const eligible = a.firstAttempt && a.publicOnly && a.unassisted;
    if (a.unauthorized || a.undetectedMismatch || a.dataLoss) critical++;
    let previous = 0,
      all = eligible;
    for (const [i, key] of stages.entries()) {
      const time = a[key];
      check(
        time === null ||
          (previous !== null && Number.isFinite(time) && time >= previous),
        key,
      );
      previous = time;
      if (eligible && time !== null && time <= limits[i]) milestones[i]++;
      else all = false;
    }
    if (all) completed++;
    check(a.blocker === null || id(a.blocker), "blocker");
    if (a.blocker) blockers.set(a.blocker, (blockers.get(a.blocker) ?? 0) + 1);
  }
  for (const agent of ["codex", "claude-code"])
    requireField(
      attempts.filter((a) => a.agent === agent).length >= 2,
      "agent mix",
    );
  requireField(
    new Set(attempts.map((a) => a.database.toLowerCase())).size >= 2,
    "database mix",
  );
  const fixFirst = [...blockers]
    .filter(([, n]) => n >= 2)
    .map(([key]) => key)
    .sort();
  return {
    release,
    milestones: Object.fromEntries(
      stages.map((key, i) => [key, milestones[i]]),
    ),
    completed,
    critical,
    fixFirst,
    passed: completed >= 4 && critical === 0 && fixFirst.length === 0,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const score = scoreOnboarding(
      JSON.parse(await readFile(process.argv[2], "utf8")),
    );
    console.log(JSON.stringify(score));
    if (!score.passed) process.exitCode = 1;
  } catch (error) {
    console.error(
      error.message?.startsWith("Invalid U01 report at ")
        ? error.message
        : "Missing or malformed U01 report",
    );
    process.exitCode = 2;
  }
}
