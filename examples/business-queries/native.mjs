import { authorize, orders, totals } from "./orders.mjs";

const fields = new Set(["from", "to", "region", "product", "detail"]);

function validDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value
  );
}

export async function report(viewer, input = {}) {
  const membership = authorize(viewer);
  if (!membership) throw new Error("Unauthorized");
  if (input === null || typeof input !== "object" || Array.isArray(input))
    throw new Error("Invalid input");
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== "string" || !fields.has(key))
      throw new Error("Unknown field");
    if (
      key === "region" || key === "product"
        ? typeof input[key] !== "string"
        : key === "detail"
          ? typeof input[key] !== "boolean"
          : !validDay(input[key])
    )
      throw new Error("Invalid field");
  }

  const records = await orders(membership.team);
  if (records.length > 5000) throw Error("Too many orders");
  const unique = new Map();
  for (const row of records) {
    if (row.team !== membership.team) throw new Error("Invalid team");
    if (unique.has(row.id)) {
      const prior = unique.get(row.id);
      const keys = Object.keys(row);
      if (
        keys.length !== Object.keys(prior).length ||
        keys.some(
          (key) =>
            !Object.hasOwn(prior, key) || !Object.is(row[key], prior[key]),
        )
      ) {
        throw new Error("Conflicting order");
      }
    } else unique.set(row.id, row);
  }
  const rows = [...unique.values()].filter(
    (row) =>
      (input.from === undefined || row.day >= input.from) &&
      (input.to === undefined || row.day < input.to) &&
      (input.region === undefined || row.region === input.region) &&
      (input.product === undefined || row.product === input.product),
  );
  if (input.detail)
    return rows
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map(({ id, amount, cost }) => ({ id, amount, cost }));
  const result = {};
  for (const [name, calculate] of Object.entries(totals))
    result[name] = calculate(rows);
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.region)) groups.set(row.region, []);
    groups.get(row.region).push(row);
  }
  result.byRegion = [...groups]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([region, group]) => ({ region, revenue: totals.revenue(group) }));
  return result;
}
