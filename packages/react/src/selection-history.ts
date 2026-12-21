import { useMemo, useState } from "react";
import type { DateFilterValues, ChartDrill } from "@flash_board/schema";

export type SelectionSnapshot = {
  values: Record<string, string>;
  dates: DateFilterValues;
  drills?: Record<string, ChartDrill>;
};
type Entry = { snapshot: SelectionSnapshot; label: string };
type History = { key: string; entries: Entry[]; index: number; group?: string };
const empty = (): SelectionSnapshot => ({ values: {}, dates: {} });
const initial = (key: string, snapshot = empty()): History => ({
  key,
  entries: [{ snapshot, label: "Initial view" }],
  index: 0,
});
const same = (a: SelectionSnapshot, b: SelectionSnapshot) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Bounded, component-local viewer history. It contains no query results or credentials. */
export function useSelectionHistory(key: string, start?: SelectionSnapshot) {
  const reset = useMemo(() => initial(key, start), [key, start]);
  const [stored, setStored] = useState(reset);
  // Discard the old definition immediately, including an A → B → A switch
  // with no interactions in B. A derived fallback alone would resurrect A.
  if (stored.key !== key) setStored(reset);
  const history = stored.key === key ? stored : reset;
  const commit = (
    update: (previous: SelectionSnapshot) => SelectionSnapshot,
    label: string,
    group?: string,
  ) => {
    setStored((old) => {
      const current = old.key === key ? old : reset;
      const previous = current.entries[current.index].snapshot;
      const next = update(previous);
      const snapshot = {
        ...(next.drills && Object.keys(next.drills).length
          ? {
              drills:
                JSON.stringify(next.drills) === JSON.stringify(previous.drills)
                  ? previous.drills
                  : next.drills,
            }
          : {}),
        values:
          JSON.stringify(next.values) === JSON.stringify(previous.values)
            ? previous.values
            : next.values,
        dates:
          JSON.stringify(next.dates) === JSON.stringify(previous.dates)
            ? previous.dates
            : next.dates,
      };
      if (same(snapshot, current.entries[current.index].snapshot))
        return current;
      const entries = current.entries.slice(0, current.index + 1);
      const entry = { snapshot, label };
      if (group && current.group === group && current.index > 0)
        entries[entries.length - 1] = entry;
      else entries.push(entry);
      // Keep the initial view, plus the most recent 50 changes.
      if (entries.length > 51) entries.splice(1, entries.length - 51);
      if (
        entries.length > 1 &&
        same(entries.at(-1)!.snapshot, entries.at(-2)!.snapshot)
      )
        entries.pop();
      return { key, entries, index: entries.length - 1, group };
    });
  };
  const go = (index: number) =>
    setStored((old) => {
      const current = old.key === key ? old : reset;
      if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= current.entries.length
      )
        return current;
      return { ...current, index, group: undefined };
    });
  const endGroup = () =>
    setStored((old) =>
      old.key === key && old.group ? { ...old, group: undefined } : old,
    );
  return {
    snapshot: history.entries[history.index].snapshot,
    entries: history.entries,
    index: history.index,
    commit,
    go,
    endGroup,
    reset: () => commit(empty, "Reset all filters"),
  };
}
