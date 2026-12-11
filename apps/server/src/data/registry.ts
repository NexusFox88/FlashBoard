import type { BoundStatement } from "./sql-authoring.js";
import { MSSQLExecutor } from "./mssql.js";
import { SQLiteExecutor } from "./sqlite.js";
import { classifyFailure } from "./failure.js";
import {
  connectorCapabilitiesSchema,
  expressionFilters,
  type ConnectorCapabilities,
  type ConnectorDescriptor,
  type Dataset,
  type Filter,
  type Query,
} from "@flash_board/schema";
import type { DataExecutor } from "./executor.js";
import { PostgresExecutor } from "./postgres.js";
import {
  MySQLExecutor,
  MariaDBExecutor,
  TiDBExecutor,
  StarRocksExecutor,
  DorisExecutor,
} from "./mysql.js";
import { ClickHouseExecutor } from "./clickhouse.js";
import { TrinoExecutor } from "./trino.js";
import { DuckDBExecutor } from "./duckdb.js";
import { ApiError, fail } from "../errors.js";

export interface DataAdapter {
  id: string;
  schemes: string[];
  executor: DataExecutor;
  capabilities?: ConnectorCapabilities;
}

/** Server-owned adapters, never code supplied over HTTP by an agent. */
const standardCapabilities: ConnectorCapabilities = {
  aggregates: ["count", "count_distinct", "sum", "avg", "min", "max"],
  timeGrains: ["hour", "day", "week", "month", "quarter", "year"],
  filterOperators: [
    "eq",
    "neq",
    "gt",
    "gte",
    "lt",
    "lte",
    "in",
    "not_in",
    "contains",
  ],
  maxRows: 1000,
  conditionalAggregates: true,
  filterExpressions: true,
  ratioMetrics: true,
  calculatedMetrics: true,
  pagination: true,
  nullOrdering: true,
  aggregateFiltering: true,
  joins: true,
};

export class RoutingExecutor implements DataExecutor {
  private readonly routes = new Map<
    string,
    { executor: DataExecutor; descriptor: ConnectorDescriptor }
  >();
  private readonly descriptions: ConnectorDescriptor[] = [];
  constructor(
    private readonly credentialFor: (dataset: Dataset) => string,
    adapters: DataAdapter[] = [],
  ) {
    const ids = new Set<string>();
    const builtins: DataAdapter[] = [
      { id: "doris", schemes: ["doris"], executor: new DorisExecutor() },
      {
        id: "starrocks",
        schemes: ["starrocks"],
        executor: new StarRocksExecutor(),
      },
      { id: "tidb", schemes: ["tidb"], executor: new TiDBExecutor() },
      { id: "mssql", schemes: ["mssql"], executor: new MSSQLExecutor() },
      { id: "sqlite", schemes: ["sqlite"], executor: new SQLiteExecutor() },
      {
        id: "trino",
        schemes: ["trino", "trinos"],
        executor: new TrinoExecutor(),
      },
      {
        id: "postgres",
        schemes: ["postgres", "postgresql"],
        executor: new PostgresExecutor(),
      },
      { id: "duckdb", schemes: ["duckdb"], executor: new DuckDBExecutor() },
      { id: "mysql", schemes: ["mysql"], executor: new MySQLExecutor() },
      { id: "mariadb", schemes: ["mariadb"], executor: new MariaDBExecutor() },
      {
        id: "clickhouse",
        schemes: ["clickhouse", "clickhouses"],
        executor: new ClickHouseExecutor(),
      },
    ];
    for (const adapter of [
      ...builtins.map((a) => ({
        ...a,
        capabilities: {
          ...standardCapabilities,
          semanticGrainGuard: ["postgres", "duckdb", "sqlite"].includes(a.id),
          semanticLookups: ["postgres", "duckdb", "sqlite"].includes(a.id),
          reportingTimezones: ["postgres", "duckdb"].includes(a.id),
          dateRanges: ["postgres", "duckdb", "sqlite"].includes(a.id),
          periodComparisons: ["postgres", "duckdb", "sqlite"].includes(a.id),
          calendarFill: ["postgres", "duckdb", "sqlite"].includes(a.id),
          windowMetrics: ["postgres", "duckdb", "sqlite"].includes(a.id),
          periodComparisonSeries: ["postgres", "duckdb", "sqlite"].includes(
            a.id,
          ),
          configurableWeekStart: ["postgres", "duckdb", "sqlite"].includes(
            a.id,
          ),
        },
      })),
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
      const descriptor: ConnectorDescriptor = {
        ...(adapter.executor.sqlDialect && adapter.executor.executeStatement
          ? {
              sql: {
                dialect: adapter.executor.sqlDialect,
                preview: true as const,
              },
            }
          : {}),
        id: adapter.id,
        schemes: [...adapter.schemes],
        capabilities: adapter.capabilities
          ? connectorCapabilitiesSchema.parse(adapter.capabilities)
          : null,
      };
      for (const scheme of adapter.schemes) {
        if (!/^[a-z][a-z0-9+.-]*$/.test(scheme) || this.routes.has(scheme))
          throw new Error(
            "Connector schemes must be valid, lowercase and unique",
          );
        this.routes.set(scheme, { executor: adapter.executor, descriptor });
      }
      this.descriptions.push(descriptor);
    }
  }
  list() {
    return structuredClone(this.descriptions);
  }
  private resolve(credential: string) {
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
  describe(credential: string): ConnectorDescriptor {
    return structuredClone(this.resolve(credential).descriptor);
  }
  private check(
    query: Query,
    filters: Filter[],
    capabilities: ConnectorCapabilities | null,
    dataset: Dataset,
  ) {
    if (dataset.joins?.length && !capabilities?.joins)
      throw new ApiError(
        400,
        "UNSUPPORTED_QUERY",
        "This connector has not declared join support",
        { unsupportedJoins: true },
      );
    const unsupportedReportingTimezones =
      !!query.timeDimensions?.some((t) => t.timezone && t.timezone !== "UTC") &&
      !capabilities?.reportingTimezones;
    if (unsupportedReportingTimezones)
      throw new ApiError(
        400,
        "UNSUPPORTED_QUERY",
        "This connector has not declared reporting timezone support",
        { unsupportedReportingTimezones: true },
      );
    if (
      query.timeDimensions?.some((t) => (t.weekStart ?? 1) !== 1) &&
      !capabilities?.configurableWeekStart
    )
      throw new ApiError(
        400,
        "UNSUPPORTED_QUERY",
        "This connector has not declared configurable week starts",
        { unsupportedWeekStart: true },
      );
    if (
      (query.timeRange || query.timeRanges?.length || query.comparison) &&
      !capabilities?.dateRanges
    )
      throw new ApiError(
        400,
        "UNSUPPORTED_QUERY",
        "This connector has not declared date range support",
        { unsupportedDateRanges: true },
      );
    if (query.timeSeries && !capabilities?.calendarFill)
      throw new ApiError(
        400,
        "UNSUPPORTED_QUERY",
        "This connector has not declared calendar fill support",
        { unsupportedCalendarFill: true },
      );
    if (query.windowMetrics?.length && !capabilities?.windowMetrics)
      throw new ApiError(
        400,
        "UNSUPPORTED_QUERY",
        "This connector has not declared window metric support",
        { unsupportedWindowMetrics: true },
      );
    if (
      query.comparison?.timeAlignment &&
      !capabilities?.periodComparisonSeries
    )
      throw new ApiError(
        400,
        "UNSUPPORTED_QUERY",
        "This connector has not declared time-series comparison support",
      );
    if (query.comparison && !capabilities?.periodComparisons)
      throw new ApiError(
        400,
        "UNSUPPORTED_QUERY",
        "This connector has not declared period comparison support",
        { unsupportedPeriodComparisons: true },
      );
    if (!capabilities) return;
    const unsupportedAggregates = (query.metrics ?? [])
      .map((m) => m.op)
      .filter((op) => !capabilities.aggregates.includes(op));
    const unsupportedTimeGrains = (query.timeDimensions ?? [])
      .map((t) => t.grain)
      .filter((grain) => !capabilities.timeGrains.includes(grain));
    const unsupportedFilters = [
      ...(query.filters ?? []),
      ...expressionFilters(query.where),
      ...expressionFilters(query.aggregateWhere),
      ...(query.metrics ?? []).flatMap((m) => expressionFilters(m.where)),
      ...(query.aggregateFilters ?? []),
      ...(query.metrics ?? []).flatMap((m) => m.filters ?? []),
      ...filters,
    ]
      .map((f) => f.op)
      .filter((op) => !capabilities.filterOperators.includes(op));
    const unsupportedConditionalAggregates =
      !!(
        query.comparison ||
        query.metrics?.some((m) => m.filters?.length || m.where)
      ) && !capabilities.conditionalAggregates;
    const unsupportedFilterExpressions =
      !!(
        query.where ||
        query.aggregateWhere ||
        query.metrics?.some((m) => m.where)
      ) && !capabilities.filterExpressions;
    const unsupportedRatioMetrics =
      !!(query.ratios?.length || query.comparison) &&
      !capabilities.ratioMetrics;
    const unsupportedCalculatedMetrics =
      !!(query.calculations?.length || query.comparison) &&
      !capabilities.calculatedMetrics;
    const unsupportedPagination =
      (query.offset ?? 0) > 0 && !capabilities.pagination;
    const unsupportedNullOrdering =
      !!query.orderBy?.some((order) => order.nulls) &&
      !capabilities.nullOrdering;
    const unsupportedAggregateFiltering =
      !!(query.aggregateFilters?.length || query.aggregateWhere) &&
      !capabilities.aggregateFiltering;
    if (
      unsupportedFilterExpressions ||
      unsupportedConditionalAggregates ||
      unsupportedRatioMetrics ||
      unsupportedCalculatedMetrics ||
      unsupportedPagination ||
      unsupportedAggregateFiltering ||
      unsupportedNullOrdering ||
      unsupportedAggregates.length ||
      unsupportedTimeGrains.length ||
      unsupportedFilters.length ||
      (query.limit ?? 1000) > capabilities.maxRows
    )
      throw new ApiError(
        400,
        "UNSUPPORTED_QUERY",
        "Query exceeds the connector's declared capabilities; inspect its descriptor",
        {
          unsupportedConditionalAggregates,
          unsupportedFilterExpressions,
          unsupportedRatioMetrics,
          unsupportedCalculatedMetrics,
          unsupportedPagination,
          unsupportedAggregateFiltering,
          unsupportedNullOrdering,
          unsupportedAggregates,
          unsupportedTimeGrains,
          unsupportedFilters,
          maxRows: capabilities.maxRows,
        },
      );
  }
  validateConnection(credential: string) {
    this.resolve(credential).executor.validateConnection(credential);
  }
  validateQuery(query: Query, dataset: Dataset, filters: Filter[] = []) {
    const route = this.resolve(this.credentialFor(dataset));
    this.check(query, filters, route.descriptor.capabilities, dataset);
    route.executor.validateQuery(query, dataset, filters);
  }
  private async run<T>(
    credential: string,
    operation: (executor: DataExecutor) => Promise<T>,
  ): Promise<T> {
    const route = this.resolve(credential);
    try {
      return await operation(route.executor);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw classifyFailure(route.descriptor.id, error);
    }
  }
  sqlDialectFor(credential: string) {
    const executor = this.resolve(credential).executor;
    return executor.executeStatement ? executor.sqlDialect : undefined;
  }
  executeStatement(credential: string, statement: BoundStatement) {
    return this.run(credential, (executor) => {
      if (!executor.executeStatement)
        return fail(
          400,
          "SQL_UNSUPPORTED",
          "This connector has not enabled SQL authoring",
        );
      return executor.executeStatement(credential, statement);
    });
  }
  test(credential: string) {
    return this.run(credential, (executor) => executor.test(credential));
  }
  catalog(credential: string) {
    return this.run(credential, (executor) => executor.catalog(credential));
  }
  execute(
    credential: string,
    query: Query,
    dataset: Dataset,
    filters: Filter[],
  ) {
    const route = this.resolve(credential);
    this.check(query, filters, route.descriptor.capabilities, dataset);
    return this.run(credential, (executor) =>
      executor.execute(credential, query, dataset, filters),
    );
  }
}
