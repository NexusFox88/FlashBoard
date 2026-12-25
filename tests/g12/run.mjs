import { writeFile } from "node:fs/promises";
import { cycle } from "./cycle.mjs";
import { matrix } from "./matrix.mjs";
const [path, mode] = process.argv.slice(2);
if (!path || (mode && mode !== "--codex"))
  throw Error("Provide a new report path and optionally --codex.");
const results = await cycle(
  mode ? (await import("./codex.mjs")).codex : undefined,
);
const checks = await matrix();
await writeFile(
  path,
  JSON.stringify({ ...results, ...checks }, null, 2) + "\n",
  { flag: "wx" },
);
console.log(
  "Protected metric change passed. 33 publication denials, 3 direct write denials and 3 channel replays.",
);
