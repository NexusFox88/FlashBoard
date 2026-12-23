"use client";
import React, { useState } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import { ChartContainer, ChartTooltipContent } from "./ui/chart";
import { Card, CardHeader, CardTitle, CardContent } from "./ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
const usd = (n) => "$" + n.toLocaleString("en-US");
const config = {
  US: { label: "United States", color: "#165cc9" },
  GB: { label: "United Kingdom", color: "#29b3a0" },
};
function Choice({ value, items, change, label }) {
  return (
    <div
      className="inline-flex border rounded-lg p-1 bg-white text-sm"
      role="group"
      aria-label={label}
    >
      {items.map((i) => (
        <button
          className="px-3 py-1 rounded-md"
          key={i}
          onClick={() => change(i)}
          aria-pressed={value === i}
        >
          {i}
        </button>
      ))}
    </div>
  );
}
export function Report({ data }) {
  const [view, setView] = useState("Chart"),
    [market, setMarket] = useState("All");
  const keys = market === "All" ? ["US", "GB"] : [market];
  const rows = months.map((month, i) => ({
    month,
    ...Object.fromEntries(
      data.rows
        .filter((r) => r.month === i + 1)
        .map((r) => [r.country, r.revenue]),
    ),
  }));
  const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
  return (
    <Card data-testid="report" className="gap-7">
      <CardHeader>
        <div className="flex flex-wrap justify-between gap-4 items-start">
          <div>
            <p className="text-sm text-slate-600">
              {data.tenant === "acme" ? "Acme" : "Beta"} · January – June
            </p>
            <CardTitle className="text-4xl font-semibold tracking-tight mt-2">
              <output>{usd(keys.reduce((n, k) => n + sum(k), 0))}</output>
            </CardTitle>
          </div>
          <Choice
            label="Display"
            value={view}
            items={["Chart", "Table"]}
            change={setView}
          />
        </div>
      </CardHeader>
      <CardContent>
        {view === "Chart" ? (
          <ChartContainer className="h-64 w-full" config={config}>
            <BarChart data={rows} barCategoryGap="20%" accessibilityLayer>
              <CartesianGrid vertical={false} strokeDasharray="3 4" />
              <XAxis
                dataKey="month"
                axisLine={false}
                tickLine={false}
                interval={0}
              />
              <YAxis
                width={44}
                tickFormatter={usd}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: "#e7eff5" }}
                content={<ChartTooltipContent />}
              />
              {keys.map((k) => (
                <Bar
                  key={k}
                  dataKey={k}
                  fill={"var(--color-" + k + ")"}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ChartContainer>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                {keys.map((k) => (
                  <TableHead key={k} className="text-right">
                    {k}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.month}>
                  <TableCell>{r.month}</TableCell>
                  {keys.map((k) => (
                    <TableCell className="text-right" key={k}>
                      {usd(r[k])}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <div className="flex flex-wrap gap-4 justify-between items-center border-t pt-5 mt-5">
          <div className="flex flex-wrap gap-4 text-sm">
            {keys.map((k) => (
              <span key={k}>
                <i
                  className="inline-block w-2 h-2 rounded-full mr-2"
                  style={{ background: config[k].color }}
                />
                {k} {usd(sum(k))}
              </span>
            ))}
          </div>
          <Choice
            label="Market"
            value={market}
            items={["All", "US", "GB"]}
            change={setMarket}
          />
        </div>
      </CardContent>
    </Card>
  );
}
