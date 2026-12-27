"use client";
import { useState, useRef } from "react";
import { Panel, action, type Feedback } from "./fb-panel";
export function CsvExport({
  allowed = false,
  onExport,
  ...state
}: Feedback & { allowed?: boolean; onExport?: () => Promise<void> }) {
  return (
    <Panel title="Export data" {...state}>
      {allowed && onExport ? (
        <ExportButton run={onExport} />
      ) : (
        <button style={action} type="button" disabled>
          Export unavailable
        </button>
      )}
    </Panel>
  );
}
function ExportButton({ run }: { run: () => Promise<void> }) {
  const [status, setStatus] = useState("");
  const busy = useRef(false);
  async function submit() {
    if (busy.current) return;
    busy.current = true;
    setStatus("Preparing…");
    try {
      await run();
      setStatus("Export ready.");
    } catch {
      setStatus("Export failed. Check access and try again.");
    } finally {
      busy.current = false;
    }
  }
  return (
    <>
      <button
        type="button"
        style={action}
        disabled={busy.current}
        onClick={submit}
      >
        Download CSV ↓
      </button>{" "}
      <span role="status">{status}</span>
    </>
  );
}
