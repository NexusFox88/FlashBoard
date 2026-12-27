import { version } from "../package.json";
import { site } from "./content";
const markets = [
  { name: "United States", value: 2600 },
  { name: "United Kingdom", value: 1400 },
  { name: "Germany", value: 920 },
];
const tasks = ["Rae", "Sam", "Rae", null].map((assignedTo, i) => ({
  assignedTo,
  createdAt: "2026-01-05",
  completedAt: i === 0 ? "2026-01-07" : null,
  importance: "normal",
  kanban: i === 0 ? "done" : "open",
}));
export const catalog = [
  [
    "result-switch",
    "Chart & table",
    "Charts",
    "Switch between bars and a data table without a second query.",
    "rows needs distinct names. Use metric for the value column and dimension for the group. Format raw USD with format if needed. Use View as table for exact values.",
    {
      rows: markets,
      label: "Revenue by market",
      metric: "USD",
      dimension: "Country",
    },
  ],
  [
    "task-analytics",
    "Task analytics",
    "Reports",
    "Explore workload, completions and estimated backlog.",
    "Pass one task snapshot per record. Weeks start Monday UTC. Current status cannot reconstruct reopening history. Select All for historical records. The local renderer includes data tables.",
    { tasks },
  ],
  [
    "revenue-card",
    "Revenue",
    "Metrics",
    "Show a single amount for a reporting period.",
    "value is already totaled in major currency units. Pass period as text and unit as a prefix ($) or suffix. The amount is readable text.",
    { value: 28460, period: "January 2026", unit: "$" },
  ],
  [
    "comparison-card",
    "Period change",
    "Metrics",
    "Compare two values with the same unit and scope.",
    "current and previous are totals. Percentage change uses a positive previous value. Missing or nonpositive baselines show Change unavailable. Both totals appear in text.",
    { label: "Net revenue", current: 28460, previous: 24000, unit: "$" },
  ],
  [
    "kpi-grid",
    "KPI grid",
    "Metrics",
    "Group independent measures with their own units.",
    "Each row is a named value. Supply rates as percentages (4.2 means 4.2%). A description list pairs each label with its value.",
    {
      rows: [
        { name: "Revenue", value: 28460, unit: "$" },
        { name: "Orders", value: 320 },
        { name: "Conversion", value: 4.2, unit: "%" },
      ],
    },
  ],
  [
    "time-series",
    "Time series",
    "Charts",
    "Plot ordered observations with gaps for missing values.",
    "Supply rows in display order. name labels the period and value uses one unit. Open View data table for keyboard access to all points.",
    {
      title: "Revenue by month",
      unit: "$",
      rows: [1320, 1830, 1580, 2520, 2100, 3650, 4100].map((value, i) => ({
        name: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul"][i],
        value,
      })),
    },
  ],
  [
    "breakdown",
    "Breakdown",
    "Charts",
    "Compare categories with proportional bars and exact values.",
    "One row per group in display order. Bar length represents magnitude. Signed values and units are always available in the table.",
    { title: "Revenue by market", unit: "$", rows: markets },
  ],
  [
    "date-range",
    "Date range",
    "Controls",
    "Apply a valid pair of dates in one update.",
    "start and end are inclusive calendar dates (YYYY-MM-DD). Use onApply to map them to your reporting timezone. Both date inputs have visible labels.",
    { start: "2026-01-01", end: "2026-01-31" },
  ],
  [
    "comparison-picker",
    "Comparison period",
    "Controls",
    "Let readers choose a baseline for comparison.",
    "value is none, period or year. onChange requests a new baseline. Your app defines the actual periods. Buttons expose their pressed state.",
    { value: "period" },
  ],
  [
    "dimension-filter",
    "Dimension filter",
    "Controls",
    "Filter by one authorized category or clear the selection.",
    "options are unique nonempty strings. value is a member or null for All. A native select calls onChange. Always enforce access upstream.",
    { label: "Market", options: ["US", "GB", "DE"], value: "US" },
  ],
  [
    "drilldown-drawer",
    "Drilldown",
    "Controls",
    "Inspect authorized details without leaving the report.",
    "Pass only permitted rows in one unit. Omit rows to disable access. The modal table traps focus and Escape returns to the trigger.",
    {
      label: "Orders · January",
      unit: "$",
      rows: [
        { name: "Order 031", value: 1600 },
        { name: "Order 032", value: 1400 },
        { name: "Order 033", value: 1000 },
      ],
    },
  ],
  [
    "metric-explanation",
    "Metric explanation",
    "Controls",
    "Reveal the definition behind a number.",
    "description is authorized plain text. Omit it to disable the disclosure. Press Enter to read the definition.",
    {
      label: "Net revenue",
      description:
        "Paid order amounts less issued refunds, in USD. Orders are grouped by payment date in UTC.",
    },
  ],
  [
    "csv-export",
    "CSV export",
    "Controls",
    "Request an export through your own permission check.",
    "Disabled until allowed and an asynchronous onExport are both supplied. The handler must request an authorized export. The component never reads rows. Status is announced.",
    { allowed: false },
  ],
  [
    "funnel",
    "Conversion funnel",
    "Reports",
    "Track distinct users through ordered events.",
    "Use unique steps and an event per user action in one window. ISO timestamps sort ascending, ties follow input order. Each person advances once per stage. The table shows conversion from the previous and first stages. Zero denominators show —.",
    {
      steps: ["Visit", "Signup", "Pay"],
      events: ["A0", "A1", "A2", "A2", "B0", "B1", "C0", "D2", "D0"].map(
        ([user, i], n) => ({
          user,
          step: ["Visit", "Signup", "Pay"][Number(i)],
          at: "2026-01-0" + (n + 1),
        }),
      ),
    },
  ],
  [
    "cohort",
    "Weekly retention",
    "Reports",
    "Distinguish incomplete weeks from zero retention.",
    "Supply all signup and active events before the exclusive cutoff. Group users by first signup week (Monday UTC). The table divides distinct users active in the next week by original users. Incomplete weeks stay pending.",
    {
      events: ["A", "B", "C", "A", "A"].map((user, i) => ({
        user,
        kind: i < 3 ? ("signup" as const) : ("active" as const),
        at: i < 2 ? "2026-01-05" : "2026-01-12",
      })),
      cutoff: "2026-01-19",
    },
  ],
  [
    "saas-overview",
    "Subscription revenue",
    "Reports",
    "Normalize current subscriptions into monthly revenue.",
    "One current snapshot per subscription id. Sum active monthly USD prices and one twelfth of annual USD prices. Text includes the active count.",
    {
      subscriptions: [
        { id: "a", price: 30, interval: "month", active: true },
        { id: "b", price: 120, interval: "year", active: true },
        { id: "c", price: 25, interval: "month", active: false },
      ],
    },
  ],
  [
    "sales-analytics",
    "Order revenue",
    "Reports",
    "Read gross revenue and average order size together.",
    "Pass unique orders in USD or one server summary with total and count. Never pass grouped rows as orders. Revenue, count and average are text. A zero count has no average.",
    {
      orders: [
        { id: "a", amount: 1600 },
        { id: "b", amount: 1400 },
        { id: "c", amount: 1000 },
      ],
    },
  ],
  [
    "customer-activity",
    "Customer activity",
    "Reports",
    "See tasks active per owner over seven days.",
    "Pass one snapshot per task plus now in Unix milliseconds. The table counts tasks active within seven UTC days including today. Deleted and future tasks are excluded. Invalid timestamps are reported.",
    { tasks, now: Date.parse("2026-01-09") },
  ],
  [
    "usage-analytics",
    "Metered usage",
    "Reports",
    "Count units once per request, even on retries.",
    "requests contains one id and a quantity in a shared unit. Identical retries count once. Conflicting quantities produce —. Both count and total appear in text.",
    {
      requests: [
        { id: "a", units: 10 },
        { id: "a", units: 10 },
        { id: "b", units: 5 },
      ],
    },
  ],
] as const;
export type Entry = (typeof catalog)[number];
export type Id = Entry[0];
export function dependencies(id: Id) {
  switch (id) {
    case "result-switch":
      return ["echarts@6.0.0"];
    case "task-analytics":
      return ["@flash_board/react@" + version];
    case "time-series":
      return ["recharts@3.8.0", "react-is@19"];
    default:
      return [];
  }
}
export const install = (id: Id) =>
  "npx shadcn@4.24.1 add " + site + "r/" + id + ".json";
export const exportName = (id: Id) =>
  id
    .split("-")
    .map((s) => s[0].toUpperCase() + s.slice(1))
    .join("");
export function usage([id, , , , , props]: Entry) {
  const name = exportName(id);
  const input = JSON.stringify(props, null, 2);
  const control = id === "dimension-filter" || id === "comparison-picker";
  const date = id === "date-range";
  const body = date
    ? "const [range, setRange] = useState<{start:string;end:string}>(data)\n  return <DateRange {...range} onApply={setRange} />"
    : control
      ? "const [value, setValue] = useState<" +
        (id === "dimension-filter"
          ? "string | null"
          : '"period" | "year" | "none"') +
        ">(data.value)\n  return <" +
        name +
        " {...data} value={value} onChange={setValue} />"
      : "return <" + name + " {...data} />";
  return (
    '"use client"\n' +
    (control || date ? 'import { useState } from "react"\n' : "") +
    "import { " +
    name +
    ' } from "@/components/' +
    id +
    '"\n\nconst data = ' +
    input +
    " as const\n\nexport default function Example() {\n  " +
    body +
    "\n}\n"
  );
}
