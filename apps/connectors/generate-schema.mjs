import { format } from "prettier";
import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { executeInput, statementInput } from "./input.mjs";
for (const [filename, input] of [
  ["execute.schema.json", executeInput],
  ["statement.schema.json", statementInput],
]) {
  const target = new URL(filename, import.meta.url);
  const serialized = await format(
    JSON.stringify(z.toJSONSchema(input, { reused: "ref" })),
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
}
