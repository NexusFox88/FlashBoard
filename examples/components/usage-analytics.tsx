"use client";
import { uniqueTotal } from "./fb-total";
import { Panel, Value, amount, type Feedback } from "./fb-panel";
type Request = { id: string; units: number | null };
export function usage(requests: readonly Request[]) {
  return uniqueTotal(requests, (r) => r.units);
}
export function UsageAnalytics({
  requests,
  ...state
}: Feedback & { requests: readonly Request[] }) {
  const s = usage(requests);
  return (
    <Panel title="Metered usage" empty={!requests.length} {...state}>
      <Value>{amount(s?.total ?? null, "units")}</Value>
      <p>
        {amount(s?.count ?? null)} distinct{" "}
        {s?.count === 1 ? "request" : "requests"}
      </p>
    </Panel>
  );
}
