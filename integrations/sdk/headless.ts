"use client";
import { useEffect, useRef, useState } from "react";
import type { Filter, Panel, DashboardResult } from "./index.js";

const viewerEvent = "flashboard:viewer-change";
type Identity = string | number;
/** An opaque UI reset key. Never a credential or a source of server authorization. */
export function analyticsViewerKey(
  viewer:
    | {
        userId: Identity;
        workspaceId: Identity;
        permissionVersion: Identity;
      }
    | null
    | undefined,
) {
  if (!viewer) return "";
  const parts = [viewer.userId, viewer.workspaceId, viewer.permissionVersion];
  return parts.every((p) =>
    typeof p === "string" ? !!p.trim() : Number.isSafeInteger(p),
  )
    ? JSON.stringify(parts)
    : "";
}

/** Call after the host commits a session change. No identity is sent across tabs. */
export function notifyViewerChange() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(viewerEvent));
  const channel = viewerChannel();
  channel?.postMessage("reset");
  channel?.close();
}
function viewerChannel() {
  try {
    return new window.BroadcastChannel(viewerEvent);
  } catch {
    return undefined;
  }
}

type Value = string | number | boolean;
export type AnalyticsOptions = {
  endpoint: string;
  viewerKey: string;
  chartId?: string;
  filters?: Filter[];
  refreshMs?: number;
};
function selected(selection: Filter[], field: string, value: Value) {
  return [
    ...selection.filter((f) => f.field !== field),
    { field, op: "eq" as const, value },
  ];
}

/** Filters only data the caller is already authorized to see. No network requests. */
export function useLocalAnalytics<R extends object>(
  rows: readonly R[],
  viewerKey: string,
  rowsViewerKey = viewerKey,
) {
  if (!viewerKey?.trim() || rowsViewerKey !== viewerKey) viewerKey = "";
  const [state, set] = useState<{ key: string; selection: Filter[] }>({
    key: viewerKey,
    selection: [],
  });
  if (state.key !== viewerKey) set({ key: viewerKey, selection: [] });
  const selection = state.key === viewerKey ? state.selection : [];
  return {
    rows: viewerKey
      ? rows.filter((row) =>
          selection.every(
            (f) =>
              Object.hasOwn(row, f.field) &&
              row[f.field as keyof R] === f.value,
          ),
        )
      : [],
    selection,
    select: (field: Extract<keyof R, string>, value: Value) =>
      set({ key: viewerKey, selection: selected(selection, field, value) }),
    clear: (field?: string) =>
      set({
        key: viewerKey,
        selection: field ? selection.filter((f) => f.field !== field) : [],
      }),
  };
}

export function useAnalytics({
  endpoint,
  viewerKey,
  chartId,
  filters = [],
  refreshMs = 60000,
}: AnalyticsOptions) {
  if (!viewerKey?.trim()) viewerKey = "";
  const active = useRef<AbortController | null>(null);
  const [selection, pick] = useState<Filter[]>([]);
  const [version, refresh] = useState(0);
  const [data, show] = useState<DashboardResult>();
  const [error, fail] = useState("");
  const [page, navigate] = useState<{ chartId: string; index: number }>();
  const [pending, wait] = useState(false);
  const [drill, inspect] = useState<{ chartId: string; index: number }>();
  // Reset during render so the host can never paint the previous viewer's result.
  const key = JSON.stringify([endpoint, viewerKey, chartId, filters]);
  const [previous, remember] = useState(key);
  if (key !== previous) {
    remember(key);
    show(undefined);
    fail("");
    wait(false);
    pick([]);
    navigate(undefined);
    inspect(undefined);
  }
  const payload = JSON.stringify({
    filters: [...filters, ...selection],
    ...(drill ? { drill } : page ? { page } : { chartId }),
  });
  function reload() {
    navigate(undefined);
    show(undefined);
    fail("");
    refresh((n) => n + 1);
  }
  useEffect(() => {
    function invalidate() {
      active.current?.abort();
      pick([]);
      inspect(undefined);
      reload();
    }
    const channel = viewerChannel();
    if (channel)
      channel.onmessage = (e) => {
        if (e.data === "reset") invalidate();
      };
    const restored = (e: PageTransitionEvent) => {
      if (e.persisted) invalidate();
    };
    window.addEventListener(viewerEvent, invalidate);
    window.addEventListener("pageshow", restored);
    return () => {
      channel?.close();
      window.removeEventListener(viewerEvent, invalidate);
      window.removeEventListener("pageshow", restored);
    };
  }, []);
  useEffect(() => {
    // Resetting the request after denial must not start a second fetch.
    if (error || !viewerKey || !endpoint) return;
    const controller = new AbortController();
    active.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          redirect: "manual",
          headers: { "Content-Type": "application/json" },
          body: payload,
          signal: controller.signal,
        });
        if (!response.ok)
          throw new Error(
            response.type === "opaqueredirect" ||
            response.status === 401 ||
            response.status === 403
              ? "access"
              : "error",
          );
        const result = (await response.json()) as DashboardResult;
        if (!controller.signal.aborted) {
          if (drill) {
            const panel = result.charts[0];
            if (
              !panel?.records ||
              panel.id !== drill.chartId ||
              panel.page?.index !== drill.index
            )
              throw Error("drill");
            show(result);
          } else if (page) {
            const panel = result.charts[0];
            if (panel?.id !== page.chartId || panel.page?.index !== page.index)
              throw Error("page");
            show(
              (current) =>
                current && {
                  charts: current.charts.map((c) =>
                    c.id === panel.id ? panel : c,
                  ),
                },
            );
          } else {
            if (
              chartId &&
              (result.charts.length !== 1 || result.charts[0].id !== chartId)
            )
              throw Error("chart");
            show(result);
          }
          wait(false);
          if (refreshMs > 0)
            timer = setTimeout(reload, Math.max(5000, refreshMs));
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          wait(false);
          show(undefined);
          const denied = e instanceof Error && e.message === "access";
          if (denied) {
            pick([]);
            navigate(undefined);
            inspect(undefined);
          }
          fail(
            denied
              ? "Access denied. Check your workspace or sign in again."
              : "Could not load the report.",
          );
        }
      }
    }
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.abort();
      if (active.current === controller) active.current = null;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [
    key,
    viewerKey,
    endpoint,
    payload,
    page,
    drill,
    chartId,
    version,
    refreshMs,
    error,
  ]);

  function select(field: string, value: Value) {
    if (!data?.charts.some((c) => c.x === field && c.selectable)) return;
    pick(selected(selection, field, value));
    inspect(undefined);
    reload();
  }
  function clear(field?: string) {
    pick(field ? selection.filter((f) => f.field !== field) : []);
    inspect(undefined);
    reload();
  }
  function records(id: string) {
    if (!data?.charts.some((c) => c.id === id && c.canDrill)) return;
    inspect({ chartId: id, index: 0 });
    reload();
  }
  function back() {
    inspect(undefined);
    reload();
  }
  function move(id: string, index: number) {
    if (!Number.isSafeInteger(index) || index < 0 || pending) return;
    const chart = data?.charts.find((c) => c.id === id);
    if (!chart?.page || index === chart.page.index) return;
    wait(true);
    if (chart.records) inspect({ chartId: id, index });
    else navigate({ chartId: id, index });
  }
  const current = viewerKey && endpoint && key === previous ? data : undefined;
  return {
    data: current,
    charts: current?.charts ?? [],
    rows: current?.charts[0]?.data.rows ?? [],
    selection,
    drill,
    error,
    pending,
    loading: !!viewerKey && !!endpoint && !error && (!current || pending),
    select,
    clear,
    records,
    back,
    move,
    refresh: reload,
  };
}
