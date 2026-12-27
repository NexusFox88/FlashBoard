"use client";
import { uniqueTotal } from "./fb-total";
import { Panel, Value, amount, type Feedback } from "./fb-panel";
type Order = { id: string; amount: number | null };
type Source =
  | { orders: readonly Order[]; summary?: never }
  | { orders?: never; summary: { total: number | null; count: number | null } };
export function sales(orders: readonly Order[]) {
  return uniqueTotal(orders, (r) => r.amount);
}
export function SalesAnalytics({
  orders,
  summary,
  ...state
}: Feedback & Source) {
  const s = summary ?? sales(orders);
  return (
    <Panel title="Order revenue" empty={orders?.length === 0} {...state}>
      <Value>{amount(s?.total ?? null, "$")}</Value>
      {s?.count != null && (
        <p>
          {amount(s?.count ?? null)} {s.count === 1 ? "order" : "orders"} ·{" "}
          {amount(s?.count && s.total != null ? s.total / s.count : null, "$")}{" "}
          per order
        </p>
      )}
    </Panel>
  );
}
