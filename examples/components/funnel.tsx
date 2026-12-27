"use client";
import { Panel, amount, accent, rule, type Feedback } from "./fb-panel";
type Event = { user: string; step: string; at: string };
export function conversions(
  steps: readonly string[],
  events: readonly Event[],
) {
  if (new Set(steps).size !== steps.length)
    throw new Error("Steps must be distinct");
  const progress = new Map<string, number>();
  const counts = steps.map(() => 0);
  for (const e of events
    .filter((e) => e.user && Number.isFinite(Date.parse(e.at)))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const i = progress.get(e.user) ?? 0;
    if (i < steps.length && e.step === steps[i]) {
      counts[i]++;
      progress.set(e.user, i + 1);
    }
  }
  return steps.map((name, i) => ({
    name,
    count: counts[i],
    step: i && counts[i - 1] ? (100 * counts[i]) / counts[i - 1] : null,
    total: counts[0] ? (100 * counts[i]) / counts[0] : null,
  }));
}
export function Funnel({
  steps,
  events,
  ...state
}: Feedback & { steps: readonly string[]; events: readonly Event[] }) {
  const rows = conversions(steps, events);
  return (
    <Panel
      title="Conversion funnel"
      empty={!events.length || !steps.length}
      {...state}
    >
      <table
        aria-label="Conversion by step"
        style={{
          width: "100%",
          tableLayout: "fixed",
          textAlign: "right",
          borderCollapse: "collapse",
        }}
      >
        <thead>
          <tr>
            <th scope="col" style={{ textAlign: "left" }}>
              Stage
            </th>
            <th scope="col">Users</th>
            <th scope="col">Step</th>
            <th scope="col">Overall</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} style={{ borderTop: rule }}>
              <th scope="row" style={{ textAlign: "left", padding: "12px 0" }}>
                {r.name}
                <span
                  aria-hidden
                  style={{
                    display: "block",
                    height: 5,
                    background: accent,
                    width: (r.total ?? 0) + "%",
                    borderRadius: 4,
                  }}
                />
              </th>
              <td>{r.count}</td>
              <td>{amount(r.step, "%")}</td>
              <td>{amount(r.total, "%")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
