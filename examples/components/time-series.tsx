"use client";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  XAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { Panel, amount, accent, type Feedback, type Point } from "./fb-panel";
export function TimeSeries({
  rows,
  title,
  unit,
  ...state
}: Feedback & { rows: readonly Point[]; title: string; unit?: string }) {
  return (
    <Panel title={title} empty={!rows.length} {...state}>
      <div aria-hidden="true" style={{ height: 200, minWidth: 0 }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={[...rows]}
            accessibilityLayer={false}
            margin={{ left: 16, right: 16, top: 12 }}
          >
            <CartesianGrid
              vertical={false}
              stroke="currentColor"
              opacity={0.13}
              strokeDasharray="3 5"
            />
            <XAxis
              dataKey="name"
              tickLine={false}
              axisLine={false}
              stroke="currentColor"
              fontSize={12}
              minTickGap={14}
            />
            <Tooltip
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <span
                    style={{
                      background: "Canvas",
                      color: "CanvasText",
                      padding: 8,
                    }}
                  >
                    {label} · {amount(Number(payload[0].value), unit)}
                  </span>
                ) : null
              }
            />
            <Area
              dataKey="value"
              name={title}
              type="linear"
              stroke={accent}
              fill={accent}
              fillOpacity={0.11}
              strokeWidth={2.5}
              dot={{ r: 3 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <details>
        <summary style={{ cursor: "pointer" }}>View data table</summary>
        <table style={{ width: "100%" }}>
          <caption>{title}</caption>
          <thead>
            <tr>
              <th scope="col">Period</th>
              <th scope="col">Value</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <th scope="row">{r.name}</th>
                <td>{amount(r.value, unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Panel>
  );
}
