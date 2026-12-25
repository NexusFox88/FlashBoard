import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join, resolve } from "node:path";
import { save } from "../../examples/metric-review/fixture.mjs";

export async function interfaces(f, user = f.publisher) {
  const env = {
    PATH: process.env.PATH,
    FLASHBOARD_URL: f.baseUrl,
    FLASHBOARD_TOKEN: user.token,
  };
  const bin = resolve("packages/cli/dist/index.js");
  const peer = new Client({ name: "release-test", version: "1.0.0" });
  await peer.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [bin, "mcp"],
      cwd: f.dir,
      env,
      stderr: "pipe",
    }),
  );
  async function call(channel, { id, version }, rollback = false) {
    const input = { expectedVersion: version },
      kind = rollback ? "releases" : "drafts",
      action = rollback ? "rollback" : "publish";
    if (channel === "api")
      return rollback
        ? user.api.rollbackRelease(id, input)
        : user.api.publishDraft(id, input);
    if (channel === "cli") {
      await save(join(f.dir, "options.json"), input);
      try {
        const { stdout } = await promisify(execFile)(
          process.execPath,
          [bin, kind, action, id, "options.json"],
          { cwd: f.dir, env },
        );
        return JSON.parse(stdout);
      } catch (e) {
        if (e.code !== 1) throw e;
        throw JSON.parse(e.stderr).error;
      }
    }
    if (channel !== "mcp") throw Error("Invalid channel");
    const result = await peer.callTool({
      name: rollback
        ? "flashboard_release_rollback"
        : "flashboard_draft_publish",
      arguments: { id, input },
    });
    if (result.isError) throw result.structuredContent.error;
    return result.structuredContent.result;
  }
  return { call, close: () => peer.close() };
}
