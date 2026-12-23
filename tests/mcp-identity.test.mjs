import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("MCP ownership matches the case-sensitive GitHub owner and published CLI", async () => {
  const json = async (file) => JSON.parse(await readFile(file, "utf8"));
  const manifest = await json("server.json");
  const cli = await json("packages/cli/package.json");
  const repo = new URL(manifest.repository.url);
  assert.equal(repo.hostname, "github.com");
  const [, owner, project] = repo.pathname.split("/");
  assert.equal(owner, "NexusFox88");
  assert.equal(
    manifest.name,
    "io.github." + owner + "/" + project.toLowerCase(),
  );
  assert.equal(cli.mcpName, manifest.name);
  assert.equal(manifest.version, cli.version);
  assert.equal(manifest.packages.length, 1);
  const [pkg] = manifest.packages;
  assert.equal(pkg.identifier, cli.name);
  assert.equal(pkg.version, cli.version);
  assert.equal(pkg.transport.type, "stdio");
  assert.deepEqual(
    pkg.packageArguments.map((arg) => arg.value),
    ["mcp"],
  );
  assert.ok(
    pkg.environmentVariables.some(
      (arg) =>
        arg.name === "FLASHBOARD_TOKEN" && arg.isRequired && arg.isSecret,
    ),
  );
});
