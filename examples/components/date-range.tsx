"use client";
import { useState } from "react";
import { Panel, action, grid, type Feedback } from "./fb-panel";
type Range = { start: string; end: string };
export function DateRange({
  start,
  end,
  onApply,
  ...state
}: Feedback & Range & { onApply: (range: Range) => void }) {
  return (
    <Panel title="Date range" {...state}>
      <Dates key={start + end} start={start} end={end} onApply={onApply} />
    </Panel>
  );
}
function Dates({
  start,
  end,
  onApply,
}: Range & { onApply: (range: Range) => void }) {
  const [from, setFrom] = useState(start),
    [to, setTo] = useState(end);
  const invalid = !!(from && to && from > to);
  return (
    <div style={grid}>
      <label>
        From
        <br />
        <input
          style={action}
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
      </label>
      <label>
        Through
        <br />
        <input
          style={action}
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
      </label>
      <button
        type="button"
        style={{ ...action, alignSelf: "end" }}
        disabled={!from || !to || invalid}
        onClick={() => onApply({ start: from, end: to })}
      >
        Apply dates
      </button>
      {invalid && (
        <span role="alert">End date must follow or equal start date.</span>
      )}
    </div>
  );
}
