import { databaseSignal } from "./execution-context.js";
import { z } from "zod";
import {
  querySchema,
  resolveTimeRange,
  resolveQueryComparison,
  resolveComparisonSeries,
  resolveQuerySeries,
  datasetInputSchema,
  filterSchema,
  expressionFilters,
  queryOutputFields,
  sqlOutputFieldSchema,
  type Query,
  type Dataset,
  type Filter,
  type Catalog,
  type ConnectorDescriptor,
} from "@flash_board/schema";
import { executeConnector } from "../../../connectors/client.mjs";
import {
  requestConnector,
  ConnectorTransportError,
} from "../../../connectors/transport.mjs";
import type { DataExecutor } from "./executor.js";
import { resolveDatasetRelations } from "./relations.js";
import { fail } from "../errors.js";
import { DataSourceFailure } from "./failure.js";
import type { BoundStatement } from "./sql-authoring.js";
import type { BuiltinSqlDialect } from "./dialects.js";
import { recordStatement } from "./author-diagnostics.js";

const statementDialects: Record<string, BuiltinSqlDialect> = {
  postgresql: "postgres",
  "postgresql+psycopg2": "postgres",
  sqlite: "sqlite",
  "sqlite+pysqlite": "sqlite",
  duckdb: "duckdb",
};
const statementErrors = {
  STATEMENT_SOURCE_CHANGED: "source_changed",
  STATEMENT_PERMISSION: "permission",
  STATEMENT_INVALID_QUERY: "invalid_query",
} as const;

async function connectorOperation<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof ConnectorTransportError) {
      if (Object.hasOwn(statementErrors, error.code))
        throw new DataSourceFailure(
          statementErrors[error.code as keyof typeof statementErrors],
        );
      if (error.code === "TIMEOUT") throw new DataSourceFailure("timeout");
      if (error.code === "UNSUPPORTED_QUERY")
        fail(
          400,
          "UNSUPPORTED_QUERY",
          "The selected connector does not implement this query capability",
        );
      if (error.code === "CANCELLED") throw new DataSourceFailure("cancelled");
      if (error.code === "RESULT_TOO_LARGE")
        throw new DataSourceFailure("resource_limit");
      if (error.code === "CONNECTOR_NOT_FOUND")
        fail(
          400,
          "CONNECTOR_NOT_FOUND",
          "No local connector implementation matches this backend. Inspect the connectors command before choosing a connection scheme.",
        );
      if (error.code === "DRIVER_UNAVAILABLE")
        fail(
          400,
          "DRIVER_UNAVAILABLE",
          "The requested database driver is unavailable. Install its compatible dependency profile in the connector Python environment and restart the service.",
        );
    }
    throw error;
  }
}

const catalogSchema = z.object({
  tables: z.array(
    z.object({
      schema: z.string(),
      name: z.string(),
      columns: z.array(z.object({ name: z.string(), type: z.string() })),
    }),
  ),
});
const statementResultSchema = z.object({
  columns: z.array(z.string()).max(1000),
  rows: z.array(z.record(z.string(), z.unknown())).max(1000),
  rowCount: z.number().int().min(0).max(1000),
  truncated: z.boolean(),
  fields: z.array(sqlOutputFieldSchema).optional(),
});

/** Opt-in trusted executor backed by locally extracted connector code. */
export class UpstreamExecutor implements DataExecutor {
  private descriptions: ConnectorDescriptor[] = [];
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
        { timeoutMs: this.timeoutMs, signal: databaseSignal() },
      );
      const inventory = z
        .object({
          connectors: z.array(
            z.object({
              engine: z.string(),
              drivers: z.array(z.string()),
              schemes: z.array(z.string()),
              routes: z.array(
                z.object({ scheme: z.string(), driver: z.string() }),
              ),
              extractionGaps: z.array(z.string()),
              upstreamClass: z.string(),
            }),
          ),
        })
        .parse(result);
      const grouped = new Map<string, ConnectorDescriptor>();
      for (const item of inventory.connectors) {
        let descriptor = grouped.get(item.engine);
        if (!descriptor) {
          descriptor = {
            id: "upstream-" + item.engine,
            schemes: [],
            capabilities: null,
            upstream: {
              engine: item.engine,
              drivers: [],
              implementations: [],
              verification: "not-certified",
              extractionGaps: [],
              routes: [],
            },
          };
          grouped.set(item.engine, descriptor);
        }
        descriptor.schemes = [
          ...new Set([...descriptor.schemes, ...item.schemes]),
        ].sort();
        descriptor.upstream!.routes!.push(
          ...item.routes.map((route) => ({
            ...route,
            implementation: item.upstreamClass,
            extractionGaps: [...item.extractionGaps],
          })),
        );
        descriptor.upstream!.routes!.sort((a, b) =>
          a.scheme.localeCompare(b.scheme),
        );
        descriptor.upstream!.drivers = [
          ...new Set([...descriptor.upstream!.drivers, ...item.drivers]),
        ].sort();
        descriptor.upstream!.extractionGaps = [
          ...new Set([
            ...(descriptor.upstream!.extractionGaps ?? []),
            ...item.extractionGaps.map(
              (hook) => item.upstreamClass + ":" + hook,
            ),
          ]),
        ].sort();
        descriptor.upstream!.implementations = [
          ...new Set([
            ...descriptor.upstream!.implementations,
            item.upstreamClass,
          ]),
        ].sort();
      }
      this.descriptions = [...grouped.values()].sort((a, b) =>
        a.id.localeCompare(b.id),
      );
      for (const descriptor of this.descriptions) {
        const dialect = statementDialects[descriptor.schemes[0]];
        if (
          dialect &&
          descriptor.schemes.every(
            (scheme) => statementDialects[scheme] === dialect,
          )
        )
          descriptor.sql = { dialect, preview: true };
      }
      if (!inventory.connectors.some((item) => item.drivers.length))
        throw new Error();
    } catch {
      throw new Error(
        "Upstream connector runtime could not start; verify the isolated Python environment and locked dependencies",
      );
    }
  }
  list(): ConnectorDescriptor[] {
    return structuredClone(this.descriptions);
  }
  describe(credential: string): ConnectorDescriptor {
    this.validateConnection(credential);
    const scheme = credential.slice(0, credential.indexOf(":"));
    const descriptor = structuredClone(
      this.descriptions.find((item) => item.schemes.includes(scheme)) ?? {
        id: "upstream-unavailable",
        schemes: [],
        capabilities: null,
      },
    );
    const dialect = this.sqlDialectFor(credential);
    if (dialect) descriptor.sql = { dialect, preview: true };
    return descriptor;
  }
  sqlDialectFor(credential: string): BuiltinSqlDialect | undefined {
    this.validateConnection(credential);
    const scheme = credential.slice(0, credential.indexOf(":"));
    return this.descriptions.some((item) => item.schemes.includes(scheme)) &&
      Object.hasOwn(statementDialects, scheme)
      ? statementDialects[scheme]
      : undefined;
  }
  async executeStatement(credential: string, statement: BoundStatement) {
    if (!this.sqlDialectFor(credential))
      fail(
        400,
        "SQL_UNSUPPORTED",
        "This connector does not support SQL datasets",
      );
    // Never reconstruct bindings by scanning SQL: literals can contain placeholders.
    if (!statement.bindings)
      throw new Error("Compiled binding boundaries required");
    recordStatement(statement);
    const result = await connectorOperation(() =>
      requestConnector(
        this.python,
        {
          version: 1,
          operation: "statement",
          credential,
          statement: {
            ...statement.bindings,
            limit: statement.limit,
            describe: statement.describe ?? false,
          },
        },
        {
          timeoutMs: this.timeoutMs,
          signal: databaseSignal(),
          errorCodes: Object.keys(statementErrors),
        },
      ),
    );
    return statementResultSchema.parse(result);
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
    if (query.comparison) {
      try {
        resolveComparisonSeries(
          query,
          resolveQueryComparison(query.comparison),
        );
      } catch {
        fail(
          400,
          "INVALID_COMPARISON_RANGE",
          "Comparison windows cannot be resolved in this calendar",
        );
      }
    }
    if (query.timeSeries) {
      try {
        resolveQuerySeries(query);
      } catch {
        fail(
          400,
          "INVALID_TIME_RANGE",
          "Calendar fill needs a matching calendar and at most 1000 buckets",
        );
      }
    }
    for (const range of [
      ...(query.timeRange ? [query.timeRange] : []),
      ...(query.timeRanges ?? []),
    ]) {
      try {
        resolveTimeRange(range);
      } catch {
        fail(
          400,
          "INVALID_TIME_RANGE",
          "Date range cannot be resolved in this calendar",
        );
      }
    }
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
    if (query.timeRange) check(query.timeRange.field);
    if (query.comparison) check(query.comparison.range.field);
    for (const range of query.timeRanges ?? []) check(range.field);
    for (const dimension of query.timeDimensions ?? []) check(dimension.field);
    for (const item of filters) check(item.field);
    const allFilters = [
      ...filters,
      ...(query.aggregateFilters ?? []),
      ...expressionFilters(query.aggregateWhere),
    ];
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
    await connectorOperation(() =>
      requestConnector(
        this.python,
        { version: 1, operation: "test", credential },
        { timeoutMs: this.timeoutMs, signal: databaseSignal() },
      ),
    );
  }
  async catalog(credential: string): Promise<Catalog> {
    this.validateConnection(credential);
    return catalogSchema.parse(
      await connectorOperation(() =>
        requestConnector(
          this.python,
          {
            version: 1,
            operation: "catalog",
            credential,
            schemas: this.schemas,
          },
          { timeoutMs: this.timeoutMs, signal: databaseSignal() },
        ),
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
    const filters = [
      ...(query.filters ?? []),
      ...expressionFilters(query.where),
      ...authorizationFilters,
      ...(query.aggregateFilters ?? []),
      ...expressionFilters(query.aggregateWhere),
      ...(query.metrics ?? []).flatMap((metric) => [
        ...(metric.filters ?? []),
        ...expressionFilters(metric.where),
      ]),
    ];
    const backend = credential.slice(0, credential.indexOf(":")).split("+")[0];
    if (
      filters.some((item) => item.op === "contains") &&
      !["postgresql", "sqlite", "duckdb", "trino"].includes(backend)
    )
      fail(
        400,
        "UNSUPPORTED_QUERY",
        "Literal text search is not verified for this connector",
      );
    return connectorOperation(() =>
      executeConnector(
        this.python,
        credential,
        { query, dataset, authorizationFilters },
        { timeoutMs: this.timeoutMs, signal: databaseSignal() },
      ),
    );
  }
}
