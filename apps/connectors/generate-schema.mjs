import { format } from "prettier";
import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { executeInput } from "./input.mjs";
const target = new URL("./execute.schema.json", import.meta.url);
const serialized = await format(
  JSON.stringify(z.toJSONSchema(executeInput, { reused: "ref" })),
  { parser: "json" },
);
if (process.argv.includes("--check")) {
  if ((await readFile(target, "utf8")) !== serialized)
    throw new Error(
      "Connector input schema is stale; rebuild schema package and regenerate",
    );
} else {
  await writeFile(target, serialized);
}
