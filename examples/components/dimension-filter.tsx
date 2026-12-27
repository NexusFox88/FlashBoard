"use client";
import { Panel, action, type Feedback } from "./fb-panel";
export function DimensionFilter({
  value,
  options,
  label,
  onChange,
  ...state
}: Feedback & {
  label: string;
  value: string | null;
  options: readonly string[];
  onChange: (next: string | null) => void;
}) {
  return (
    <Panel title={label} empty={!options.length} {...state}>
      <select
        aria-label={label}
        style={{ ...action, width: "100%" }}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">All</option>
        {value && !options.includes(value) && (
          <option disabled value={value}>
            Unavailable
          </option>
        )}
        {options.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
    </Panel>
  );
}
