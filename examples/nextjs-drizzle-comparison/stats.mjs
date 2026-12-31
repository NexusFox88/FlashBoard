import fs from "node:fs";
import assert from "node:assert/strict";
const result = JSON.parse(fs.readFileSync("proof.json"));
assert.equal(result.ok, true);
for (const big of [false, true])
  for (const filtered of [false, true])
    for (const engine of ["flashboard", "cube"]) {
      const a = result.latency.filter(
        (i) =>
          !!i.big === big && i.filtered === filtered && i.engine === engine,
      );
      const t = a.map((i) => i.ms).sort((a, b) => a - b);
      assert.equal(t.length, big ? 32 : 20);
      console.log({
        engine,
        big,
        filtered,
        n: t.length,
        median: (t[t.length / 2] + t[t.length / 2 - 1]) / 2,
        p95: t[Math.ceil(0.95 * t.length) - 1],
        reportStatements: [...new Set(a.map((i) => i.reports))],
      });
    }
