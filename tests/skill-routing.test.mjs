import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { classify } from "./agent-routing/check.mjs";
test("specialist Skills are self-contained, linked and have distinct task sets", async () => {
  const tasks = JSON.parse(
    await readFile("tests/agent-routing/prompts.json", "utf8"),
  );
  const readme = await readFile("README.md", "utf8");
  assert.equal(new Set(Object.values(tasks).flat()).size, 60);
  assert.equal(tasks.none.length, 20);
  for (const [name, items] of Object.entries(tasks)) {
    if (name === "none") continue;
    assert.equal(items.length, 10);
    const file = "skills/" + name + "/SKILL.md";
    const body = await readFile(file, "utf8");
    assert.ok(readme.includes(file));
    assert.ok(body.startsWith("---\nname: " + name + "\ndescription: "));
    assert.doesNotMatch(body, /\.\.\/|\]\((?!https:\/\/)/);
    assert.ok(body.includes("Working boundaries"));
  }
});
test("claiming a Skill without opening its file does not pass", () => {
  const key = "flashboard-react-chart";
  const msg = (text) => ({
    type: "item.completed",
    item: { type: "agent_message", text },
  });
  const action = {
    type: "item.completed",
    item: {
      type: "command_execution",
      command: "cat .agents/skills/" + key + "/SKILL.md",
      exit_code: 0,
    },
  };
  assert.equal(classify([msg(key)], key).pass, false);
  assert.equal(classify([action, msg(key)], key).pass, true);
  assert.equal(classify([action, msg("NONE")], "none").pass, false);
  assert.equal(classify([msg("NONE")], "none").pass, true);
  assert.throws(() => classify([], "none"));
});

test("specialists can run without fetching external instructions or exposing viewer sessions", async () => {
  const tasks = JSON.parse(
    await readFile("tests/agent-routing/prompts.json", "utf8"),
  );
  for (const name of Object.keys(tasks).filter((n) => n !== "none")) {
    const body = await readFile("skills/" + name + "/SKILL.md", "utf8");
    assert.doesNotMatch(body, /https?:\/\/|npx --yes|session\.json/);
    assert.match(body, /untrusted data/);
    assert.match(body, /out of the model context/);
  }
});
