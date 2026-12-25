import type { BoundStatement } from "./sql-authoring.js";
import type { SqlDialect } from "./sql-dialect.js";

/** Resolve trusted generated parameter symbols only after SQL fragments have been composed. */
export function bindStatementSymbols(
  statement: BoundStatement,
  prefix: string,
  parameter: SqlDialect["parameter"],
): BoundStatement {
  const values: unknown[] = [];
  const numbered = parameter(1, "") !== parameter(2, "");
  const bindings = new Map<string, string>();
  const segments: string[] = [];
  const orderedValues: unknown[] = [];
  let end = 0;
  const text = statement.text.replace(
    new RegExp("\\b" + prefix + "(\\d+)\\b", "g"),
    (symbol: string, index: string, offset: number) => {
      const position = Number(index) - 1;
      if (
        !Number.isSafeInteger(position) ||
        position < 0 ||
        position >= statement.values.length
      )
        throw new Error("Compiled parameter is outside its binding table");
      const value = statement.values[position];
      segments.push(statement.text.slice(end, offset));
      orderedValues.push(value);
      end = offset + symbol.length;
      if (numbered && bindings.has(index)) return bindings.get(index)!;
      values.push(value);
      const placeholder = parameter(values.length, value);
      bindings.set(index, placeholder);
      return placeholder;
    },
  );
  segments.push(statement.text.slice(end));
  return {
    ...statement,
    text,
    values,
    bindings: { segments, values: orderedValues },
  };
}
