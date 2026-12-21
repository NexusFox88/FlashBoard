import {
  viewerBookmarkSchema,
  applyDateFilters,
  chartDrillInputSchema,
  dashboardFilterBindings,
  dateFilterValueSchema,
  defaultDateFilterValue,
  validateDrillPath,
  type ChartDrill,
  type Dashboard,
  type DateFilterValues,
} from "@flash_board/schema";
import type { SelectionSnapshot } from "./selection-history.js";

import type { ViewerState } from "@flash_board/schema";
export type { ViewerState } from "@flash_board/schema";
export class StateFieldError extends Error {}
const fail = (path: string): never => {
  throw new StateFieldError(path);
};
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
function record(value: unknown, path: string): Record<string, unknown> {
  if (
    value === null ||
    typeof value !== "object" ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return fail(path);
  return value as Record<string, unknown>;
}
function put<T>(obj: Record<string, T>, key: string, value: T) {
  Object.defineProperty(obj, key, {
    value,
    configurable: true,
    writable: true,
    enumerable: true,
  });
}

/** Return only the selections that the issuer explicitly allowed across origins. */
export function readSelection(d: Dashboard, s: SelectionSnapshot): ViewerState {
  const exposed = new Set(d.permissions?.stateControls ?? []);
  const state: ViewerState = { version: 1, filters: {}, dates: {}, drills: {} };
  for (const f of d.filters ?? []) {
    if (!exposed.has(f.field)) continue;
    const raw = Object.hasOwn(s.values, f.field)
      ? s.values[f.field]
      : undefined;
    put(
      state.filters,
      f.field,
      raw === undefined ? null : f.type === "number" ? Number(raw) : raw,
    );
  }
  for (const f of d.dateFilters ?? []) {
    if (exposed.has(f.id))
      put(
        state.dates,
        f.id,
        Object.hasOwn(s.dates, f.id)
          ? s.dates[f.id]
          : defaultDateFilterValue(f),
      );
  }
  if (d.permissions?.statePaths) {
    for (const c of d.charts)
      if (c.drilldown)
        put(
          state.drills,
          c.id,
          s.drills && Object.hasOwn(s.drills, c.id) ? s.drills[c.id] : null,
        );
  }
  return structuredClone(state);
}

/** Build a complete next snapshot first. No history commits or queries on partial validation. */
export function applySelection(
  d: Dashboard,
  previous: SelectionSnapshot,
  payload: unknown,
): SelectionSnapshot {
  const patch = record(payload, "state");
  if (patch.version !== 1) fail("version");
  for (const key of Object.keys(patch))
    if (!["version", "filters", "dates", "drills"].includes(key)) fail(key);
  const values = { ...previous.values },
    dates = { ...previous.dates },
    drills = { ...previous.drills };
  const invalidated = new Set<string>();
  const entries = (key: string) =>
    Object.entries(Object.hasOwn(patch, key) ? record(patch[key], key) : {});
  for (const [key, value] of entries("filters")) {
    const path = "filters." + key;
    const f = d.filters?.find((f) => f.field === key) ?? fail(path);
    if (d.permissions && !d.permissions.filters) fail(path);
    if (
      value !== null &&
      (f.type === "number"
        ? typeof value !== "number" || !Number.isFinite(value)
        : typeof value !== "string" || value.length > 4096 || !value.trim())
    )
      fail(path);
    const next = value === null ? undefined : String(value);
    if (next === (Object.hasOwn(values, key) ? values[key] : undefined))
      continue;
    if (next === undefined) delete values[key];
    else put(values, key, next);
    for (const c of d.charts)
      if (
        dashboardFilterBindings(d, c.id).some(
          (binding) => binding.control.field === key,
        )
      )
        invalidated.add(c.id);
  }
  for (const [key, value] of entries("dates")) {
    const path = "dates." + key;
    const f = d.dateFilters?.find((f) => f.id === key) ?? fail(path);
    if (
      d.permissions &&
      !(f.comparison ? d.permissions.comparison : d.permissions.filters)
    )
      fail(path);
    const parsed = dateFilterValueSchema.safeParse(value);
    if (
      !parsed.success ||
      !!f.comparison !== (parsed.data?.kind === "comparison")
    )
      return fail(path);
    const fallback = defaultDateFilterValue(f);
    if (same(parsed.data, Object.hasOwn(dates, key) ? dates[key] : fallback))
      continue;
    if (same(parsed.data, fallback)) delete dates[key];
    else put(dates, key, parsed.data);
    for (const t of f.targets) invalidated.add(t.chartId);
  }
  for (const id of invalidated) delete drills[id];
  for (const [key, value] of entries("drills")) {
    const path = "drills." + key;
    const chart = d.charts.find((c) => c.id === key) ?? fail(path);
    if (!chart.drilldown || (d.permissions && !d.permissions.drill)) fail(path);
    if (value === null) {
      delete drills[key];
      continue;
    }
    const parsed = chartDrillInputSchema.safeParse(value);
    if (
      !parsed.success ||
      (parsed.data.details && d.permissions && !d.permissions.details)
    )
      return fail(path);

    try {
      const { stages } = validateDrillPath(
        chart,
        parsed.data,
        applyDateFilters(d, chart, dates),
      );
      for (const [i, v] of parsed.data.values.entries()) {
        if (
          stages[i]?.time &&
          v !== null &&
          (typeof v !== "string" || !Number.isFinite(Date.parse(v)))
        )
          fail(path);
      }
    } catch {
      return fail(path);
    }
    put(drills, key, parsed.data);
  }
  return { values, dates, ...(Object.keys(drills).length ? { drills } : {}) };
}

// The first query must use the complete saved selection or never start.
export function restoreSelection(
  d: Dashboard,
  input: unknown,
): SelectionSnapshot {
  const parsed = viewerBookmarkSchema.safeParse(input);
  if (!parsed.success) return fail("bookmark.format");
  const { dashboardId, fingerprint, state } = parsed.data;
  if (d.id !== dashboardId) fail("bookmark.dashboardId");
  if (!d.bookmarkFingerprint) fail("bookmark.permissions");
  if (fingerprint !== d.bookmarkFingerprint) fail("bookmark.fingerprint");
  const empty = { values: {}, dates: {} };
  const expected = readSelection(d, empty);
  for (const key of ["filters", "dates", "drills"] as const) {
    if (
      !same(Object.keys(state[key]).sort(), Object.keys(expected[key]).sort())
    )
      fail("bookmark." + key);
  }
  return applySelection(d, empty, state);
}
