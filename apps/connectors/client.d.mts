import type { Dataset, Filter, Query, QueryResult } from "@flash_board/schema";
export function executeConnector(
  python: string,
  credential: string,
  input: { query: Query; dataset: Dataset; authorizationFilters: Filter[] },
  options?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<QueryResult>;
