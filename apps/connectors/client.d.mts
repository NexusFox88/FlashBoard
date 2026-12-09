import type { Dataset, Filter, Query, QueryResult } from "@flashboard/schema";
export function executeConnector(
  python: string,
  credential: string,
  input: { query: Query; dataset: Dataset; authorizationFilters: Filter[] },
  options?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<QueryResult>;
