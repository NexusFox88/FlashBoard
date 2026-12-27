"use client";
import { Panel, Bars, type Feedback, type Point } from "./fb-panel";
export function Breakdown({
  rows,
  title,
  unit,
  ...state
}: Feedback & { rows: readonly Point[]; title: string; unit?: string }) {
  return (
    <Panel title={title} empty={!rows.length} {...state}>
      <Bars rows={rows} title={title} unit={unit} />
    </Panel>
  );
}
