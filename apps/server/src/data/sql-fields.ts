import {
  sqlOutputFieldSchema,
  expressionFilters,
  type SqlOutputField,
  type Query,
} from "@flash_board/schema";
import type { StatementResult } from "./executor.js";
import { fail } from "../errors.js";

/** Never infer a type or nullability from sample values, including empty results. */
export function sqlResultFields(result: StatementResult): SqlOutputField[] {
  if (!result.fields)
    return result.columns.map((name) => ({
      name,
      databaseType: null,
      nullable: null,
    }));
  const fields = sqlOutputFieldSchema.array().max(200).safeParse(result.fields);
  if (
    !fields.success ||
    fields.data.length !== result.columns.length ||
    fields.data.some((field, i) => field.name !== result.columns[i])
  )
    return fail(
      422,
      "SQL_OUTPUT_FIELDS",
      "The connector returned inconsistent SQL field metadata",
    );
  return fields.data;
}

/** Exact native types: no implicit widening/coercion promises across engines. */
export function changedSqlFields(
  before: SqlOutputField[],
  after: SqlOutputField[],
) {
  return before.flatMap((field) => {
    const next = after.find((f) => f.name === field.name);
    if (!next) return []; // Missing fields have their own diagnostic.
    const changed =
      (field.databaseType !== null &&
        field.databaseType !== next.databaseType) ||
      (field.nullable === false && next.nullable !== false);
    return changed ? [{ name: field.name, before: field, after: next }] : [];
  });
}

export function queryUsesSqlFields(
  query: Query,
  changed: Set<string>,
): boolean {
  const fields = [
    ...(query.dimensions ?? []),
    ...(query.timeDimensions ?? []).map((t) => t.field),
    ...(query.timeRange ? [query.timeRange.field] : []),
    ...(query.timeRanges ?? []).map((t) => t.field),
    ...(query.comparison ? [query.comparison.range.field] : []),
    ...(query.filters ?? []).map((f) => f.field),
    ...expressionFilters(query.where).map((f) => f.field),
    ...(query.metrics ?? []).flatMap((m) => [
      m.field,
      ...(m.filters ?? []).map((f) => f.field),
      ...expressionFilters(m.where).map((f) => f.field),
    ]),
  ];
  const implicitAll =
    !query.dimensions?.length &&
    !query.timeDimensions?.length &&
    !query.metrics?.length;
  return (
    implicitAll ||
    fields.some((field) => field !== undefined && changed.has(field))
  );
}
