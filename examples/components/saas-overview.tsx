"use client";
import { uniqueTotal } from "./fb-total";
import { Panel, Value, amount, type Feedback } from "./fb-panel";
type Subscription = {
  id: string;
  price: number | null;
  interval: "month" | "year";
  active: boolean;
};
export function monthly(subscriptions: readonly Subscription[]) {
  return uniqueTotal(
    subscriptions.filter((s) => s.active),
    (s) =>
      s.price == null ? null : s.price / (s.interval === "month" ? 1 : 12),
  );
}
export function SaasOverview({
  subscriptions,
  ...state
}: Feedback & { subscriptions: readonly Subscription[] }) {
  const s = monthly(subscriptions);
  return (
    <Panel
      title="Monthly recurring revenue"
      empty={!subscriptions.length}
      {...state}
    >
      <Value>{amount(s?.total ?? null, "$")}</Value>
      <p>{amount(s?.count ?? null)} active subscriptions</p>
    </Panel>
  );
}
