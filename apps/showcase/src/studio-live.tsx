"use client";

import React from "react";
import { ResultChart, type ResultChartProps } from "@flash_board/react/chart";

export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;
export type Source = {
  rows: Row[];
  fields: string[];
  measures: string[];
  format: string;
};
export const maxBytes = 1024 * 1024;
export class InputError extends Error {}
export const invalid = (message: string): never => {
  throw new InputError(message);
};
const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

export function checkHeader(key: string) {
  if (
    !key.trim() ||
    key.trim() !== key ||
    key.length > 128 ||
    /[\x00-\x1f]/.test(key) ||
    Object.hasOwn(Object.prototype, key) ||
    key === "prototype"
  )
    invalid(
      "Use short, unique field names without outer spaces or reserved object keys.",
    );
}
export function scalar(value: unknown): Cell {
  if (value == null || value === "") return null;
  if (typeof value === "boolean") return value;
  if (
    typeof value === "string" &&
    value.length <= 4096 &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)
  )
    return value;
  if (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Math.abs(value) <= Number.MAX_SAFE_INTEGER
  )
    return value;
  return invalid(
    "Use flat records with text up to 4,096 characters, safe numbers, booleans or nulls. Quote long IDs.",
  );
}
function jsonRow(record: unknown): Row {
  if (!isObject(record)) return invalid("Each JSON row must be an object.");
  const row: Row = {};
  const set = (key: string, value: unknown) => {
    checkHeader(key);
    if (Object.hasOwn(row, key))
      invalid("A nested usage field conflicts with a top-level field.");
    row[key] = scalar(value);
  };
  const usage = isObject(record.usage) || isObject(record.totalUsage);
  if (isObject(record.usage) && isObject(record.totalUsage))
    invalid("Choose either usage or totalUsage per event.");
  for (const [key, value] of Object.entries(record)) {
    if (
      usage &&
      /^(prompt|response|completion|text|messages|steps|request|content|output|providerMetadata|raw)$/i.test(
        key,
      )
    )
      continue;
    if ((key === "usage" || key === "totalUsage") && isObject(value)) {
      for (const name of [
        "inputTokens",
        "outputTokens",
        "totalTokens",
        "cachedInputTokens",
        "reasoningTokens",
      ]) {
        if (Object.hasOwn(value, name)) {
          const cell = value[name];
          if (cell != null && (!Number.isSafeInteger(cell) || Number(cell) < 0))
            invalid("Token counts must be non-negative whole numbers.");
          set(name, cell);
        }
      }
    } else set(key, value);
  }
  return row;
}
const numberCell = (v: Cell) =>
  typeof v === "number" ||
  (typeof v === "string" &&
    /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?$/.test(v.trim()) &&
    Math.abs(Number(v)) <= Number.MAX_SAFE_INTEGER);

export type Mapping = { rows: string; columns: string };

function pathParts(path: string) {
  const parts = path.split(".").map((v) => v.trim());
  if (parts.length > 8) invalid("Limit nested field paths to 8 levels.");
  parts.forEach(checkHeader);
  return parts;
}

function readPath(root: unknown, parts: string[]) {
  let node = root;
  for (const key of parts) {
    if (!isObject(node) || !Object.hasOwn(node, key)) return undefined;
    node = node[key];
  }
  return node;
}

export function describe(rows: Row[], format: string): Source {
  if (!rows.length || rows.length > 1000)
    invalid("Choose between 1 and 1,000 rows.");
  const fields = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  if (!fields.length || fields.length > 30) invalid("Use 1 to 30 columns.");
  const measures = fields.filter((f) => {
    const cells = rows.map((row) => row[f]).filter((v) => v != null);
    return cells.length > 0 && cells.every(numberCell);
  });
  for (const f of fields) {
    const types = new Set(
      rows.filter((row) => row[f] != null).map((row) => typeof row[f]),
    );
    if (types.size > 1)
      invalid(
        "Keep values in each column the same type. Check numeric strings and IDs.",
      );
  }
  return { rows, fields, measures, format };
}

export function jsonSource(
  value: unknown,
  mapping: Mapping = { rows: "", columns: "" },
): Source {
  if (mapping.rows.trim()) value = readPath(value, pathParts(mapping.rows));
  else if (isObject(value)) value = value.rows;
  if (!Array.isArray(value))
    return invalid(
      "Choose a JSON array. If it is nested, enter the path to the rows.",
    );
  if (value.length > 1000) invalid("Choose up to 1,000 rows.");
  if (!mapping.columns.trim()) return describe(value.map(jsonRow), "JSON");
  const fields = mapping.columns.split(",").map((field) => {
    const [alias, path, ...rest] = field.split("=").map((v) => v.trim());
    checkHeader(alias);
    if (rest.length || !path)
      invalid("Map each field with name=path, separated by commas.");
    return { alias, parts: pathParts(path) };
  });
  if (
    fields.length > 30 ||
    new Set(fields.map((f) => f.alias)).size !== fields.length
  )
    invalid("Use up to 30 unique aliases.");
  const rows = value.map((record) =>
    Object.fromEntries(
      fields.map(({ alias, parts }) => {
        const cell = readPath(record, parts);
        if (cell === undefined)
          invalid("A mapped field is missing. Check the path on every row.");
        return [alias, scalar(cell)];
      }),
    ),
  );
  return describe(rows, "JSON");
}

export function parseJSON(raw: string, mapping?: Mapping) {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return invalid("Check your JSON syntax. Start with an array of objects.");
  }
  return jsonSource(value, mapping);
}

export async function fetchTable(
  url: URL,
  mapping: Mapping,
  signal: AbortSignal,
  scope: "preview" | "app",
) {
  if (scope === "app" && url.origin !== location.origin)
    invalid("Use a same-origin report route.");
  const response = await fetch(url, {
    signal,
    redirect: "error",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    headers: { Accept: "application/json" },
    mode: scope === "app" ? "same-origin" : "cors",
    credentials: scope === "app" ? "same-origin" : "omit",
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return invalid("Report unavailable (HTTP " + response.status + ").");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let raw = "",
    length = 0;
  try {
    if (
      !/^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(
        response.headers.get("Content-Type") ?? "",
      )
    )
      invalid("The response must have a JSON content type.");
    if (Number(response.headers.get("Content-Length")) > maxBytes)
      invalid("Request a smaller page, up to 1 MiB.");
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > maxBytes) invalid("Request a smaller page, up to 1 MiB.");
      raw += decoder.decode(part.value, { stream: true });
    }
    return parseJSON(raw + decoder.decode(), mapping);
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export type Grouping = {
  op: "count" | "sum" | "avg" | "min" | "max";
  dimension: string;
  measure: string;
  filter: string;
};
export function matchesFilter(row: Row, s: { filter: string; match: string }) {
  return !s.filter || !s.match || JSON.stringify(row[s.filter]) === s.match;
}
export function summarize(
  source: Source,
  s: Grouping & { match: string },
  grouped: boolean,
  y: string,
) {
  const { op, dimension: x, measure } = s;
  if (
    (grouped && !source.fields.includes(x)) ||
    (op !== "count" && !source.measures.includes(measure)) ||
    (s.filter && !source.fields.includes(s.filter))
  )
    invalid("Selected fields changed. Check the row mapping and measure.");
  const buckets = new Map<Cell, number[]>();
  let matches = 0;
  for (const row of source.rows) {
    if (!matchesFilter(row, s)) continue;
    matches++;
    const key = grouped ? (row[x] ?? null) : null;
    if (!buckets.has(key)) buckets.set(key, []);
    if (op === "count") buckets.get(key)!.push(1);
    else if (row[measure] != null) buckets.get(key)!.push(Number(row[measure]));
  }
  const result = [...buckets].sort(([a], [b]) =>
    a === b
      ? 0
      : a == null
        ? 1
        : b == null
          ? -1
          : a < b
            ? -1
            : a > b
              ? 1
              : String(a).localeCompare(String(b), "en"),
  );
  const rows = result.map(([key, values]) => {
    const sum = values.reduce((a, b) => a + b, 0);
    const value =
      op === "count"
        ? values.length
        : !values.length
          ? null
          : op === "min"
            ? Math.min(...values)
            : op === "max"
              ? Math.max(...values)
              : op === "avg"
                ? sum / values.length
                : sum;
    if (
      value !== null &&
      (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)
    )
      invalid(
        "An aggregate exceeds the supported range. Use smaller units or a different measure.",
      );
    return { ...(grouped ? { [x]: key } : {}), [y]: value };
  });

  return { rows, matches };
}

type LiveChart = {
  group: Grouping;
  mapping: Mapping;
  presentation: Omit<ResultChartProps, "data">;
  formats: ResultChartProps["data"]["formats"];
  valueField: string;
};

type ReportProps = {
  /** Change when the signed-in viewer, tenant or authorization changes. */
  scopeKey: string;
  /** Your backend must authorize this route before returning any rows. */
  endpoint: string;
  filterValue?: Exclude<Cell, null>;
  title?: string;
};

export function reportFactory(chart: LiveChart) {
  function Viewer({ endpoint, filterValue, title }: ReportProps) {
    const [revision, refresh] = React.useState(0);
    const [data, setData] = React.useState<ResultChartProps["data"] | null>();
    React.useEffect(() => {
      const controller = new AbortController();
      let current = true;
      const timer = setTimeout(() => controller.abort(), 10000);
      async function load() {
        const url = new URL(endpoint, location.origin);
        if (
          !endpoint.startsWith("/") ||
          endpoint.startsWith("//") ||
          url.origin !== location.origin ||
          url.username ||
          url.password ||
          endpoint.includes("#")
        )
          throw Error();
        if (
          chart.group.filter &&
          (!["string", "boolean", "number"].includes(typeof filterValue) ||
            (typeof filterValue === "number" && !Number.isFinite(filterValue)))
        )
          throw Error();
        const source = await fetchTable(
          url,
          chart.mapping,
          controller.signal,
          "app",
        );
        const grouped = chart.presentation.type !== "metric";
        const { rows } = summarize(
          source,
          {
            ...chart.group,
            match: chart.group.filter ? JSON.stringify(filterValue) : "",
          },
          grouped,
          chart.valueField,
        );
        const columns = grouped
          ? [chart.group.dimension, chart.valueField]
          : [chart.valueField];
        if (current)
          setData({
            columns,
            rows,
            rowCount: rows.length,
            truncated: false,
            formats: chart.formats,
          });
      }
      void load()
        .catch(() => {
          if (current) setData(null);
        })
        .finally(() => clearTimeout(timer));
      return () => {
        current = false;
        clearTimeout(timer);
        controller.abort();
      };
    }, [endpoint, filterValue, revision]);
    return (
      <>
        {data === undefined ? (
          <p role="status">Loading report…</p>
        ) : data === null ? (
          <p role="alert">
            Unable to load the report. Check your access and field mapping.
          </p>
        ) : (
          <ResultChart
            {...chart.presentation}
            title={title ?? chart.presentation.title}
            data={data}
          />
        )}
        <button
          type="button"
          disabled={data === undefined}
          onClick={() => {
            setData(undefined);
            refresh((i) => i + 1);
          }}
        >
          Refresh
        </button>
      </>
    );
  }
  return function Report(props: ReportProps) {
    if (!props.scopeKey) return null;
    // Remount immediately on a viewer change, even if an older request is still pending.
    const identity = JSON.stringify([
      props.scopeKey,
      props.endpoint,
      props.filterValue,
    ]);
    return <Viewer key={identity} {...props} />;
  };
}
