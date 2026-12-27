"use client";
import { Panel, Value, amount, accent, type Feedback } from "./fb-panel";
export function ComparisonCard({
  current,
  previous,
  label,
  unit,
  ...state
}: Feedback & {
  current: number | null;
  previous: number | null;
  label: string;
  unit?: string;
}) {
  const change =
    current == null || previous == null || previous <= 0
      ? null
      : ((current - previous) * 100) / previous;
  return (
    <Panel title={label} {...state}>
      <Value>{amount(current, unit)}</Value>
      <p style={{ margin: "12px 0 0" }}>
        <strong style={{ color: accent }}>
          {change === null
            ? "Change unavailable"
            : (change > 0 ? "+" : "") + amount(change, "%")}
        </strong>{" "}
        · Previous {amount(previous, unit)}
      </p>
    </Panel>
  );
}
