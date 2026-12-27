"use client";
import { Panel, action, type Feedback } from "./fb-panel";
export function MetricExplanation({
  label,
  description,
  ...state
}: Feedback & { label: string; description?: string }) {
  return (
    <Panel title={label} {...state}>
      {description ? (
        <details>
          <summary style={{ cursor: "pointer" }}>
            How is this calculated?
          </summary>
          <p>{description}</p>
        </details>
      ) : (
        <button type="button" disabled style={action}>
          Explanation unavailable
        </button>
      )}
    </Panel>
  );
}
