import type { BuiltinSqlDialect } from "./dialects.js";
import type { BoundStatement } from "./sql-authoring.js";
import type {
  Catalog,
  ConnectorDescriptor,
  Dataset,
  Filter,
  Query,
  QueryResult,
  SqlOutputField,
} from "@flash_board/schema";
/** Field metadata is requested only by trusted authoring paths, never viewer requests. */
export type StatementResult = QueryResult & { fields?: SqlOutputField[] };

/** Trusted server extension. No HTTP, embedding tokens, model SDK or metadata storage. */
export interface DataExecutor {
  readonly sqlDialect?: BuiltinSqlDialect;
  sqlDialectFor?(credential: string): BuiltinSqlDialect | undefined;
  /** Internal compiled statement only; retains the adapter read-only/time/result budgets. */
  executeStatement?(
    credential: string,
    statement: BoundStatement,
  ): Promise<StatementResult>;
  list?(): ConnectorDescriptor[];
  describe?(credential: string): ConnectorDescriptor;
  validateConnection(credential: string): void;
  validateQuery(
    query: Query,
    dataset: Dataset,
    authorizationFilters?: Filter[],
  ): void;
  test(credential: string): Promise<void>;
  catalog(credential: string): Promise<Catalog>;
  /** Implementations MUST AND authorizationFilters with query filters, bound results and use read-only execution. */
  execute(
    credential: string,
    query: Query,
    dataset: Dataset,
    authorizationFilters: Filter[],
  ): Promise<QueryResult>;
}
