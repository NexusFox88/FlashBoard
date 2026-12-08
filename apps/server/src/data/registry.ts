import type { Dataset, Filter, Query } from "@flashboard/schema";
import type { DataExecutor } from "./executor.js";
import { PostgresExecutor } from "./postgres.js";
import { MySQLExecutor } from "./mysql.js";
import { DuckDBExecutor } from "./duckdb.js";
import { fail } from "../errors.js";

export interface DataAdapter {
  id: string;
  schemes: string[];
  executor: DataExecutor;
}

/** Server-owned adapters, never code supplied over HTTP by an agent. */
export class RoutingExecutor implements DataExecutor {
  private readonly routes = new Map<string, DataExecutor>();
  private readonly descriptions: { id: string; schemes: string[] }[] = [];
  constructor(
    private readonly credentialFor: (dataset: Dataset) => string,
    adapters: DataAdapter[] = [],
  ) {
    const ids = new Set<string>();
    for (const adapter of [
      {
        id: "postgres",
        schemes: ["postgres", "postgresql"],
        executor: new PostgresExecutor(),
      },
      { id: "duckdb", schemes: ["duckdb"], executor: new DuckDBExecutor() },
      { id: "mysql", schemes: ["mysql"], executor: new MySQLExecutor() },
      ...adapters,
    ]) {
      if (
        !/^[a-z][a-z0-9_-]*$/.test(adapter.id) ||
        ids.has(adapter.id) ||
        !adapter.schemes.length
      )
        throw new Error(
          "Connector IDs must be unique and each connector needs URI schemes",
        );
      ids.add(adapter.id);
      for (const scheme of adapter.schemes) {
        if (!/^[a-z][a-z0-9+.-]*$/.test(scheme) || this.routes.has(scheme))
          throw new Error(
            "Connector schemes must be valid, lowercase and unique",
          );
        this.routes.set(scheme, adapter.executor);
      }
      this.descriptions.push({ id: adapter.id, schemes: [...adapter.schemes] });
    }
  }
  list() {
    return this.descriptions.map((d) => ({ ...d, schemes: [...d.schemes] }));
  }
  private resolve(credential: string): DataExecutor {
    let scheme: string;
    try {
      scheme = new URL(credential).protocol.slice(0, -1).toLowerCase();
    } catch {
      return fail(
        400,
        "INVALID_CONNECTION",
        "Use a connector URI with a registered scheme",
      );
    }
    return (
      this.routes.get(scheme) ??
      fail(
        400,
        "UNSUPPORTED_CONNECTOR",
        "No connector is registered for this URI scheme; inspect /api/connectors",
      )
    );
  }
  validateConnection(credential: string) {
    this.resolve(credential).validateConnection(credential);
  }
  validateQuery(query: Query, dataset: Dataset, filters: Filter[] = []) {
    this.resolve(this.credentialFor(dataset)).validateQuery(
      query,
      dataset,
      filters,
    );
  }
  test(credential: string) {
    return this.resolve(credential).test(credential);
  }
  catalog(credential: string) {
    return this.resolve(credential).catalog(credential);
  }
  execute(
    credential: string,
    query: Query,
    dataset: Dataset,
    filters: Filter[],
  ) {
    return this.resolve(credential).execute(
      credential,
      query,
      dataset,
      filters,
    );
  }
}
