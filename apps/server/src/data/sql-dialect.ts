import type { Query } from "@flash_board/schema";

export type TimeGrain = NonNullable<Query["timeDimensions"]>[number]["grain"];
export type AggregateOperation = NonNullable<Query["metrics"]>[number]["op"];
export type QueryOrder = NonNullable<Query["orderBy"]>[number];
export type BindValue = (value: unknown) => string;

/** Trusted server code, not a JSON/API plugin. Expressions passed to hooks are already quoted/compiled. */
export interface SqlDialect {
  readonly timeRangeBounds?: (
    field: string,
    type: "date" | "timestamp",
    start: string,
    end: string,
  ) => string;
  readonly timeRange?: (
    field: string,
    range: import("@flash_board/schema").ResolvedTimeRange,
    bind: BindValue,
  ) => string;
  readonly quoteIdentifier: (identifier: string) => string;
  /** One-based parameter index. Values stay in the compiler's separate ordered array. */
  readonly parameter: (index: number, value: unknown) => string;
  /** Literal case-sensitive substring predicate; both inputs are compiled expressions. */
  readonly contains?: (field: string, parameter: string) => string;
  readonly booleanPredicate: (value: boolean) => string;
  readonly timeBucket: (
    field: string,
    grain: TimeGrain,
    bind: BindValue,
  ) => string;
  readonly zonedTimeBucket?: (
    field: string,
    grain: TimeGrain,
    timezone: string,
    bind: BindValue,
    weekStart?: number,
  ) => string;
  readonly aggregate: (
    operation: AggregateOperation,
    argument: string,
  ) => string;
  readonly float: (expression: string) => string;
  readonly order: (
    expression: string,
    direction: QueryOrder["direction"],
    nulls?: QueryOrder["nulls"],
  ) => string;
  /** Produces ORDER BY and pagination, including the compiler's extra truncation probe row. */
  readonly page: (
    order: string[],
    limit: number,
    offset: number,
    bind: BindValue,
  ) => string;
  readonly groupBy: "expression" | "ordinal";
  /** Engines with source/alias ambiguity can qualify all source columns. */
  readonly sourceAlias?: string;
  readonly projection: "when-filtered" | "when-null-sorted" | "always";
}
