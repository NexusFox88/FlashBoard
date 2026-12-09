import { z } from "zod";
import {
  querySchema,
  datasetInputSchema,
  filterSchema,
  expressionFilters,
  queryOutputFields,
  type Query,
  type Dataset,
  type Filter,
  type Catalog,
} from "@flashboard/schema";
import { executeConnector } from "../../../connectors/client.mjs";
import { requestConnector } from "../../../connectors/transport.mjs";
import type { DataExecutor } from "./executor.js";
import { resolveDatasetRelations } from "./relations.js";
import { fail } from "../errors.js";

const catalogSchema = z.object({
  tables: z.array(
    z.object({
      schema: z.string(),
      name: z.string(),
      columns: z.array(z.object({ name: z.string(), type: z.string() })),
    }),
  ),
});

/** Opt-in trusted executor backed by unchanged upstream BI connector code. */
export class UpstreamExecutor implements DataExecutor {
  private readonly schemas: (string | null)[];
  constructor(
    private readonly python: string,
    schemas: (string | null)[] = [null],
    private readonly timeoutMs = 30000,
  ) {
    if (
      !python ||
      !Number.isInteger(timeoutMs) ||
      timeoutMs < 1 ||
      timeoutMs > 120000
    )
      throw new Error("Invalid upstream runtime configuration");
    this.schemas = z
      .array(z.string().max(512).nullable())
      .min(1)
      .max(100)
      .parse(schemas);
  }
  async ready() {
    try {
      const result = await requestConnector(
        this.python,
        { version: 1, operation: "inventory" },
        { timeoutMs: this.timeoutMs },
      );
      const inventory = z
        .object({
          connectors: z.array(
            z.object({
              engine: z.string(),
              drivers: z.array(z.string()),
              upstreamClass: z.string(),
            }),
          ),
        })
        .parse(result);
      if (!inventory.connectors.some((item) => item.drivers.length))
        throw new Error();
    } catch {
      throw new Error(
        "Upstream connector runtime could not start; verify the isolated Python environment and locked dependencies",
      );
    }
  }
  validateConnection(credential: string) {
    if (
      !credential ||
      credential.length > 8192 ||
      credential.includes("\0") ||
      !/^[a-z][a-z0-9+.-]*:\/\//i.test(credential)
    )
      fail(400, "INVALID_CONNECTION", "Use a SQLAlchemy connection URI");
  }
  validateQuery(
    query: Query,
    dataset: Dataset,
    authorizationFilters: Filter[] = [],
  ) {
    query = querySchema.parse(query);
    const { id, ...definition } = dataset;
    datasetInputSchema.parse(definition);
    if (id !== query.datasetId)
      fail(400, "INVALID_QUERY", "Dataset does not match query");
    const fields = resolveDatasetRelations(dataset).fields;
    const check = (name: string) => {
      if (!fields.has(name))
        fail(400, "INVALID_COLUMN", "Query references an unregistered field");
    };
    const filters = [
      ...(query.filters ?? []),
      ...expressionFilters(query.where),
      ...authorizationFilters.map((item) => filterSchema.parse(item)),
    ];
    for (const metric of query.metrics ?? []) {
      if (metric.field) check(metric.field);
      filters.push(
        ...(metric.filters ?? []),
        ...expressionFilters(metric.where),
      );
    }
    for (const dimension of query.dimensions ?? []) check(dimension);
    for (const dimension of query.timeDimensions ?? []) check(dimension.field);
    for (const item of filters) check(item.field);
    const allFilters = [
      ...filters,
      ...(query.aggregateFilters ?? []),
      ...expressionFilters(query.aggregateWhere),
    ];
    if (allFilters.some((item) => item.op === "contains"))
      fail(
        400,
        "UNSUPPORTED_QUERY",
        "Upstream literal text search is not yet verified",
      );
    if (
      allFilters.some(
        (item) => item.value === null && !["eq", "neq"].includes(item.op),
      )
    )
      fail(400, "INVALID_FILTER", "Null comparisons require eq or neq");
    const outputs = queryOutputFields(query, dataset.columns);
    if (new Set(outputs).size !== outputs.length)
      fail(400, "INVALID_QUERY", "Output fields must be unique");
    for (const order of query.orderBy ?? [])
      if (!outputs.includes(order.field))
        fail(400, "INVALID_COLUMN", "Sort field must be an output field");
  }
  async test(credential: string) {
    this.validateConnection(credential);
    await requestConnector(
      this.python,
      { version: 1, operation: "test", credential },
      { timeoutMs: this.timeoutMs },
    );
  }
  async catalog(credential: string): Promise<Catalog> {
    this.validateConnection(credential);
    return catalogSchema.parse(
      await requestConnector(
        this.python,
        { version: 1, operation: "catalog", credential, schemas: this.schemas },
        { timeoutMs: this.timeoutMs },
      ),
    );
  }
  async execute(
    credential: string,
    query: Query,
    dataset: Dataset,
    authorizationFilters: Filter[],
  ) {
    this.validateConnection(credential);
    this.validateQuery(query, dataset, authorizationFilters);
    return executeConnector(
      this.python,
      credential,
      { query, dataset, authorizationFilters },
      { timeoutMs: this.timeoutMs },
    );
  }
}
