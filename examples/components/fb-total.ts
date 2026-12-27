// Repeated deliveries of the same record count once. Resolve conflicting revisions upstream.
export function uniqueTotal<T extends { id: string }>(
  rows: readonly T[],
  measure: (row: T) => number | null,
) {
  const byId = new Map<string, number>();
  for (const row of rows) {
    const n = measure(row);
    if (
      !row.id ||
      n == null ||
      !Number.isFinite(n) ||
      (byId.has(row.id) && byId.get(row.id) !== n)
    )
      return null;
    byId.set(row.id, n);
  }
  return {
    count: byId.size,
    total: [...byId.values()].reduce((s, n) => s + n, 0),
  };
}
