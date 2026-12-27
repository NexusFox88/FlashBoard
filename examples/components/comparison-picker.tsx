"use client";
import { Panel, action, type Feedback } from "./fb-panel";
export type Comparison = "none" | "period" | "year";
export function ComparisonPicker({
  value,
  onChange,
  ...state
}: Feedback & { value: Comparison; onChange: (next: Comparison) => void }) {
  return (
    <Panel title="Compare with" {...state}>
      <div
        role="group"
        aria-label="Comparison period"
        style={{ display: "flex", gap: 6, flexWrap: "wrap" }}
      >
        {(["none", "period", "year"] as const).map((v, i) => (
          <button
            key={v}
            style={{
              ...action,
              ...(value === v ? { background: "#105cca", color: "white" } : {}),
            }}
            type="button"
            aria-pressed={v === value}
            onClick={() => onChange(v)}
          >
            {["Off", "Previous period", "Last year"][i]}
          </button>
        ))}
      </div>
    </Panel>
  );
}
