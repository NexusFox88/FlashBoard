"use client";
import { Panel, amount, rule, type Feedback } from "./fb-panel";
type Event = { user: string; kind: "signup" | "active"; at: string };
const week = 7 * 86400000;
const monday = (ms: number) =>
  Math.floor((ms + 3 * 86400000) / week) * week - 3 * 86400000;
export function retention(events: readonly Event[], cutoff: string) {
  const until = Date.parse(cutoff);
  const people = new Map<string, number>(),
    active = new Map<string, Set<number>>();
  for (const e of events) {
    const at = Date.parse(e.at);
    if (!e.user || !(at < until)) continue;
    const start = monday(at);
    if (e.kind === "signup")
      people.set(e.user, Math.min(people.get(e.user) ?? Infinity, start));
    else {
      const seen = active.get(e.user) ?? new Set<number>();
      seen.add(start);
      active.set(e.user, seen);
    }
  }
  const groups = new Map<number, { users: number; retained: number }>();
  for (const [user, start] of people) {
    const group = groups.get(start) ?? { users: 0, retained: 0 };
    group.users++;
    if (active.get(user)?.has(start + week)) group.retained++;
    groups.set(start, group);
  }
  return [...groups]
    .sort(([a], [b]) => a - b)
    .map(([start, g]) => ({
      start: new Date(start).toISOString().slice(0, 10),
      users: g.users,
      retained: start + 2 * week <= until ? g.retained : null,
    }));
}
export function Cohort({
  events,
  cutoff,
  ...state
}: Feedback & { events: readonly Event[]; cutoff: string }) {
  const rows = retention(events, cutoff);
  return (
    <Panel title="Week 1 retention" empty={!rows.length} {...state}>
      <table
        aria-label="Retention by signup week"
        style={{
          width: "100%",
          textAlign: "right",
          borderCollapse: "collapse",
        }}
      >
        <thead>
          <tr>
            <th scope="col" style={{ textAlign: "left" }}>
              Week (UTC)
            </th>
            <th scope="col">Users</th>
            <th scope="col">Returned</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.start} style={{ borderTop: rule }}>
              <th scope="row" style={{ textAlign: "left", padding: "12px 0" }}>
                {r.start}
              </th>
              <td>{r.users}</td>
              <td>
                {r.retained === null
                  ? "Pending"
                  : r.retained +
                    " · " +
                    amount((100 * r.retained) / r.users, "%")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
