type Rate = { input: number; output: number };
export function meter(
  rows: readonly (Rate & { id: string; model: string; day: string })[],
  prices: Record<string, Rate>,
) {
  const unique = new Map<string, (typeof rows)[number]>();
  let units = 0;
  for (const r of rows) {
    const prev = unique.get(r.id);
    const price = prices[r.model];
    if (
      ![r.id, r.day, r.model].every(
        (value) =>
          typeof value === "string" &&
          value.length > 0 &&
          value === value.trim(),
      ) ||
      r.model === "All" ||
      !Object.hasOwn(prices, r.model) ||
      !Number.isSafeInteger(r.input + r.output) ||
      !price ||
      ![r.input, r.output].every((x) => Number.isSafeInteger(x) && x >= 0) ||
      ![price.input, price.output].every((x) => Number.isFinite(x) && x >= 0)
    )
      throw Error("Check request IDs, token counts and rates.");
    if (
      prev &&
      (prev.model !== r.model ||
        prev.day !== r.day ||
        prev.input !== r.input ||
        prev.output !== r.output)
    )
      throw Error("Conflicting request. Resolve revisions before billing.");
    if (!prev) {
      units += r.input + r.output;
      if (!Number.isSafeInteger(units))
        throw Error("Token total exceeds safe integer range.");
    }
    unique.set(r.id, r);
  }
  return Array.from(unique.values(), (r) => ({
    ...r,
    units: r.input + r.output,
    cost:
      (r.input * prices[r.model].input + r.output * prices[r.model].output) /
      1_000_000,
  }));
}
