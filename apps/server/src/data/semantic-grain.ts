import {
  querySchema,
  type SemanticView,
  type SqlValues,
  type FilterExpression,
  type QueryResult,
} from "@flash_board/schema";
import { fail } from "../errors.js";

/** Reuse the ordinary, bounded aggregate compiler and authorized execution path. */
export function grainCheckQueries(
  view: SemanticView,
  columns: string[],
  parameters?: SqlValues,
) {
  const used = new Set(columns);
  const alias = (stem: string) => {
    let name = stem;
    for (let i = 0; used.has(name); i++) name = `${stem}_${i}`;
    used.add(name);
    return name;
  };
  const rows = alias("flashboard_grain_rows"),
    nulls = alias("flashboard_grain_nulls");
  const leaves: FilterExpression[] = view.grain.keys.map((field) => ({
    field,
    op: "eq",
    value: null,
  }));
  const parts: FilterExpression[] = [];
  for (let i = 0; i < leaves.length; i += 10)
    parts.push({ any: leaves.slice(i, i + 10) });
  const nullPredicate: FilterExpression =
    parts.length === 1 ? parts[0] : { any: parts };
  const base = {
    datasetId: view.datasetId,
    ...(view.where ? { where: view.where } : {}),
    ...(parameters === undefined ? {} : { parameters }),
    limit: 1,
  };
  return {
    rows,
    nulls,
    duplicateField: alias("flashboard_grain_duplicate"),
    summary: querySchema.parse({
      ...base,
      metrics: [
        { op: "count", as: rows },
        { op: "count", as: nulls, where: nullPredicate },
      ],
    }),
    duplicates: querySchema.parse({
      ...base,
      dimensions: view.grain.keys,
      metrics: [{ op: "count", as: rows }],
      aggregateFilters: [{ field: rows, op: "gt", value: 1 }],
    }),
  };
}

export function checkedCount(result: QueryResult, field: string): string {
  if (result.rows.length !== 1 || result.truncated)
    fail(
      422,
      "SEMANTIC_CHECK_RESULT",
      "The connector did not return a complete grain summary",
    );
  const value = result.rows[0][field];
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
    return String(value);
  if (typeof value === "string" && /^\d{1,80}$/.test(value))
    return BigInt(value).toString();
  return fail(
    422,
    "SEMANTIC_CHECK_RESULT",
    "The connector did not return an exact nonnegative count",
  );
}
