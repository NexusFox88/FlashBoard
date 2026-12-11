import {
  expressionFilters,
  calculationReferences,
  querySchema,
  type SemanticView,
  type Dataset,
  type Query,
  type Metric,
} from "./index.js";

export class SemanticError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "SemanticError";
  }
}
function invalid(code: string, message: string): never {
  throw new SemanticError(code, message);
}

/** Declarative relationships describe source compatibility; they never implicitly execute a JOIN. */
export function validateSemanticRelationships(
  views: SemanticView[],
  datasets: Dataset[],
): void {
  const sources = new Map(datasets.map((d) => [d.id, d]));
  const targets = new Map(views.map((v) => [v.id, v]));
  for (const view of views) {
    const relations = view.relationships ?? [];
    if (new Set(relations.map((r) => r.id)).size !== relations.length)
      invalid(
        "SEMANTIC_RELATIONSHIP_DUPLICATE",
        "Relationship IDs must be unique within a view",
      );
    for (const relation of relations) {
      const target =
        targets.get(relation.targetViewId) ??
        invalid(
          "SEMANTIC_RELATIONSHIP_MISSING",
          "A related semantic view is unavailable",
        );
      const sourceDataset = sources.get(view.datasetId),
        targetDataset = sources.get(target.datasetId);
      if (
        !sourceDataset ||
        !targetDataset ||
        sourceDataset.connectionId !== targetDataset.connectionId
      )
        invalid(
          "SEMANTIC_RELATIONSHIP_SOURCE",
          "Related views must use the same registered connection",
        );
      const sourceFields = new Set(relation.on.map((pair) => pair.source));
      const targetFields = new Set(relation.on.map((pair) => pair.target));
      if (
        sourceFields.size !== relation.on.length ||
        targetFields.size !== relation.on.length
      )
        invalid(
          "SEMANTIC_RELATIONSHIP_KEYS",
          "Relationship key fields must not repeat",
        );
      for (const pair of relation.on) {
        const left = view.dimensions.find((d) => d.field === pair.source);
        const right = target.dimensions.find((d) => d.field === pair.target);
        if (
          !left ||
          !right ||
          !sourceDataset.columns.includes(pair.source) ||
          !targetDataset.columns.includes(pair.target)
        )
          invalid(
            "SEMANTIC_RELATIONSHIP_FIELD",
            "Relationship keys must be declared dimensions available in their datasets",
          );
        if (left.type !== right.type)
          invalid(
            "SEMANTIC_RELATIONSHIP_TYPE",
            "Relationship key dimensions must have matching declared types",
          );
      }
      // A declared 'one' side must include its entire identity, including tenant keys.
      // This checks declarations, not physical uniqueness or database constraints.
      if (
        (["one_to_one", "one_to_many"].includes(relation.cardinality) &&
          view.grain.keys.some((key) => !sourceFields.has(key))) ||
        (["one_to_one", "many_to_one"].includes(relation.cardinality) &&
          target.grain.keys.some((key) => !targetFields.has(key)))
      )
        invalid(
          "SEMANTIC_RELATIONSHIP_GRAIN",
          "A relationship's one side must include every declared grain key",
        );
    }
  }
}

/** Dataset references, explicit grain and metric graph are checked independently of a database dialect. */
export function validateSemanticView(
  view: SemanticView,
  dataset: Dataset,
): void {
  if (view.datasetId !== dataset.id)
    invalid(
      "SEMANTIC_SOURCE_MISMATCH",
      "Semantic view and query must use the same dataset",
    );
  const dimensions = new Set(view.dimensions.map((d) => d.field));
  const metrics = new Map(view.metrics.map((m) => [m.id, m]));
  if (
    dimensions.size !== view.dimensions.length ||
    metrics.size !== view.metrics.length ||
    view.metrics.some((m) => dimensions.has(m.id))
  )
    invalid(
      "SEMANTIC_DUPLICATE",
      "Dimensions and metric IDs must be unique and disjoint",
    );
  const fields = [
    ...dimensions,
    ...view.grain.keys,
    ...expressionFilters(view.where).map((f) => f.field),
    ...view.metrics.flatMap((m) =>
      m.kind === "aggregate"
        ? [
            m.field,
            ...(m.filters ?? []).map((f) => f.field),
            ...expressionFilters(m.where).map((f) => f.field),
          ]
        : [],
    ),
  ];
  if (
    fields.some(
      (field) => field !== undefined && !dataset.columns.includes(field),
    )
  )
    invalid(
      "SEMANTIC_FIELD_MISSING",
      "A semantic definition references an unavailable dataset field",
    );
  if (new Set(view.grain.keys).size !== view.grain.keys.length)
    invalid("SEMANTIC_GRAIN_INVALID", "Grain keys must be unique");
  if (
    view.grain.kind === "aggregate" &&
    view.grain.keys.some((key) => !dimensions.has(key))
  )
    invalid(
      "SEMANTIC_GRAIN_INVALID",
      "Aggregate grain keys must be declared dimensions",
    );
  if (
    view.time &&
    !view.dimensions.some(
      (d) =>
        d.field === view.time!.field && ["date", "timestamp"].includes(d.type),
    )
  )
    invalid(
      "SEMANTIC_TIME_INVALID",
      "The default time field must be a declared date or timestamp dimension",
    );
  const active = new Set<string>(),
    visited = new Set<string>();
  const visit = (id: string) => {
    if (active.has(id))
      invalid("SEMANTIC_METRIC_CYCLE", "Metric references contain a cycle");
    if (visited.has(id)) return;
    const metric =
      metrics.get(id) ??
      invalid("SEMANTIC_METRIC_MISSING", "A referenced metric does not exist");
    active.add(id);
    if (metric.kind === "ratio") {
      visit(metric.numerator);
      visit(metric.denominator);
    }
    if (metric.kind === "calculation") {
      if (!calculationReferences(metric).length)
        invalid(
          "SEMANTIC_METRIC_SOURCE",
          "A calculation must reference at least one metric",
        );
      for (const reference of calculationReferences(metric)) visit(reference);
    }
    active.delete(id);
    visited.add(id);
  };
  for (const metric of view.metrics) visit(metric.id);
  for (const metric of view.metrics) {
    if (metric.kind === "aggregate") {
      if (
        metric.additiveOver?.some((field) => !view.grain.keys.includes(field))
      )
        invalid(
          "SEMANTIC_GRAIN_INVALID",
          "Additive dimensions must belong to the declared grain",
        );
      if (
        view.grain.kind === "aggregate" &&
        !["sum", "min", "max"].includes(metric.op)
      )
        invalid(
          "SEMANTIC_ROLLUP_UNSAFE",
          "Preaggregated datasets require sum/min/max measures; define averages and rates from additive components",
        );
    }
  }
}

/** Resolve stable metric references into the existing aggregate/ratio compiler input. */
export function resolveSemanticQuery(
  query: Query,
  view: SemanticView,
  dataset: Dataset,
): Query {
  validateSemanticView(view, dataset);
  if (
    query.semantic?.relatedDimensions?.some(
      (selection) =>
        !view.grain.enforce ||
        !view.dimensions.some(
          (dimension) => dimension.field === selection.as,
        ) ||
        !dataset.joins?.some((join) =>
          join.columns.some(
            (column) =>
              column.field === selection.field && column.as === selection.as,
          ),
        ),
    )
  )
    invalid(
      "SEMANTIC_LOOKUP_UNRESOLVED",
      "Related dimensions require a planned and guarded lookup source",
    );
  if (query.semantic?.viewId !== view.id || query.datasetId !== view.datasetId)
    invalid(
      "SEMANTIC_SOURCE_MISMATCH",
      "Semantic view and query source do not match",
    );
  const dims = new Map(view.dimensions.map((d) => [d.field, d]));
  for (const range of [
    ...(query.timeRange ? [query.timeRange] : []),
    ...(query.timeRanges ?? []),
    ...(query.comparison ? [query.comparison.range] : []),
  ]) {
    if (
      !view.time ||
      range.field !== view.time.field ||
      dims.get(range.field)?.type !== range.type ||
      !dims.get(range.field)?.filterable ||
      (range.timezone !== undefined && range.timezone !== view.time.timezone) ||
      (range.weekStart !== undefined &&
        range.weekStart !== (view.time.weekStart ?? 1))
    )
      invalid(
        "SEMANTIC_TIME_INVALID",
        "Date range must use the view's filterable time field and calendar",
      );
  }
  if ((query.dimensions ?? []).some((field) => !dims.has(field)))
    invalid(
      "SEMANTIC_DIMENSION_FORBIDDEN",
      "Query dimensions must be exposed by the semantic view",
    );
  for (const dimension of query.timeDimensions ?? []) {
    if (
      !view.time ||
      dimension.field !== view.time.field ||
      !view.time.grains.includes(dimension.grain) ||
      (dimension.timezone !== undefined &&
        dimension.timezone !== view.time.timezone) ||
      (dimension.weekStart !== undefined &&
        dimension.weekStart !== (view.time.weekStart ?? 1))
    )
      invalid(
        "SEMANTIC_TIME_INVALID",
        "Time grouping is not declared by this view",
      );
    if (view.grain.kind === "aggregate")
      invalid(
        "SEMANTIC_ROLLUP_UNSAFE",
        "Time rebucketing of preaggregated data needs an explicit rollup model",
      );
  }
  for (const filter of [
    ...(query.filters ?? []),
    ...expressionFilters(query.where),
  ]) {
    if (!dims.get(filter.field)?.filterable)
      invalid(
        "SEMANTIC_FILTER_FORBIDDEN",
        "Filter field is not exposed as filterable by the semantic view",
      );
  }
  const definitions = new Map(view.metrics.map((m) => [m.id, m]));
  const metrics: Metric[] = [],
    calculations: NonNullable<Query["calculations"]> = [];
  const added = new Set<string>();
  const add = (id: string) => {
    if (added.has(id)) return;
    const metric =
      definitions.get(id) ??
      invalid("SEMANTIC_METRIC_MISSING", "Query references an unknown metric");
    added.add(id);
    if (metric.kind === "ratio") {
      add(metric.numerator);
      add(metric.denominator);
      calculations.push({
        as: id,
        op: "divide",
        left: { metric: metric.numerator },
        right: { metric: metric.denominator },
        ...(metric.scale === undefined ? {} : { scale: metric.scale }),
      });
    } else if (metric.kind === "calculation") {
      for (const reference of calculationReferences(metric)) add(reference);
      calculations.push({
        as: id,
        op: metric.op,
        left: metric.left,
        right: metric.right,
        ...(metric.scale === undefined ? {} : { scale: metric.scale }),
      });
    } else {
      if (
        view.grain.kind === "aggregate" &&
        metric.op === "sum" &&
        view.grain.keys.some(
          (field) =>
            !query.dimensions?.includes(field) &&
            !metric.additiveOver?.includes(field),
        )
      )
        invalid(
          "SEMANTIC_ROLLUP_UNSAFE",
          "This measure is not additive across an omitted grain dimension",
        );
      metrics.push({
        as: id,
        op: metric.op,
        ...(metric.field ? { field: metric.field } : {}),
        ...(metric.filters ? { filters: metric.filters } : {}),
        ...(metric.where ? { where: metric.where } : {}),
      });
    }
  };
  for (const id of query.semantic!.metrics) add(id);
  if (metrics.length > 20 || calculations.length > 40)
    invalid(
      "SEMANTIC_QUERY_LIMIT",
      "A semantic query supports at most 20 base metrics and 40 derived metrics including dependencies",
    );
  if (!metrics.length)
    invalid(
      "SEMANTIC_METRIC_SOURCE",
      "Selected calculations must depend on an aggregate metric",
    );
  const { semantic: _, ...rest } = query;
  const where =
    view.where && query.where
      ? { all: [view.where, query.where] }
      : (view.where ?? query.where);
  return querySchema.parse({
    ...rest,
    ...(query.timeDimensions
      ? {
          timeDimensions: query.timeDimensions.map((t) => ({
            ...t,
            timezone: view.time!.timezone,
            ...(t.grain === "week" && view.time!.weekStart !== undefined
              ? { weekStart: view.time!.weekStart }
              : {}),
          })),
        }
      : {}),
    ...(query.timeRanges
      ? {
          timeRanges: query.timeRanges.map((t) => ({
            ...t,
            timezone: view.time!.timezone,
            weekStart: view.time!.weekStart ?? 1,
          })),
        }
      : {}),
    ...(query.timeRange
      ? {
          timeRange: {
            ...query.timeRange,
            timezone: view.time!.timezone,
            weekStart: view.time!.weekStart ?? 1,
          },
        }
      : {}),
    ...(query.comparison
      ? {
          comparison: {
            ...query.comparison,
            range: {
              ...query.comparison.range,
              timezone: view.time!.timezone,
              weekStart: view.time!.weekStart ?? 1,
            },
          },
        }
      : {}),
    metrics,
    ...(calculations.length ? { calculations } : {}),
    ...(where ? { where } : {}),
  });
}
