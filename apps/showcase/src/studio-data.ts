import Papa from "papaparse";
import { tools, type Mode } from "./catalog";
import type { Chart, DashboardInput, QueryResult } from "@flash_board/schema";
import type { ResultChartProps } from "@flash_board/react/chart";

export type StudioMode = Mode;

const sales = [
  1450, 2240, 1810, 3120, 3450, 2850, 4650, 4270, 6020, 5340, 7570, 8740,
].flatMap((total, i) =>
  ["Direct", "Partner"].map((channel, index) => ({
    month: "2026-" + String(i + 1).padStart(2, "0"),
    channel,
    revenue: index
      ? Math.floor(total * 0.32)
      : total - Math.floor(total * 0.32),
    orders: 20 + i * 6 + index,
  })),
);
const usage = [
  480, 610, 580, 710, 860, 790, 1260, 1120, 1450, 2900, 1660, 1810,
].flatMap((value, i) =>
  ["Atlas", "Cedar"].map((model, index) => ({
    day: "06-" + String(i + 1).padStart(2, "0"),
    model,
    usage: {
      inputTokens: value * (index ? 15 : 32),
      outputTokens: value * (index ? 4 : 7),
    },
  })),
);
export const samples = {
  Sales: Papa.unparse(sales),
  Usage: JSON.stringify(usage, null, 2),
  Regions: JSON.stringify(
    [
      { market: "Brazil", orders: 320 },
      { market: "France", orders: 540 },
      { market: "Germany", orders: 720 },
      { market: "Japan", orders: 610 },
      { market: "Spain", orders: 480 },
      { market: "UK", orders: 920 },
    ],
    null,
    2,
  ),
  Signups:
    "week\tfree\tpaid\n01\t540\t70\n02\t610\t75\n03\t760\t120\n04\t720\t112\n05\t820\t161\n06\t1040\t196",
};
export type Example = keyof typeof samples;
export const pages: Record<
  StudioMode,
  { title: string; sample: Example; intro: string; tip: string }
> = {
  playground: {
    title: tools["playground"][0],
    sample: "Sales",
    intro:
      "Open a file, paste a query result or connect a JSON API. Take the live chart back to your app.",
    tip: "Copy a table with a header row from your SQL client or spreadsheet. Choose a grouping and a measure, then check the table behind each point.",
  },
  "json-to-chart": {
    title: tools["json-to-chart"][0],
    sample: "Regions",
    intro:
      "Turn an array of records into a chart you can inspect, download or embed.",
    tip: "Use a JSON array of flat records, or a query result with a rows array. Column names come from the records. Blank values stay missing when you sum or average a field.",
  },
  "csv-to-dashboard": {
    title: tools["csv-to-dashboard"][0],
    sample: "Sales",
    intro:
      "Group spreadsheet rows, filter a segment and export a FlashBoard dashboard.",
    tip: "Use a header row and commas, semicolons or tabs. Quoted fields may contain delimiters. To query a live source, register the same columns in FlashBoard and set the dataset ID before saving the definition.",
  },
  "ai-usage-dashboard": {
    title: tools["ai-usage-dashboard"][0],
    sample: "Usage",
    intro: "Inspect token volume by day or model from your own usage events.",
    tip: "Paste one record per completed step with numeric inputTokens and outputTokens, optionally nested under usage or totalUsage. Remove retries and prompts first. Each row counts once. Provider billing can include different rates for cache reads and writes.",
  },
  "react-chart-generator": {
    title: tools["react-chart-generator"][0],
    sample: "Signups",
    intro:
      "Build a React chart with a keyboard-accessible table and copy its source.",
    tip: "The component includes an aggregated snapshot. For live updates, pass a fresh, authorized query result to ResultChart. Keep database credentials on your server and clear old results when the viewer changes.",
  },
};

import {
  describe,
  parseJSON,
  scalar,
  checkHeader,
  invalid,
  maxBytes,
  summarize,
  type Row,
  type Source,
} from "./studio-live";
export { maxBytes, matchesFilter, type Source } from "./studio-live";
export function parseRows(input: string): Source {
  if (new TextEncoder().encode(input).length > maxBytes)
    invalid("Choose up to 1 MiB of data.");
  const raw = input.replace(/^\uFEFF/, "").replace(/(?:\r?\n|\r)$/, "");
  if (!raw.trim()) invalid("Paste a JSON array or a table with headers.");
  let rows: Row[], format: string;
  if (/^[\s]*[\[{]/.test(raw)) {
    return parseJSON(raw);
  } else {
    const csv = Papa.parse<string[]>(raw, {
      skipEmptyLines: true,
      delimitersToGuess: [",", "\t", ";", "|"],
      preview: 1002,
    });
    if (csv.errors.some((e) => e.code !== "UndetectableDelimiter"))
      invalid("Check the quotes and separators in your table.");
    const [fields, ...values] = csv.data;
    if (
      !fields?.length ||
      fields.length > 30 ||
      new Set(fields).size !== fields.length
    )
      invalid("Use 1 to 30 unique column headers.");
    fields.forEach(checkHeader);
    rows = values.map((cells, index) => {
      if (cells.length !== fields.length)
        invalid("Check the number of fields in data row " + (index + 1) + ".");
      return Object.fromEntries(
        cells.map((cell, i) => [fields[i], scalar(cell)]),
      );
    });
    format = csv.meta.delimiter === "\t" ? "TSV" : "CSV";
  }
  return describe(rows, format);
}

export const colors = {
  Blue: "#125ddd",
  Teal: "#008781",
  Amber: "#c0610d",
  Violet: "#694cc5",
};
export type Settings = {
  type: Chart["type"];
  dimension: string;
  measure: string;
  op: "count" | "sum" | "avg" | "min" | "max";
  filter: string;
  match: string;
  color: keyof typeof colors;
  format: "number" | "USD" | "percent";
  title: string;
  span: 6 | 12;
};
export function defaults({ fields, measures }: Source): Settings {
  const dimension =
    fields.find((f) => /^(day|date|month|week|year|time)$/i.test(f)) ??
    fields.find((f) => !measures.includes(f)) ??
    fields[0];
  const measure =
    measures.find((f) => /^input_?tokens$/i.test(f)) ??
    measures.find((f) => f !== dimension) ??
    measures[0] ??
    "";
  return {
    type:
      fields.length === 1 && measure
        ? "metric"
        : /^(day|date|month|week|year|time)$/i.test(dimension)
          ? "line"
          : "bar",
    dimension,
    measure,
    op: measure ? "sum" : "count",
    filter: "",
    match: "",
    color: "Blue",
    format: "number",
    title: "",
    span: 12,
  };
}

export function filterValues(source: Source, key: string) {
  return [
    ...new Set(
      source.rows
        .map((row) => row[key])
        .filter((v) => v != null)
        .map((v) => JSON.stringify(v)),
    ),
  ];
}
const ops = {
  count: "Row count",
  sum: "Total",
  avg: "Average",
  min: "Minimum",
  max: "Maximum",
};
export function analyze(source: Source, s: Settings, datasetId: string) {
  const { op, type, dimension: x, measure, filter, match } = s;
  const aggregate = op === "count" ? "Rows" : ops[op] + " " + measure;
  const title =
    s.title.trim() || aggregate + (type === "metric" ? "" : " by " + x);
  const grouped = type !== "metric";
  const graph = type === "line" || type === "bar";
  const y = x === "value" ? "result" : "value";
  const { rows, matches } = summarize(source, s, grouped, y);
  const data: QueryResult = {
    columns: grouped ? [x, y] : [y],
    rows,
    rowCount: rows.length,
    truncated: false,
    formats: {
      [y]:
        s.format === "USD"
          ? { style: "currency", currency: "USD" }
          : { style: s.format, precision: 2 },
    },
  };
  const chart: Chart = {
    id: "summary",
    type,
    title: title.slice(0, 200),
    ...(grouped ? { x } : {}),
    ...(graph
      ? {
          series: [
            {
              field: y,
              label: aggregate.slice(0, 100),
              color: colors[s.color],
            },
          ],
        }
      : { y }),
    layout: { span: s.span },
    query: {
      datasetId: datasetId.trim() || "replace-with-registered-dataset-id",
      ...(grouped
        ? {
            dimensions: [x],
            orderBy: [{ field: x, direction: "asc", nulls: "last" }],
          }
        : {}),
      ...(filter && match
        ? { filters: [{ field: filter, op: "eq", value: JSON.parse(match) }] }
        : {}),
      metrics: [{ op, ...(op !== "count" ? { field: measure } : {}), as: y }],
      limit: 1000,
    },
  };
  const dashboard: DashboardInput = { title: chart.title, charts: [chart] };
  const { query, layout, id, ...presentation } = chart;
  const props: ResultChartProps = { ...presentation, data };
  return { props, dashboard, matches };
}
