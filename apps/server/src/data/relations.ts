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

export type DatasetRelations = Pick<
  RelationalDataset,
  "schema" | "table" | "columns" | "joins"
>;

/** A single physical dependency map shared by SQL compilation and catalog checks. */
export function resolveDatasetRelations(dataset: DatasetRelations) {
  const joins = joinsSchema.parse(
    dataset.joins === undefined ? [] : dataset.joins,
  );
  const allowed = new Set(dataset.columns);
  if (allowed.size !== dataset.columns.length)
    fail(400, "INVALID_DATASET", "Dataset fields must be unique");
  const fields = new Map<string, { relation: number; field: string }>();
  joins.forEach((join, index) => {
    for (const item of join.columns) {
      if (!allowed.has(item.as) || fields.has(item.as))
        fail(
          400,
          "INVALID_DATASET",
          "Joined fields must have unique registered aliases",
        );
      fields.set(item.as, { relation: index + 1, field: item.field });
    }
  });
  for (const field of dataset.columns)
    if (!fields.has(field)) fields.set(field, { relation: 0, field });
  const sources = [
    {
      schema: dataset.schema,
      table: dataset.table,
      requiredColumns: new Set<string>(),
    },
    ...joins.map((join) => ({
      schema: join.schema,
      table: join.table,
      requiredColumns: new Set<string>(),
    })),
  ];
  for (const field of fields.values())
    sources[field.relation].requiredColumns.add(field.field);
  joins.forEach((join, index) => {
    for (const key of join.on) {
      sources[0].requiredColumns.add(key.base);
      sources[index + 1].requiredColumns.add(key.joined);
    }
  });
  return { joins, fields, sources };
}

/** ON keys are physical names and never implicit query fields. */
export function compileRelations(
  dataset: RelationalDataset,
  syntax: SqlDialect,
) {
  const { joins, fields } = resolveDatasetRelations(dataset);
  const quote = syntax.quoteIdentifier;
  const root = joins.length ? "flashboard_source" : syntax.sourceAlias;
  const aliasFor = (index: number) =>
    index === 0 ? root : `flashboard_join_${index - 1}`;
  const qualified = (alias: string | undefined, field: string) =>
    alias ? `${quote(alias)}.${quote(field)}` : quote(field);
  let from = `${quote(dataset.schema)}.${quote(dataset.table)}${root ? " AS " + quote(root) : ""}`;
  joins.forEach((join, index) => {
    const alias = aliasFor(index + 1)!;
    const conditions = join.on.map(
      (key) => `${qualified(root, key.base)} = ${qualified(alias, key.joined)}`,
    );
    from += ` ${join.type === "left" ? "LEFT" : "INNER"} JOIN ${quote(join.schema)}.${quote(join.table)} AS ${quote(alias)} ON ${conditions.join(" AND ")}`;
  });
  const column = (name: string) => {
    const field = fields.get(name);
    if (!field)
      return fail(400, "INVALID_COLUMN", `Column is not registered: ${name}`);
    return qualified(aliasFor(field.relation), field.field);
  };
  return {
    from,
    column,
    select: (name: string) =>
      fields.get(name)?.relation
        ? `${column(name)} AS ${quote(name)}`
        : column(name),
    joined: joins.length > 0,
  };
}
