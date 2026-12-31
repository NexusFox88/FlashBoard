"use client";
import { useEffect, useState } from "react";
import { ResultChart } from "@flash_board/react/chart";
import type { Filter, DashboardResult } from "./index.js";

export type DashboardProps = {
  endpoint: string;
  viewerKey: string;
  title?: string;
  filters?: Filter[];
  refreshMs?: number;
};
export function Dashboard(props: DashboardProps) {
  if (!props.viewerKey) return null;
  return (
    <View
      key={JSON.stringify([props.endpoint, props.viewerKey, props.filters])}
      {...props}
    />
  );
}
function View({
  endpoint,
  title = "Dashboard",
  filters = [],
  refreshMs = 60000,
}: DashboardProps) {
  const [selection, pick] = useState<Filter[]>([]);
  const [version, refresh] = useState(0);
  const [data, show] = useState<DashboardResult>();
  const [error, fail] = useState("");
  const payload = JSON.stringify({ filters: [...filters, ...selection] });
  function reload() {
    show(undefined);
    fail("");
    refresh((n) => n + 1);
  }
  useEffect(() => {
    const controller = new AbortController();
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
          show(result);
          if (refreshMs > 0)
            timer = setTimeout(
              () => refresh((n) => n + 1),
              Math.max(5000, refreshMs),
            );
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          show(undefined);
          fail(
            e instanceof Error && e.message === "access"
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
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [endpoint, payload, version, refreshMs]);
  return (
    <section className="fb-inline" aria-label={title}>
      <div className="fb-inline-tools">
        <h2>{title}</h2>
        {selection.map((f) => (
          <button
            key={f.field}
            type="button"
            aria-label={"Remove " + f.field + " filter"}
            onClick={() => {
              pick(selection.filter((s) => s.field !== f.field));
              reload();
            }}
          >
            {f.field} · {String(f.value)} ×
          </button>
        ))}
        <button type="button" onClick={reload}>
          Refresh
        </button>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Loading report…</p>
      ) : (
        <div className="fb-inline-grid">
          {data.charts.map(({ id, selectable, data: rows, ...chart }) => (
            <div
              key={id}
              className={
                chart.type === "metric" ? "fb-inline-value" : "fb-inline-plot"
              }
            >
              <ResultChart
                {...chart}
                data={rows}
                onSelect={
                  selectable
                    ? (field, value) => {
                        if (
                          field !== chart.x ||
                          !["number", "string", "boolean"].includes(
                            typeof value,
                          )
                        )
                          return;
                        pick([
                          ...selection.filter((f) => f.field !== field),
                          {
                            field,
                            op: "eq",
                            value: value as string | number | boolean,
                          },
                        ]);
                        reload();
                      }
                    : undefined
                }
              />
              {rows.truncated && (
                <small>Showing the first {rows.rowCount} rows.</small>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
