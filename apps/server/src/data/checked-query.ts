import { randomUUID } from "node:crypto";
import { queryOutputFields } from "@flash_board/schema";
import type {
  Dataset,
  Filter,
  Query,
  QueryResult,
  SemanticView,
  SqlValues,
} from "@flash_board/schema";
import { compileQuery } from "./structured-query.js";
import {
  compileSqlDatasetQuery,
  compileSqlDefinition,
  type BoundStatement,
} from "./sql-authoring.js";
import { sqlDialects, type BuiltinSqlDialect } from "./dialects.js";
import { bindStatementSymbols } from "./statement-bindings.js";
import { grainCheckQueries, checkedCount } from "./semantic-grain.js";
import { fail } from "../errors.js";

/** Only engines with actual statement-level grain/guard integration evidence. */
export function supportsCheckedQuery(
  dialect: BuiltinSqlDialect | undefined,
): boolean {
  return (
    dialect !== undefined && ["postgres", "duckdb", "sqlite"].includes(dialect)
  );
}
type Context = {
  python?: string;
  dialect: BuiltinSqlDialect;
  dataset: Dataset;
  view: SemanticView;
  parameters?: SqlValues;
  identity?: SqlValues;
  authorizationFilters?: Filter[];
};

/** Compose using existing compilers; no parsing or renumbering of authored SQL placeholders. */
async function compiler(context: Context, query?: Query) {
  const { dialect, dataset, view } = context;
  if (!supportsCheckedQuery(dialect))
    fail(
      400,
      "SEMANTIC_GUARD_UNSUPPORTED",
      "This dialect has not enabled single-statement grain checks",
    );
  if (view.datasetId !== dataset.id)
    fail(
      400,
      "SEMANTIC_SOURCE_MISMATCH",
      "Grain and query must reference the same dataset",
    );
  let prefix = "fb_check_" + randomUUID().replaceAll("-", "") + "_";
  const authored = JSON.stringify([context, query]);
  while (authored.includes(prefix))
    prefix = "fb_check_" + randomUUID().replaceAll("-", "") + "_";
  const used = new Set([
    ...dataset.columns,
    ...(query ? queryOutputFields(query, dataset.columns) : []),
    ...(query?.metrics ?? []).map((m) => m.as),
    ...(query?.ratios ?? []).map((m) => m.as),
    ...(query?.calculations ?? []).map((m) => m.as),
    ...(query?.timeDimensions ?? []).map((m) => m.as),
    ...(query?.windowMetrics ?? []).map((m) => m.as),
  ]);
  const alias = (stem: string) => {
    let name = stem;
    while (used.has(name)) name += "_";
    used.add(name);
    return name;
  };
  const syntax = sqlDialects[dialect],
    quote = syntax.quoteIdentifier;
  const values: unknown[] = [];
  // Parse a saved SQL source once per request, then bind each fragment's values.
  // This is an immutable syntax template, never a cached authorization/result.
  const template = dataset.sql
    ? await compileSqlDefinition(context.python, dialect, dataset.sql)
    : undefined;
  const emit = async (input: Query) => {
    const offset = values.length;
    const parameter = (index: number) => prefix + (offset + index);
    const statement = dataset.sql
      ? await compileSqlDatasetQuery(
          context.python,
          dialect,
          input,
          dataset,
          context.authorizationFilters ?? [],
          context.identity ?? {},
          parameter,
          template,
        )
      : compileQuery(input, dataset, context.authorizationFilters ?? [], {
          ...syntax,
          parameter,
        });
    values.push(...statement.values);
    return statement;
  };
  const checks = grainCheckQueries(
    view,
    dataset.columns,
    dataset.sql ? (context.parameters ?? {}) : undefined,
  );
  const summary = await emit(checks.summary),
    duplicates = await emit(checks.duplicates);
  const duplicate = checks.duplicateField;
  const check = `SELECT s.*, CASE WHEN EXISTS (${duplicates.text}) THEN 1 ELSE 0 END AS ${quote(duplicate)} FROM (${summary.text}) AS s`;
  const finish = (text: string, limit: number) =>
    bindStatementSymbols({ text, values, limit }, prefix, syntax.parameter);
  return { emit, finish, check, checks, duplicate, alias, quote, syntax };
}

/** One source statement returns all grain observations, including an empty source. */
export async function compileGrainStatement(context: Context) {
  const c = await compiler(context);
  return {
    statement: c.finish(c.check, 1),
    rows: c.checks.rows,
    nulls: c.checks.nulls,
    duplicate: c.duplicate,
  };
}

/** Internal foundation for relationship execution: check and result are one database statement. */
export async function compileGrainGuardedQuery(context: Context, query: Query) {
  if (query.datasetId !== context.dataset.id)
    fail(
      400,
      "SEMANTIC_SOURCE_MISMATCH",
      "Guard and query must reference the same dataset",
    );
  const c = await compiler({ ...context, parameters: query.parameters }, query);
  const result = await c.emit(query);
  const violation = c.alias("flashboard_guard_violation"),
    present = c.alias("flashboard_guard_present");
  const q = c.quote;
  const guard = `SELECT CASE WHEN ${q(c.checks.nulls)}>0 OR ${q(c.duplicate)}>0 THEN 1 ELSE 0 END AS ${q(violation)} FROM (${c.check}) AS checks`;
  // Start with the guard row so a failed check cannot disappear behind an empty
  // result, aggregate filter, offset or inner-join miss. Keep the truncation probe.
  const text =
    `SELECT results.*, guard.${q(violation)} FROM (${guard}) AS guard LEFT JOIN (SELECT actual.*, 1 AS ${q(present)} FROM (${result.text}) AS actual) AS results ON 1=1` +
    (query.orderBy?.length
      ? " ORDER BY " +
        query.orderBy
          .map((o) =>
            c.syntax.order(`results.${q(o.field)}`, o.direction, o.nulls),
          )
          .join(", ")
      : "");
  return { statement: c.finish(text, result.limit), violation, present };
}

export function checkedGrainDuplicate(
  result: QueryResult,
  field: string,
): boolean {
  const value = checkedCount(result, field);
  if (value !== "0" && value !== "1")
    fail(
      502,
      "INVALID_QUERY_RESULT",
      "The connector returned an invalid grain check flag",
    );
  return value === "1";
}

/** Guard columns and the empty-result sentinel never reach application results. */
export function unwrapGuardedResult(
  result: QueryResult,
  guard: { violation: string; present: string },
): QueryResult {
  if (
    !result.rows.length ||
    !result.columns.includes(guard.violation) ||
    !result.columns.includes(guard.present)
  )
    fail(502, "INVALID_QUERY_RESULT", "The connector omitted the query guard");
  const rows: QueryResult["rows"] = [];
  for (const row of result.rows) {
    const violation = row[guard.violation];
    if (![0, 1, "0", "1"].includes(violation as number | string))
      fail(
        502,
        "INVALID_QUERY_RESULT",
        "The connector returned an invalid query guard",
      );
    if (violation === 1 || violation === "1")
      fail(
        422,
        "SEMANTIC_GRAIN_VIOLATION",
        "The declared grain contains duplicate or NULL keys in the authorized source; repair the model or source before querying",
      );
    if (row[guard.present] === null) {
      if (result.rows.length !== 1 || result.truncated)
        fail(
          502,
          "INVALID_QUERY_RESULT",
          "The connector returned an invalid empty-result marker",
        );
      continue;
    }
    if (row[guard.present] !== 1 && row[guard.present] !== "1")
      fail(
        502,
        "INVALID_QUERY_RESULT",
        "The connector returned an invalid result marker",
      );
    const output = { ...row };
    delete output[guard.violation];
    delete output[guard.present];
    rows.push(output);
  }
  return {
    ...result,
    columns: result.columns.filter(
      (name) => name !== guard.violation && name !== guard.present,
    ),
    rows,
    rowCount: rows.length,
  };
}
