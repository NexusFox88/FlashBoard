import {
  datasetRecordSchema,
  semanticLookupSelectionsSchema,
  semanticViewRecordSchema,
  SemanticError,
  validateSemanticRelationships,
  validateSemanticView,
  type Dataset,
  type SemanticView,
  type Query,
  type SemanticLookupSelection,
} from "@flash_board/schema";

export type SemanticLookupDependency = {
  relationshipId: string;
  view: SemanticView;
  dataset: Dataset;
  columns: { field: string; as: string }[];
};

function invalid(code: string, message: string): never {
  throw new SemanticError(code, message);
}

/**
 * Translate explicit semantic lookups into the existing relational compiler's
 * input. Nothing is persisted and no metric definitions are copied from targets.
 * The returned grain MUST be enforced in the same statement as the result.
 * This detects fan-out for matched source rows, not global target uniqueness or
 * whether an author has correctly modelled every tenant key.
 */
export function planSemanticLookups(
  sourceView: SemanticView,
  sourceDataset: Dataset,
  selections: SemanticLookupSelection[],
  resolveView: (id: string) => SemanticView | undefined,
  resolveDataset: (id: string) => Dataset | undefined,
): {
  view: SemanticView;
  dataset: Dataset;
  dependencies: SemanticLookupDependency[];
} {
  const parsed = semanticLookupSelectionsSchema.safeParse(selections);
  if (
    !parsed.success ||
    parsed.data.some((s) => Object.values(s).some((v) => v.includes("\0")))
  )
    invalid(
      "SEMANTIC_LOOKUP_SELECTION",
      "Select 1–30 related dimensions with a relationship ID, field and unique alias",
    );
  validateSemanticView(sourceView, sourceDataset);
  const table = (dataset: Dataset) => {
    if (
      dataset.sql ||
      dataset.joins?.length ||
      !dataset.schema ||
      !dataset.table
    )
      invalid(
        "SEMANTIC_LOOKUP_SOURCE",
        "Automatic lookups require plain table or database-view datasets; model composed sources explicitly in a SQL dataset",
      );
    return dataset;
  };
  table(sourceDataset);
  const names = new Set([
    ...sourceDataset.columns,
    ...sourceView.metrics.map((metric) => metric.id),
  ]);
  const dependencies = new Map<string, SemanticLookupDependency>();
  const relations: NonNullable<SemanticView["relationships"]> = [];
  const dimensions = [...sourceView.dimensions];
  for (const selection of parsed.data) {
    if (names.has(selection.as))
      invalid(
        "SEMANTIC_LOOKUP_ALIAS",
        "Related dimension aliases must be unique and disjoint from source columns and metric IDs",
      );
    names.add(selection.as);
    let dependency = dependencies.get(selection.relationshipId);
    if (!dependency) {
      const matches = sourceView.relationships?.filter(
        (relation) => relation.id === selection.relationshipId,
      );
      if (matches?.length !== 1)
        invalid(
          "SEMANTIC_LOOKUP_RELATIONSHIP",
          "Select an unambiguous relationship declared by the source view",
        );
      const relation = matches[0];
      if (!["one_to_one", "many_to_one"].includes(relation.cardinality))
        invalid(
          "SEMANTIC_LOOKUP_CARDINALITY",
          "Automatic lookup targets must declare one_to_one or many_to_one cardinality",
        );
      if (relation.on.length > 5 || dependencies.size >= 3)
        invalid(
          "SEMANTIC_LOOKUP_LIMIT",
          "Automatic lookups support at most three relationships with up to five equality keys each",
        );
      const targetView = resolveView(relation.targetViewId);
      const targetDataset = targetView && resolveDataset(targetView.datasetId);
      if (!targetView || !targetDataset)
        invalid(
          "SEMANTIC_LOOKUP_UNAVAILABLE",
          "The related view or dataset is unavailable",
        );
      // Resolvers may be scoped or read a prospective metadata state. Verify
      // returned identities rather than trusting a stale/wrong object.
      if (
        targetView.id !== relation.targetViewId ||
        targetDataset.id !== targetView.datasetId
      )
        invalid(
          "SEMANTIC_SOURCE_MISMATCH",
          "Related definitions do not match their registered identities",
        );
      table(targetDataset);
      validateSemanticView(targetView, targetDataset);
      if (targetView.where)
        invalid(
          "SEMANTIC_LOOKUP_CONDITION",
          "A target view's fixed conditions cannot be discarded; model this lookup explicitly in a SQL dataset",
        );
      dependency = {
        relationshipId: relation.id,
        view: targetView,
        dataset: targetDataset,
        columns: [],
      };
      dependencies.set(relation.id, dependency);
      relations.push(relation);
    }
    const dimension = dependency.view.dimensions.find(
      (dimension) => dimension.field === selection.field,
    );
    if (!dimension)
      invalid(
        "SEMANTIC_LOOKUP_DIMENSION",
        "Only dimensions exposed by the related view may be selected",
      );
    dependency.columns.push({ field: selection.field, as: selection.as });
    dimensions.push({ ...dimension, field: selection.as });
  }
  // Reuse the existing complete-grain, matching-type, same-connection checks.
  // Only selected edges participate; target outbound edges are not traversed.
  const views = new Map<string, SemanticView>();
  const datasets = new Map<string, Dataset>();
  for (const dependency of dependencies.values()) {
    views.set(dependency.view.id, { ...dependency.view, relationships: [] });
    datasets.set(dependency.dataset.id, dependency.dataset);
  }
  views.set(sourceView.id, { ...sourceView, relationships: relations });
  datasets.set(sourceDataset.id, sourceDataset);
  validateSemanticRelationships([...views.values()], [...datasets.values()]);
  if (
    dimensions.length > 30 ||
    sourceDataset.columns.length + parsed.data.length > 200
  )
    invalid(
      "SEMANTIC_LOOKUP_LIMIT",
      "The expanded source supports at most 30 dimensions and 200 registered columns",
    );
  const dataset = datasetRecordSchema.parse({
    ...sourceDataset,
    columns: [...sourceDataset.columns, ...parsed.data.map((item) => item.as)],
    joins: relations.map((relation) => {
      const dependency = dependencies.get(relation.id)!;
      return {
        type: "left",
        schema: dependency.dataset.schema,
        table: dependency.dataset.table,
        on: relation.on.map(({ source, target }) => ({
          base: source,
          joined: target,
        })),
        columns: dependency.columns,
      };
    }),
  });
  const view = semanticViewRecordSchema.parse({
    ...sourceView,
    dimensions,
    grain: { ...sourceView.grain, enforce: true },
  });
  validateSemanticView(view, dataset);
  return { view, dataset, dependencies: [...dependencies.values()] };
}

/** Selected one-hop dependencies, including the root even if its declaration is changing. */
export function semanticQueryViewIds(
  query: Query,
  views: SemanticView[],
): string[] {
  if (!query.semantic) return [];
  const root = views.find((view) => view.id === query.semantic!.viewId);
  const selected = new Set(
    query.semantic.relatedDimensions?.map((s) => s.relationshipId),
  );
  return [
    ...new Set([
      query.semantic.viewId,
      ...(root?.relationships ?? [])
        .filter((r) => selected.has(r.id))
        .map((r) => r.targetViewId),
    ]),
  ];
}

export function semanticQueryDatasetIds(
  query: Query,
  views: SemanticView[],
): string[] {
  const ids = new Set(semanticQueryViewIds(query, views));
  return [
    ...new Set([
      query.datasetId,
      ...views.filter((v) => ids.has(v.id)).map((v) => v.datasetId),
    ]),
  ];
}

/** Shared by save validation, metadata loading and execution; never changes the stored source. */
export function semanticQueryContext(
  query: Query,
  dataset: Dataset,
  views: SemanticView[],
  resolveDataset: (id: string) => Dataset | undefined,
) {
  const view = views.find((v) => v.id === query.semantic?.viewId);
  if (query.semantic && !view)
    invalid("SEMANTIC_VIEW_MISSING", "Referenced semantic view is unavailable");
  if (!query.semantic?.relatedDimensions)
    return { dataset, view, dependencies: [] as SemanticLookupDependency[] };
  return planSemanticLookups(
    view!,
    dataset,
    query.semantic.relatedDimensions,
    (id) => views.find((v) => v.id === id),
    resolveDataset,
  );
}
