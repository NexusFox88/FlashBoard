"use client";
import type { ReactNode, CSSProperties } from "react";

export type Feedback = {
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
};
export type Point = { name: string; value: number | null };
export const accent = "var(--fb-accent, light-dark(#105cca,#89baff))";
export const rule =
  "1px solid color-mix(in srgb,currentColor 17%, transparent)";
export const action: CSSProperties = {
  color: "inherit",
  background: "transparent",
  border: rule,
  borderRadius: 7,
  padding: "8px 12px",
  font: "inherit",
  cursor: "pointer",
  minHeight: 36,
  maxWidth: "100%",
};
export const grid: CSSProperties = {
  display: "grid",
  gap: 12,
  gridTemplateColumns: "repeat(auto-fit,minmax(min(136px,100%),1fr))",
};
export function amount(value: number | null, unit = "") {
  if (value == null || !Number.isFinite(value)) return "—";
  if (unit === "$" && value > 0 && value < 0.01) return "<$0.01";
  const n = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(
    value,
  );
  return unit === "$"
    ? "$" + n
    : unit === "%"
      ? n + "%"
      : n + (unit ? " " + unit : "");
}
export function Panel({
  title,
  empty,
  children,
  loading,
  error,
  onRetry,
}: Feedback & { title: string; empty?: boolean; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      style={{
        fontFamily: "inherit",
        color: "inherit",
        background: "transparent",
        boxSizing: "border-box",
        border: rule,
        borderRadius: 14,
        padding: "clamp(16px, 4%, 26px)",
        fontVariantNumeric: "tabular-nums",
        minWidth: 0,
        overflowWrap: "anywhere",
        textAlign: "left",
        lineHeight: 1.5,
        fontSize: 14,
      }}
    >
      <strong
        style={{
          display: "block",
          fontWeight: 600,
          marginBottom: 16,
          fontSize: 16,
        }}
      >
        {title}
      </strong>
      {loading ? (
        <div role="status">Loading…</div>
      ) : error ? (
        <div role="alert">
          {error}{" "}
          {onRetry && (
            <button type="button" style={action} onClick={onRetry}>
              Retry
            </button>
          )}
        </div>
      ) : empty ? (
        <div role="status">No data available.</div>
      ) : (
        children
      )}
    </section>
  );
}
export function Value({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        fontSize: "clamp(24px, 3.5vw, 36px)",
        fontWeight: 600,
        letterSpacing: "-0.035em",
        lineHeight: 1.22,
      }}
    >
      {children}
    </div>
  );
}
export function Bars({
  rows,
  unit = "",
  title,
}: {
  rows: readonly Point[];
  unit?: string;
  title: string;
}) {
  const peak = Math.max(0, ...rows.map((r) => Math.abs(r.value ?? 0)));
  return (
    <table
      aria-label={title}
      style={{
        width: "100%",
        font: "inherit",
        tableLayout: "fixed",
        borderCollapse: "collapse",
      }}
    >
      <thead>
        <tr>
          <th scope="col" style={{ textAlign: "left", fontWeight: 500 }}>
            Group
          </th>
          <th scope="col" style={{ textAlign: "right", fontWeight: 500 }}>
            Value
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            <th
              scope="row"
              style={{
                textAlign: "left",
                padding: "12px 0",
                fontWeight: 500,
                borderTop: rule,
              }}
            >
              {r.name}
            </th>
            <td
              style={{ textAlign: "right", padding: "12px 0", borderTop: rule }}
            >
              {amount(r.value, unit)}
              <span
                aria-hidden
                style={{
                  display: "block",
                  marginTop: 5,
                  borderRadius: 4,
                  background: "color-mix(in srgb,currentColor 9%,transparent)",
                }}
              >
                <span
                  style={{
                    display: "block",
                    background: accent,
                    borderRadius: 4,
                    height: 6,
                    width:
                      (peak ? (Math.abs(r.value ?? 0) * 100) / peak : 0) + "%",
                    marginLeft: "auto",
                  }}
                />
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
