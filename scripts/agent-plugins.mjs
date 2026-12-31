// Bundle only the portable skill files. Marketplace installs copy this folder.
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { format } from "prettier";
import assert from "node:assert/strict";
const check = process.argv.includes("--check");
const root = "plugins/flashboard";
const target = new Set();
function emit(file, body) {
  target.add(file);
  if (check)
    assert.deepEqual(
      readFileSync(file),
      Buffer.from(body),
      "Run node scripts/agent-plugins.mjs to refresh " + file,
    );
  else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body);
  }
}
async function json(file, obj) {
  emit(file, await format(JSON.stringify(obj), { parser: "json" }));
}
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    assert(
      entry.isFile() && /\.(md|mjs)$/.test(path) && !entry.name.startsWith("."),
      path,
    );
    return [path];
  });
}
const cursorLogo = "assets/logo.svg";
assert(readFileSync(join(root, cursorLogo)).length > 0);
const portable = files("skills");
assert.equal(portable.filter((x) => x.endsWith("/SKILL.md")).length, 5);
for (const path of portable) emit(join(root, path), readFileSync(path));
for (const file of files(join(root, "skills")))
  assert(target.has(file), "Remove stale skill " + relative(root, file));
const version = JSON.parse(
  readFileSync("packages/cli/package.json"),
).registryVersion;
const description =
  "Build embedded dashboards, review shared metrics and check tenant isolation with FlashBoard.";
const name = "flashboard",
  owner = { name: "NexusFox88" };
const manifest = {
  name,
  version,
  description,
  author: owner,
  homepage: "https://nexusfox88.github.io/FlashBoard/embedded-analytics-mcp/",
  repository: "https://github.com/NexusFox88/FlashBoard",
  license: "MIT",
  keywords: ["analytics", "dashboard", "react", "multi-tenant", "mcp"],
};
for (const client of ["claude", "cursor"]) {
  const dir = "." + client + "-plugin";
  const cursor = client === "cursor";
  await json(dir + "/marketplace.json", {
    name: "flashboard-tools",
    metadata: { description },
    owner,
    plugins: [{ name, source: "./" + root, description }],
  });
  await json(root + "/" + dir + "/plugin.json", {
    ...manifest,
    ...(cursor
      ? {
          displayName: "FlashBoard",
          logo: cursorLogo,
          mcpServers: "./.mcp.json",
        }
      : {}),
  });
}
await json(root + "/.mcp.json", {
  mcpServers: {
    flashboard: { command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/start.mjs"] },
  },
});
