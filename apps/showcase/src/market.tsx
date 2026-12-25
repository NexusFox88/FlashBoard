import React, { useState } from "react";
import { orders, identifiers, ranges } from "./sample";
import { Icon } from "./graphics";

const names = ["United States", "United Kingdom", "Germany", "Japan"];
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
const usd = (amount: number) => "$" + amount.toLocaleString("en-US");
const sum = (values: number[]) => values.reduce((total, n) => total + n, 0);

// Split the synthetic monthly totals into four date ranges. Round cumulative
// amounts so the exported series agrees with the iframe down to the dollar.
const series = identifiers.map((country, index) =>
  orders
    .filter((o) => o.country === country)
    .flatMap(({ month, revenue }, m) => {
      const weights = [
        [20, 29, 22, 29],
        [28, 22, 17, 33],
        [24, 33, 24, 19],
        [16, 25, 31, 28],
        [29, 22, 31, 18],
        [18, 24, 32, 26],
      ][m].map(
        (base, j) =>
          base + Math.round(6 * Math.sin(index * 1.97 + m * 3 + j * 4.57)),
      );
      let allocated = 0,
        cumulative = 0;
      return weights.map((weight, j) => {
        cumulative += weight;
        const next = Math.round((revenue * cumulative) / sum(weights));
        const value = next - allocated;
        allocated = next;
        return {
          month,
          firstDay: 1 + j * 7,
          lastDay: j === 3 ? [31, 28, 31, 30, 31, 30][m] : (j + 1) * 7,
          value,
        };
      });
    }),
);

function curve(values: number[], limit: number) {
  const y = (v: number) => +(100 - (100 * v) / limit).toFixed(2);
  const step = 600 / (values.length - 1);
  return values.reduce((d, v, i) => {
    if (!i) return "M0 " + y(v);
    const mid = +((i - 0.5) * step).toFixed(2);
    return (
      d +
      " C" +
      mid +
      " " +
      y(values[i - 1]) +
      " " +
      mid +
      " " +
      y(v) +
      " " +
      (i * step).toFixed(2) +
      " " +
      y(v)
    );
  }, "");
}
function Flag({ country }: { country: string }) {
  return (
    <svg className="flag" viewBox="0 0 30 20" aria-hidden="true">
      <rect width="30" height="20" fill="white" />
      {country === "DE" ? (
        <>
          <path fill="#232329" d="M0 0h30v7H0z" />
          <path fill="#e63534" d="M0 7h30v7H0z" />
          <path fill="#ffbf26" d="M0 14h30v6H0z" />
        </>
      ) : country === "JP" ? (
        <circle cx="15" cy="10" r="6" fill="#c21740" />
      ) : country === "UK" ? (
        <>
          <rect width="30" height="20" fill="#183c8c" />
          {[
            ["white", 5],
            ["#d92940", 2],
          ].map(([stroke, width]) => (
            <path
              key={stroke}
              d="m0 0 30 20M0 20 30 0"
              stroke={String(stroke)}
              strokeWidth={width}
            />
          ))}
          <path d="M0 10h30M15 0v20" stroke="white" strokeWidth="7" />
          <path d="M0 10h30M15 0v20" stroke="#dc2436" strokeWidth="4" />
        </>
      ) : (
        <>
          <path
            stroke="#d7344c"
            strokeWidth="1.6"
            d="M0 .8h30M0 3.87h30M0 6.94h30M0 10h30M0 13.07h30M0 16.14h30M0 19.2h30"
          />
          <path fill="#224586" d="M0 0h14v11H0z" />
          <path
            stroke="white"
            strokeDasharray="1 2"
            d="M1 2h13M1 5h13M1 8h13"
          />
        </>
      )}
    </svg>
  );
}
export function Market({
  open,
  selected,
  select,
  range,
  change,
}: {
  open: () => void;
  selected: number;
  select: (i: number) => void;
  range: number;
  change: (r: number) => void;
}) {
  const [point, inspect] = useState<number | null>(null);
  const start = range === 2 ? 12 : 0,
    end = range === 1 ? 12 : 24;
  const visible = series.map((m) => m.slice(start, end));
  // Six months use half-month bars. Keep the original periods for CSV
  // and for the more detailed quarter view.
  const stride = range === 0 ? 2 : 1;
  const dates = visible[0].filter((_, i) => i % stride === 0);
  const entries = visible
    .map((periods, index) => {
      const values = dates.map((_, j) => {
        const i = j * stride;
        return stride === 2
          ? periods[i].value + periods[i + 1].value
          : periods[i].value;
      });
      return { index, values, total: sum(values) };
    })
    .sort((a, b) => b.total - a.total);
  const active = entries.filter((e) => selected === -1 || selected === e.index);
  const totals = dates.map((_, j) => sum(active.map((e) => e.values[j])));
  const perMonth = 4 / stride;
  const growth =
    100 * (sum(totals.slice(-perMonth)) / sum(totals.slice(0, perMonth)) - 1);
  const limit = Math.ceil(Math.max(...totals) / 4000) * 4000;
  const labels = months.slice(start / 4, end / 4);
  const csv =
    [
      "month,days,country,revenue_usd",
      ...visible[0].flatMap((date, i) =>
        active.map(({ index }) =>
          [
            date.month,
            date.firstDay + "–" + date.lastDay,
            identifiers[index],
            visible[index][i].value,
          ].join(","),
        ),
      ),
    ].join("\r\n") + "\r\n";
  const label = (i: number) => {
    const month = labels[Math.floor(i / perMonth)];
    const last = visible[0][(i + 1) * stride - 1];
    return month + " " + dates[i].firstDay + "–" + last.lastDay;
  };
  const colors = ["#1465e2", "#71aeff", "#16afa9", "#abe4df"];
  return (
    <aside className="market" aria-label="Sample revenue by market">
      <div className="board-bar">
        <div className="workspace">
          <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true">
            <rect width="24" height="24" rx="6" fill="#12304d" />
            <path d="M5 18V6h3l8 9V6h3v12h-3L8 9v9z" fill="white" />
          </svg>
          Northwind<span>Sales overview</span>
        </div>
        <div className="board-actions">
          <label>
            <Icon name="calendar" size={15} />
            {ranges[range]}
            <Icon name="chevron" size={13} />
            <select
              value={range}
              aria-label="Date range"
              onChange={(e) => {
                inspect(null);
                change(Number(e.target.value));
              }}
            >
              {ranges.map((r, i) => (
                <option key={r} value={i}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <a
            download="northwind-revenue.csv"
            href={"data:text/csv;charset=utf-8," + encodeURIComponent(csv)}
            aria-label="Export revenue CSV"
          >
            <Icon name="download" size={15} />
            <span>Export</span>
          </a>
          <button
            type="button"
            title="Explore full dashboard"
            aria-label="Explore full dashboard"
            onClick={open}
          >
            <Icon name="expand" />
          </button>
        </div>
      </div>
      <div className="board-content">
        <div className="revenue">
          <div className="metric-title">
            {selected < 0 ? "Total revenue" : names[selected] + " revenue"}
          </div>
          <div className="amount">
            <strong aria-live="polite">{usd(sum(totals))}</strong>
            <span title={labels.at(-1) + " vs " + labels[0]}>
              <Icon name="external" size={13} />
              {growth.toFixed(1)}%
            </span>
            <small>
              {labels.at(-1)} vs {labels[0]}
            </small>
          </div>
          <div className="graph">
            {[4, 3, 2, 1, 0].map((i) => (
              <div className="tick" key={i} style={{ bottom: i * 25 + "%" }}>
                <span>{i ? "$" + (limit * i) / 4000 + "k" : "$0"}</span>
              </div>
            ))}
            <svg
              className="bars"
              aria-hidden="true"
              viewBox={"0 0 " + dates.length * 24 + " 100"}
              preserveAspectRatio="none"
            >
              {totals.map((total, j) => {
                let top = total;
                return (
                  <g
                    key={range + "-" + selected + "-" + j}
                    opacity={point === null || point === j ? 1 : 0.55}
                  >
                    {active.map(({ index, values }) => {
                      const y = 100 - (top / limit) * 100;
                      top -= values[j];
                      return (
                        <rect
                          key={index}
                          x={j * 24 + 4.5}
                          width="15"
                          rx={index === active[0].index ? 1 : 0}
                          y={y}
                          height={Math.max(0, (values[j] / limit) * 100 - 0.25)}
                          fill={colors[index]}
                        />
                      );
                    })}
                  </g>
                );
              })}
            </svg>
            <input
              aria-label="Inspect revenue by date"
              type="range"
              min={0}
              max={dates.length - 1}
              value={point ?? 0}
              aria-valuetext={label(point ?? 0) + " " + usd(totals[point ?? 0])}
              onChange={(e) => inspect(Number(e.target.value))}
              onFocus={() => inspect((current) => current ?? 0)}
              onBlur={() => inspect(null)}
              onPointerMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                inspect(
                  Math.max(
                    0,
                    Math.min(
                      dates.length - 1,
                      Math.floor(
                        ((e.clientX - rect.left) / rect.width) * dates.length,
                      ),
                    ),
                  ),
                );
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === "mouse") inspect(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") inspect(null);
              }}
            />
            {point !== null && (
              <div
                className="cross"
                style={{ left: ((point + 0.5) / dates.length) * 100 + "%" }}
              >
                <div
                  className="tooltip"
                  style={{
                    [point < dates.length / 2 ? "left" : "right"]: "9px",
                  }}
                >
                  {label(point)}
                  <strong>{usd(totals[point])}</strong>
                  {active.length > 1 &&
                    active.map(({ index, values }) => (
                      <small key={index}>
                        <i
                          style={{
                            backgroundColor: colors[index],
                          }}
                        />
                        {identifiers[index]}
                        <span>{usd(values[point])}</span>
                      </small>
                    ))}
                </div>
              </div>
            )}
            <div className="axis">
              {labels.map((m) => (
                <span key={m}>{m}</span>
              ))}
            </div>
          </div>
        </div>
        <div className="breakdown">
          <div>
            <span className="metric-title">By market</span>
            <button aria-pressed={selected === -1} onClick={() => select(-1)}>
              All
            </button>
          </div>
          {entries.map(({ index, total, values }) => (
            <button
              key={index}
              aria-pressed={index === selected}
              aria-label={identifiers[index]}
              aria-description={names[index] + ", " + usd(total)}
              title={"Filter to " + names[index]}
              onClick={() => select(selected === index ? -1 : index)}
            >
              <Flag country={identifiers[index]} />
              <span>{names[index]}</span>
              <svg
                viewBox="0 0 600 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d={curve(values, Math.max(...values))}
                  stroke={["#185bce", "#3982dc", "#129592", "#359f9b"][index]}
                  fill="none"
                  strokeWidth="1.5"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              <b>{usd(total)}</b>
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
