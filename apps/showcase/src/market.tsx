import React, { useState } from "react";
import { orders } from "./sample";
const markets = ["US", "UK", "DE", "JP"];
const colors = ["#074fac", "#3284e7", "#06a7a9", "#a8e1dc"];
export function Market() {
  const [filter, setFilter] = useState("All");
  const rows = orders.filter((r) => filter === "All" || r.country === filter);
  const total = rows.reduce((a, r) => a + r.revenue, 0);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
  return (
    <aside className="market" aria-label="Sample revenue by market">
      <div className="period">
        <span>Revenue · USD</span>
        <span>Jan – Jun 2026</span>
      </div>
      <strong aria-live="polite">${total.toLocaleString("en-US")}</strong>
      <div className="plot">
        {months.map((m, i) => (
          <div key={m}>
            <div>
              {rows
                .filter((r) => Number(r.month.slice(-2)) === i + 1)
                .map((r) => (
                  <span
                    title={r.country + " $" + r.revenue.toLocaleString("en-US")}
                    key={r.country}
                    style={{
                      background: colors[markets.indexOf(r.country)],
                      height: r.revenue / 620 + "%",
                    }}
                  />
                ))}
            </div>
            {m}
          </div>
        ))}
      </div>
      <div className="markets">
        {["All", ...markets].map((m, i) => (
          <button
            key={m}
            aria-pressed={filter === m}
            onClick={() => setFilter(m)}
          >
            {i > 0 && <i style={{ background: colors[i - 1] }} />}
            {m}
          </button>
        ))}
        <span>Sample data</span>
      </div>
    </aside>
  );
}
