import { authorTrace } from "./author-diagnostics.js";
import {
  databaseFailureSchema,
  type DatabaseFailure,
} from "@flash_board/schema";

/** A safe, closed vocabulary. Never retain driver errors as message, details or cause. */
export class DataSourceFailure extends Error {
  constructor(public readonly reason: DatabaseFailure["reason"]) {
    super("Database operation failed");
  }
}
const rules: Record<
  string,
  Partial<Record<string, DatabaseFailure["reason"]>>
> = {
  mssql: {
    ELOGIN: "authentication",
    ETIMEOUT: "timeout",
    ECANCEL: "cancelled",
    ESOCKET: "unavailable",
    "208": "source_changed",
    "207": "source_changed",
    "229": "permission",
    "230": "permission",
    "102": "invalid_query",
    "245": "invalid_query",
    "8114": "invalid_query",
    "8115": "invalid_query",
    "8134": "invalid_query",
  },
  clickhouse: {
    "516": "authentication",
    "192": "authentication",
    "193": "authentication",
    "194": "authentication",
    "497": "permission",
    "291": "permission",
    "164": "permission",
    "60": "source_changed",
    "81": "source_changed",
    "47": "source_changed",
    "16": "source_changed",
    "43": "invalid_query",
    "53": "invalid_query",
    "62": "invalid_query",
    "70": "invalid_query",
    "159": "timeout",
    "241": "resource_limit",
    "158": "resource_limit",
    "202": "unavailable",
    "210": "unavailable",
  },
  postgres: {
    "28P01": "authentication",
    "28000": "authentication",
    "42501": "permission",
    "42P01": "source_changed",
    "42703": "source_changed",
    "3D000": "source_changed",
    "3F000": "source_changed",
    "42804": "invalid_query",
    "42883": "invalid_query",
    "42601": "invalid_query",
    "22P02": "invalid_query",
    "22003": "invalid_query",
    "22012": "invalid_query",
    "22007": "invalid_query",
    "57014": "cancelled",
    "53300": "unavailable",
    "57P01": "unavailable",
    "57P02": "unavailable",
    "57P03": "unavailable",
    "08001": "unavailable",
    "08006": "unavailable",
    "53200": "resource_limit",
  },
  mysql: {
    ER_ACCESS_DENIED_ERROR: "authentication",
    ER_DBACCESS_DENIED_ERROR: "permission",
    ER_TABLEACCESS_DENIED_ERROR: "permission",
    ER_COLUMNACCESS_DENIED_ERROR: "permission",
    ER_SPECIFIC_ACCESS_DENIED_ERROR: "permission",
    ER_BAD_DB_ERROR: "source_changed",
    ER_NO_SUCH_TABLE: "source_changed",
    ER_BAD_FIELD_ERROR: "source_changed",
    ER_PARSE_ERROR: "invalid_query",
    ER_WRONG_FIELD_WITH_GROUP: "invalid_query",
    ER_WRONG_TYPE_FOR_VAR: "invalid_query",
    ER_TRUNCATED_WRONG_VALUE: "invalid_query",
    ER_QUERY_TIMEOUT: "timeout",
    ER_QUERY_INTERRUPTED: "cancelled",
    ER_CON_COUNT_ERROR: "unavailable",
    ER_SERVER_SHUTDOWN: "unavailable",
  },
  trino: {
    PERMISSION_DENIED: "permission",
    CATALOG_NOT_FOUND: "source_changed",
    SCHEMA_NOT_FOUND: "source_changed",
    TABLE_NOT_FOUND: "source_changed",
    COLUMN_NOT_FOUND: "source_changed",
    SYNTAX_ERROR: "invalid_query",
    TYPE_MISMATCH: "invalid_query",
    INVALID_CAST_ARGUMENT: "invalid_query",
    INVALID_FUNCTION_ARGUMENT: "invalid_query",
    FUNCTION_NOT_FOUND: "invalid_query",
    NUMERIC_VALUE_OUT_OF_RANGE: "invalid_query",
    DIVISION_BY_ZERO: "invalid_query",
    USER_CANCELED: "cancelled",
    ADMINISTRATIVELY_KILLED: "cancelled",
    EXCEEDED_TIME_LIMIT: "timeout",
    EXCEEDED_GLOBAL_MEMORY_LIMIT: "resource_limit",
    EXCEEDED_LOCAL_MEMORY_LIMIT: "resource_limit",
    TOO_MANY_REQUESTS_FAILED: "unavailable",
    SERVER_STARTING_UP: "unavailable",
  },
};
const transport: Partial<Record<string, DatabaseFailure["reason"]>> = {
  ECONNREFUSED: "unavailable",
  ECONNRESET: "unavailable",
  EPIPE: "unavailable",
  EAI_AGAIN: "unavailable",
  ETIMEDOUT: "unavailable",
  UND_ERR_CONNECT_TIMEOUT: "unavailable",
  UND_ERR_SOCKET: "unavailable",
  ENOTFOUND: "connection",
  ENOENT: "connection",
  EACCES: "permission",
  CERT_HAS_EXPIRED: "tls",
  DEPTH_ZERO_SELF_SIGNED_CERT: "tls",
  SELF_SIGNED_CERT_IN_CHAIN: "tls",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "tls",
  ERR_TLS_CERT_ALTNAME_INVALID: "tls",
};
function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}
export function classifyFailure(
  engine: string,
  error: unknown,
): DataSourceFailure {
  if (error instanceof DataSourceFailure) return error;
  if (!error || typeof error !== "object")
    return new DataSourceFailure("unknown");
  const fields = error as {
    code?: unknown;
    errno?: unknown;
    number?: unknown;
    cause?: unknown;
  };
  const trace = authorTrace.getStore();
  const diagnosticCode =
    typeof fields.code === "string"
      ? fields.code
      : String(fields.number ?? fields.errno ?? "");
  if (
    trace &&
    (Object.values(rules).some((r) => Object.hasOwn(r, diagnosticCode)) ||
      Object.hasOwn(transport, diagnosticCode))
  ) {
    const position = Number((error as { position?: unknown }).position);
    trace.driver = {
      engine,
      code: diagnosticCode,
      ...(Number.isSafeInteger(position) && position > 0 && position <= 262144
        ? { position }
        : {}),
    };
  }
  // StarRocks 3.5 has native authorization/timeout codes beyond MySQL constants.
  if (engine === "starrocks") {
    if (fields.errno === 5203 || fields.errno === 5204)
      return new DataSourceFailure("permission");
    if (fields.errno === 5205) return new DataSourceFailure("tls");
    if (fields.errno === 5024) return new DataSourceFailure("timeout");
    if (fields.errno === 5501 || fields.errno === 5502 || fields.errno === 5509)
      return new DataSourceFailure("source_changed");
  }
  if (engine === "doris") {
    if (fields.errno === 5024) return new DataSourceFailure("timeout");
    if (fields.errno === 1051 || fields.errno === 1109)
      return new DataSourceFailure("source_changed");
  }
  // mysql2 names codes using MySQL constants; MariaDB-specific numbers may be unnamed.
  if (engine === "mariadb" && fields.errno === 1969)
    return new DataSourceFailure("timeout");
  if (
    engine === "mssql" &&
    typeof fields.number === "number" &&
    own(rules.mssql, String(fields.number))
  )
    return new DataSourceFailure(own(rules.mssql, String(fields.number))!);
  const code = typeof fields.code === "string" ? fields.code : "";
  const reason =
    own(
      own(
        rules,
        engine === "mariadb" ||
          engine === "tidb" ||
          engine === "starrocks" ||
          engine === "doris"
          ? "mysql"
          : engine,
      ) ?? {},
      code,
    ) ?? own(transport, code);
  if (reason) return new DataSourceFailure(reason);
  // Node fetch wraps transport errors. Inspect only one cause and exact codes.
  const cause = fields.cause;
  if (
    cause &&
    typeof cause === "object" &&
    "code" in cause &&
    typeof cause.code === "string" &&
    own(transport, cause.code)
  )
    return new DataSourceFailure(own(transport, cause.code)!);
  return new DataSourceFailure("unknown");
}
export function failureDetails(error: unknown): DatabaseFailure {
  const reason = classifyFailure("", error).reason;
  const result = databaseFailureSchema.safeParse({
    reason,
    retryable: reason === "unavailable",
  });
  return result.success ? result.data : { reason: "unknown", retryable: false };
}
