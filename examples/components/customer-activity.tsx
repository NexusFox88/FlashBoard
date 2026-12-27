"use client";
import { taskSummary, type TaskRecord } from "../task-analytics/task-summary";
import { Panel, Bars, type Feedback } from "./fb-panel";
export function CustomerActivity({
  tasks,
  now,
  ...state
}: Feedback & { tasks: readonly TaskRecord[]; now: number }) {
  const { workload, missing } = taskSummary(tasks, 7, now);
  return (
    <Panel
      title="Tasks by owner · 7 days"
      empty={!workload.length && !missing}
      {...state}
    >
      {workload.length > 0 && (
        <Bars
          title="Tasks active in the last seven days"
          rows={workload.map((r) => ({ name: r.owner, value: r.tasks }))}
        />
      )}
      {missing > 0 && <p>Skipped {missing} invalid records.</p>}
    </Panel>
  );
}
