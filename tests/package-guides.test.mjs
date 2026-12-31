import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

test("npm guides use the published package contract and runnable examples", async (t) => {
  await mkdir(".test-runtime", { recursive: true });
  const dir = await mkdtemp(".test-runtime/package-guides-");
  t.after(() => rm(dir, { recursive: true, force: true }));
  const sources = [];
  for (const name of ["react", "client", "schema", "cli"]) {
    const root = join("packages", name);
    const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    const readme = await readFile(join(root, "README.md"), "utf8");
    assert.ok(
      readme.includes(pkg.name + "@" + (pkg.registryVersion ?? pkg.version)),
      name,
    );
    assert.doesNotMatch(readme, /\]\(\.\.?\//);
    const blocks = [...readme.matchAll(/^```(tsx?|js)\n([\s\S]*?)^```/gm)];
    if (name === "cli") continue;
    assert.ok(blocks.length, name);
    for (const [index, [, lang, code]] of blocks.entries()) {
      const file = join(
        dir,
        name + index + "." + (lang === "js" ? "mjs" : lang),
      );
      await writeFile(file, code);
      if (name === "schema") {
        const valid = spawnSync(process.execPath, [file], { encoding: "utf8" });
        assert.equal(valid.status, 0, valid.stderr);
        assert.match(valid.stdout, /Valid dashboard/);
        const bad = join(dir, "invalid.json");
        await writeFile(bad, JSON.stringify({ title: "Orders", charts: [] }));
        const invalid = spawnSync(process.execPath, [file, bad], {
          encoding: "utf8",
        });
        assert.equal(invalid.status, 1);
        assert.match(invalid.stderr, /charts/);
      } else sources.push(file);
    }
  }
  const build = spawnSync(
    process.execPath,
    [
      "node_modules/typescript/bin/tsc",
      "--strict",
      "--noEmit",
      "--skipLibCheck",
      "--target",
      "es2022",
      "--module",
      "nodenext",
      "--jsx",
      "react-jsx",
      ...sources,
    ],
    { encoding: "utf8" },
  );
  assert.equal(build.status, 0, build.stdout + build.stderr);
});
