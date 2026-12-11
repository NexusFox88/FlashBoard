import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  sqlDefinitionSchema,
  sqlValuesSchema,
  type SqlDefinition,
  type SqlValues,
} from "@flash_board/schema";
import {
  requestConnector,
  ConnectorTransportError,
} from "../../../connectors/transport.mjs";
import { sqlDialects, type BuiltinSqlDialect } from "./dialects.js";
import { fail } from "../errors.js";

const compilerPath = fileURLToPath(
  new URL("../../../sql/compiler.py", import.meta.url),
);
const errorMessages: Record<string, string> = {
  SQL_OUTPUT_FIELDS: "SQL output aliases must be unique",
  SQL_INVALID:
    "SQL could not be parsed or represented in this connection's dialect",
  SQL_READ_ONLY_REQUIRED:
    "Use one read-only SELECT, optionally with CTEs or set operations; writes, locks and session changes are forbidden",
  SQL_TOO_COMPLEX:
    "SQL exceeds the syntax complexity limit; simplify the query",
  SQL_FUNCTION_UNSUPPORTED:
    "SQL uses a function outside the supported analytical function set",
  SQL_TYPE_UNSUPPORTED: "User-defined casts are not supported",
  SQL_RELATION_UNSUPPORTED:
    "SQL relations must be database tables, views, CTEs or subqueries, not external table functions",
  SQL_PARAMETER_MISMATCH:
    "Declare exactly the named parameters used in SQL; use :name instead of positional placeholders",
};
const templateSchema = z
  .object({
    segments: z.array(z.string().max(262144)).min(1).max(5001),
    parameters: z.array(z.string()).max(5000),
    references: z
      .array(
        z
          .object({
            catalog: z.string().nullable(),
            schema: z.string().nullable(),
            table: z.string(),
          })
          .strict(),
      )
      .max(5000),
  })
  .strict()
  .refine((v) => v.segments.length === v.parameters.length + 1);
export type SqlTemplate = z.infer<typeof templateSchema>;
/** Trusted internal statement, never accepted directly from HTTP. */
export interface BoundStatement {
  text: string;
  values: unknown[];
  limit: number;
}

export async function compileSqlDefinition(
  python: string | undefined,
  dialect: BuiltinSqlDialect,
  input: SqlDefinition,
  limit?: number,
): Promise<SqlTemplate> {
  if (!python)
    fail(
      503,
      "SQL_COMPILER_UNAVAILABLE",
      "Configure SQL_PYTHON with the pinned SQLGlot runtime to enable SQL authoring",
    );
  const definition = sqlDefinitionSchema.parse(input);
  try {
    return templateSchema.parse(
      await requestConnector(
        python!,
        {
          version: 1,
          dialect,
          text: definition.text,
          parameters: definition.parameters.map((p) => p.name),
          ...(limit === undefined ? {} : { limit }),
        },
        {
          timeoutMs: 5000,
          workerPath: compilerPath,
          errorCodes: Object.keys(errorMessages),
        },
      ),
    );
  } catch (error) {
    if (error instanceof ConnectorTransportError) {
      if (Object.hasOwn(errorMessages, error.code))
        fail(400, error.code, errorMessages[error.code]);
      if (error.code === "TIMEOUT")
        fail(
          422,
          "SQL_COMPILER_TIMEOUT",
          "SQL parsing exceeded its time budget; simplify the query",
        );
    }
    return fail(
      503,
      "SQL_COMPILER_UNAVAILABLE",
      "SQL compiler failed; verify the pinned SQLGlot runtime and SQL_PYTHON configuration",
    );
  }
}

/** Trusted identity and user values are disjoint. Missing/unknown/wrong-source values fail closed. */
export function bindSqlTemplate(
  template: SqlTemplate,
  definition: SqlDefinition,
  dialect: BuiltinSqlDialect,
  userValues: SqlValues,
  identityValues: SqlValues,
  limit: number,
): BoundStatement {
  const user = sqlValuesSchema.parse(userValues),
    identity = sqlValuesSchema.parse(identityValues);
  for (const [values, source] of [
    [user, "user"],
    [identity, "identity"],
  ] as const) {
    for (const name of Object.keys(values)) {
      if (
        !definition.parameters.some(
          (p) => p.name === name && p.source === source,
        )
      )
        fail(
          400,
          "SQL_PARAMETER_SOURCE",
          "Parameter is undeclared or supplied through the wrong source; identity parameters cannot be viewer values",
        );
    }
  }
  const resolved = new Map<string, string | number | boolean | null>();
  for (const parameter of definition.parameters) {
    const source = parameter.source === "identity" ? identity : user;
    if (!Object.hasOwn(source, parameter.name))
      fail(
        400,
        "SQL_PARAMETER_REQUIRED",
        "Supply every declared SQL parameter through its configured source",
      );
    const value = source[parameter.name];
    const valid =
      value === null
        ? parameter.nullable === true
        : parameter.type === "date"
          ? z.iso.date().safeParse(value).success
          : parameter.type === "timestamp"
            ? z.iso.datetime({ offset: true }).safeParse(value).success
            : typeof value === parameter.type;
    if (!valid)
      fail(
        400,
        "SQL_PARAMETER_TYPE",
        "SQL parameter does not match its declared type or nullability",
      );
    resolved.set(parameter.name, value);
  }
  const values: unknown[] = [];
  let text = template.segments[0];
  template.parameters.forEach((name, index) => {
    if (!resolved.has(name))
      fail(
        400,
        "SQL_PARAMETER_MISMATCH",
        "Compiled SQL parameter is undeclared",
      );
    const value = resolved.get(name);
    values.push(value);
    text +=
      sqlDialects[dialect].parameter(values.length, value) +
      template.segments[index + 1];
  });
  return { text, values, limit };
}
