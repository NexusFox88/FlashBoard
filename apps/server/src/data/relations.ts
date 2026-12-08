import { z } from "zod";
import type { Dataset } from "@flashboard/schema";
import type { SqlDialect } from "./sql-dialect.js";
import { fail } from "../errors.js";

const identifier = z
  .string()
  .min(1)
  .max(128)
  .refine((v) => !v.includes("\0"));
/** Internal groundwork. Public dataset schemas do not yet accept joins. */
const joinsSchema = z
  .array(
    z
      .object({
        type: z.enum(["left", "inner"]),
        schema: identifier,
        table: identifier,
        on: z
          .array(z.object({ base: identifier, joined: identifier }).strict())
          .min(1)
          .max(5),
        columns: z
          .array(z.object({ field: identifier, as: identifier }).strict())
          .min(1)
          .max(200),
      })
      .strict(),
  )
  .max(3);
export type RelationalDataset = Dataset & {
  joins?: z.infer<typeof joinsSchema>;
};

/** Resolve exposed names once; ON keys are physical names and never implicit query fields. */
export function compileRelations(
  dataset: RelationalDataset,
  syntax: SqlDialect,
) {
  const joins = joinsSchema.parse(
    dataset.joins === undefined ? [] : dataset.joins,
  );
  const quote = syntax.quoteIdentifier;
  const allowed = new Set(dataset.columns);
  const mapped = new Map<string, string>();
  if (allowed.size !== dataset.columns.length)
    fail(400, "INVALID_DATASET", "Dataset fields must be unique");
  const root = joins.length ? "flashboard_source" : syntax.sourceAlias;
  const qualified = (alias: string | undefined, field: string) =>
    alias ? `${quote(alias)}.${quote(field)}` : quote(field);
  let from = `${quote(dataset.schema)}.${quote(dataset.table)}${root ? " AS " + quote(root) : ""}`;
  joins.forEach((join, index) => {
    const alias = `flashboard_join_${index}`;
    for (const item of join.columns) {
      if (!allowed.has(item.as) || mapped.has(item.as))
        fail(
          400,
          "INVALID_DATASET",
          "Joined fields must have unique registered aliases",
        );
      mapped.set(item.as, qualified(alias, item.field));
    }
    const conditions = join.on.map(
      (key) => `${qualified(root, key.base)} = ${qualified(alias, key.joined)}`,
    );
    from += ` ${join.type === "left" ? "LEFT" : "INNER"} JOIN ${quote(join.schema)}.${quote(join.table)} AS ${quote(alias)} ON ${conditions.join(" AND ")}`;
  });
  const column = (name: string) => {
    if (!allowed.has(name))
      fail(400, "INVALID_COLUMN", `Column is not registered: ${name}`);
    return mapped.get(name) ?? qualified(root, name);
  };
  return {
    from,
    column,
    select: (name: string) =>
      mapped.has(name) ? `${column(name)} AS ${quote(name)}` : column(name),
    // Keep output fields in one relation scope (including SQL Server FOR JSON AUTO).
    joined: joins.length > 0,
  };
}
