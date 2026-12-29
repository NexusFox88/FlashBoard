import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { files } from "./files.mjs";
const dir = resolve(process.argv[2]);
const cwd = mkdtempSync(resolve(tmpdir(), "relay-pack-"));
const version = JSON.parse(
  readFileSync("scripts/relay/package-template.json"),
).version;
const npm = (args) => execFileSync("npm", args, { cwd, stdio: "inherit" });
npm([
  "install",
  "--no-fund",
  "--no-audit",
  "--ignore-scripts",
  ...["usage", "create-relay"].map((name) =>
    resolve(dir, "flash_board-" + name + "-" + version + ".tgz"),
  ),
]);
const create = resolve(
  cwd,
  "node_modules/@flash_board/create-relay/create.mjs",
);
execFileSync(process.execPath, [create, "new app", "--no-start"], {
  cwd,
  stdio: "inherit",
});
assert.equal(
  spawnSync(process.execPath, [create, "new app", "--no-start"], { cwd })
    .status,
  1,
);
for (const file of files)
  assert.deepEqual(
    readFileSync(resolve(cwd, "new app", file)),
    readFileSync(resolve(dir, "app", file)),
    file,
  );
execFileSync(
  process.execPath,
  [
    "--input-type=module",
    "-e",
    `import {normalizeUsage} from '@flash_board/usage';if(normalizeUsage("openai",{input_tokens:8,output_tokens:3}).input!==8)throw Error("Bad token count")`,
  ],
  { cwd },
);
for (const script of ["test", "test:browser"])
  execFileSync("npm", ["run", script], {
    cwd: resolve(cwd, "new app"),
    stdio: "inherit",
  });
console.log(
  "Verified package exports, installer, conflicts and template parity.",
);
