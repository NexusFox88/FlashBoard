// Generate a project entry for Cursor Agent clients that read mcp.json directly.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const entry = {
  mcpServers: {
    flashboard: {
      command: process.execPath,
      args: [fileURLToPath(new URL("./start.mjs", import.meta.url))],
    },
  },
};
const json = JSON.stringify(entry, null, 2) + "\n";
if (args.length === 0) {
  process.stdout.write(json);
} else if (args.length === 1 && args[0] === "--install") {
  mkdirSync(".cursor", { recursive: true, mode: 0o700 });
  try {
    writeFileSync(".cursor/mcp.json", json, { flag: "wx", mode: 0o600 });
    console.log("Created .cursor/mcp.json. Check with cursor-agent mcp list.");
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    console.error(
      "Existing .cursor/mcp.json unchanged. Review and merge only the flashboard entry.",
    );
    process.stdout.write(json);
    process.exitCode = 1;
  }
} else {
  console.error("Usage: node cursor.mjs [--install]");
  process.exitCode = 2;
}
