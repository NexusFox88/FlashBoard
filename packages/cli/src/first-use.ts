import { createInterface } from "node:readline";
import { preference, suppression } from "./consent.js";
import { operations } from "./usage.js";

// This question must never consume piped input, MCP frames or JSON responses.
export async function firstUse(surface: "cli" | "sdk", operation: string) {
  if (!operations[surface].includes(operation) || suppression()) return false;
  try {
    const { choice, endpoint } = preference("status");
    if (choice !== "pending") return choice === "enabled";
    const { stdin, stdout, stderr } = process;
    if (
      !stdin.isTTY ||
      !stdout.isTTY ||
      !stderr.isTTY ||
      process.argv.includes("-") ||
      process.argv.includes("--json")
    )
      return false;
    const command = surface === "cli" ? "flashboard" : "flashboard-sdk";
    const rl = createInterface({ input: stdin, output: stderr });
    try {
      stderr.write(
        [
          "FlashBoard usage reporting · default Yes",
          "CLI, SDK installer and local MCP tools share one setting on this account.",
          "Sends a random installation ID, tool, operation, outcome, version, OS and architecture",
          "through " + endpoint + " to PostHog US.",
          "No arguments, paths, SQL, row data, prompts or credentials. No viewer tracking.",
          "Use " +
            command +
            " telemetry preview or " +
            command +
            " telemetry disable anytime.",
          "",
        ].join("\n"),
      );
      rl.once("SIGINT", () => {
        rl.close();
        process.exit(130);
      });
      const answer = await new Promise<string>((resolve) => {
        rl.once("close", () => resolve("s"));
        rl.question(
          "Share usage? [Y/n/s] Enter = yes, n = never, s = skip this time  ",
          resolve,
        );
      });
      const input = answer.trim().toLowerCase();
      if (input === "n" || input === "no") {
        preference("disable");
        return false;
      }
      if (answer !== "" && input !== "y" && input !== "yes") return false;
      return preference("enable", undefined, true).active;
    } finally {
      rl.close();
    }
  } catch {
    if (process.stderr.isTTY)
      process.stderr.write(
        "Reporting paused. Check the private telemetry preference.\n",
      );
    return false;
  }
}
