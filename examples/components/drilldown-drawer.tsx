"use client";
import { useRef } from "react";
import {
  Panel,
  action,
  rule,
  Bars,
  type Feedback,
  type Point,
} from "./fb-panel";
export function DrilldownDrawer({
  label,
  rows,
  unit,
  ...state
}: Feedback & { label: string; rows?: readonly Point[]; unit?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <Panel title={label} {...state}>
      <button
        type="button"
        style={action}
        disabled={!rows}
        onClick={() => dialog.current?.showModal()}
      >
        {rows ? "View details →" : "Details unavailable"}
      </button>
      {rows && (
        <dialog
          ref={dialog}
          aria-label={label}
          style={{
            margin: "0 0 0 auto",
            border: rule,
            padding: 20,
            width: "min(420px, 95vw)",
            height: "100dvh",
            maxHeight: "100dvh",
            boxSizing: "border-box",
            color: "CanvasText",
            background: "Canvas",
          }}
        >
          <button
            style={action}
            type="button"
            onClick={() => dialog.current?.close()}
          >
            Close
          </button>
          <p>
            <strong>{label}</strong>
          </p>
          {rows.length ? (
            <Bars title={label} rows={rows} unit={unit} />
          ) : (
            <p>No data available.</p>
          )}
        </dialog>
      )}
    </Panel>
  );
}
