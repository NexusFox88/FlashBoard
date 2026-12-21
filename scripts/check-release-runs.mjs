const required = ["verify", "upstream", "onboarding", "docs"].map(
  (name) => ".github/workflows/" + name + ".yml",
);

export function verifyRuns({ gate, sha, ids }, runs) {
  const expected = new Set(required);
  const showcase = ".github/workflows/showcase.yml";
  if (runs.some((r) => r.path === showcase && r.head_sha === sha))
    expected.add(showcase);
  for (const id of ids) {
    const run = runs.find((r) => String(r.id) === id);
    if (
      !run ||
      run.head_sha !== sha ||
      run.status !== "completed" ||
      run.conclusion !== "success"
    )
      throw new Error(
        gate + " missing, mismatched or unsuccessful CI run " + id,
      );
    expected.delete(run.path);
  }
  if (expected.size)
    throw new Error(gate + " missing workflow " + [...expected].join(", "));
}
