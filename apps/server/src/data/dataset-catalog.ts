import type { Catalog } from "@flash_board/schema";
import { resolveDatasetRelations, type DatasetRelations } from "./relations.js";

/** Catalog snapshots establish name/access dependencies, not type equivalence or relationship cardinality. */
export function inspectDatasetCatalog(
  dataset: DatasetRelations,
  catalog: Catalog,
) {
  const plan = resolveDatasetRelations(dataset);
  const tables = plan.sources.map((source) =>
    catalog.tables.find(
      (t) => t.schema === source.schema && t.name === source.table,
    ),
  );
  const relations = plan.sources.map((source, index) => {
    const available = tables[index]?.columns ?? [];
    return {
      relation: index,
      schema: source.schema,
      table: source.table,
      relationAvailable: !!tables[index],
      missingColumns: [...source.requiredColumns].filter(
        (name) => !available.some((c) => c.name === name),
      ),
    };
  });
  const exposed = dataset.columns.flatMap((name) => {
    const field = plan.fields.get(name)!;
    const column = tables[field.relation]?.columns.find(
      (c) => c.name === field.field,
    );
    return column ? [{ name, type: column.type }] : [];
  });
  const joined = plan.joins.length > 0;
  // Preserve the existing single-table diagnostic contract. Joined fields use exposed aliases.
  const availableColumns = joined
    ? exposed
    : (tables[0]?.columns ?? []).map((c) => ({ ...c }));
  return {
    status: relations.some(
      (r) => !r.relationAvailable || r.missingColumns.length,
    )
      ? ("drifted" as const)
      : ("ok" as const),
    relationAvailable: relations.every((r) => r.relationAvailable),
    missingColumns: dataset.columns.filter(
      (name) => !exposed.some((c) => c.name === name),
    ),
    availableColumns,
    unregisteredColumns: joined
      ? []
      : availableColumns
          .filter((c) => !dataset.columns.includes(c.name))
          .map((c) => c.name),
    ...(joined ? { relations } : {}),
  };
}
