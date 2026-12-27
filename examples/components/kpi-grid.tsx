"use client";
import {
  Panel,
  amount,
  grid,
  rule,
  type Point,
  type Feedback,
} from "./fb-panel";
export function KpiGrid({
  rows,
  ...state
}: Feedback & { rows: readonly (Point & { unit?: string })[] }) {
  return (
    <Panel title="Key metrics" empty={!rows.length} {...state}>
      <dl style={{ ...grid, margin: 0 }}>
        {rows.map((r, i) => (
          <div key={i} style={{ borderTop: rule, paddingTop: 12 }}>
            <dt>{r.name}</dt>
            <dd style={{ margin: 0, fontSize: 26, fontWeight: 600 }}>
              {amount(r.value, r.unit)}
            </dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
