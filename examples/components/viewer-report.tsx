"use client";
import { useEffect, useState } from "react";
import {
  createViewerClient,
  type ViewerClient,
} from "@flash_board/client/viewer";
import { RevenueCard } from "./revenue-card";
import { DimensionFilter } from "./dimension-filter";
import { Breakdown } from "./breakdown";
import { SalesAnalytics } from "./sales-analytics";

// Mount only after the backend checks membership. Replace the entire session
// object on rotation and unmount this report on logout.
type Session = {
  baseUrl: string;
  token: string;
  dashboardId: string;
  viewId: string;
};

function number(value: unknown) {
  if (value === null) return null;
  if (
    (typeof value === "number" ||
      (typeof value === "string" && value.trim())) &&
    Number.isFinite(Number(value))
  )
    return Number(value);
  throw Error("Expected numeric revenue");
}

async function read(
  client: ViewerClient,
  session: Session,
  country: string | null,
  signal: AbortSignal,
) {
  const { dashboardId, viewId } = session;
  const query = {
    viewId,
    metrics: ["revenue"],
    ...(country
      ? { filters: [{ field: "country", op: "eq" as const, value: country }] }
      : {}),
  };
  const [total, markets] = await Promise.all([
    client.queryAnalytics(dashboardId, query, { signal }),
    client.queryAnalytics(
      dashboardId,
      { ...query, dimensions: ["country"] },
      { signal },
    ),
  ]);
  if (
    total.truncated !== false ||
    markets.truncated !== false ||
    total.rows.length !== 1
  )
    throw Error("Incomplete revenue");
  return {
    total: number(total.rows[0].revenue),
    rows: markets.rows.map((r) => {
      if (typeof r.country !== "string" || !r.country)
        throw Error("Missing country");
      return { name: r.country, value: number(r.revenue) };
    }),
  };
}
type Result = Awaited<ReturnType<typeof read>>;
export function ViewerReport({ session }: { session: Session }) {
  const [selection, select] = useState<{
    session: Session;
    country: string | null;
    options: string[];
  }>();
  const country = selection?.session === session ? selection.country : null;
  const [response, set] = useState<{
    session: Session;
    country: string | null;
    data?: Result;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    set(undefined);
    read(
      createViewerClient({ baseUrl: session.baseUrl, token: session.token }),
      session,
      country,
      signal,
    ).then(
      (data) => {
        if (!signal.aborted) set({ session, country, data });
      },
      () => {
        if (!signal.aborted) {
          set({ session, country });
          controller.abort();
        }
      },
    );
    return () => controller.abort();
  }, [session, country]);
  if (response?.session !== session || response.country !== country)
    return <p role="status">Loading revenue…</p>;
  if (!response.data)
    return (
      <p role="alert">
        Revenue unavailable. Check your access and sign in again.
      </p>
    );
  const { total, rows } = response.data;
  const options =
    country && selection ? selection.options : rows.map((row) => row.name);
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <DimensionFilter
        label="Country"
        value={country}
        options={options}
        onChange={(next) => select({ session, country: next, options })}
      />
      <RevenueCard value={total} period={country ?? "All markets"} />
      <Breakdown rows={rows} unit="$" title="Revenue by market" />
      {/* The sample grant excludes order counts. Never infer them from grouped rows. */}
      <SalesAnalytics summary={{ total, count: null }} />
    </div>
  );
}
