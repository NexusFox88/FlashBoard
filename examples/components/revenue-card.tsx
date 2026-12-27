"use client";
import { Panel, Value, amount, accent, type Feedback } from "./fb-panel";
export function RevenueCard({
  value,
  unit = "$",
  period,
  ...state
}: Feedback & { value: number | null; period: string; unit?: string }) {
  return (
    <Panel title="Revenue" {...state}>
      <Value>{amount(value, unit)}</Value>
      <div style={{ marginTop: 10, color: accent }}>{period}</div>
    </Panel>
  );
}
