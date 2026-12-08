import type {
  Catalog,
  Dataset,
  Filter,
  Query,
  QueryResult,
} from "@flashboard/schema";

/** Trusted server extension. No HTTP, embedding tokens, model SDK or metadata storage. */
export interface DataExecutor {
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
