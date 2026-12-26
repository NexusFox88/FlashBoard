import React, { useState } from "react";
import type { QueryResult } from "@flash_board/schema";
import { resultText, resultFormat, timeRangeText } from "./format.js";

const messages: Record<string, string> = {
  TRACE_EXPIRED: "This reference expired. Refresh the chart.",
  DEFINITION_CHANGED: "The original definition is no longer active.",
  SNAPSHOT_UNAVAILABLE: "The original snapshot is unavailable.",
  SNAPSHOT_CHANGED: "Source data changed.",
  REPLAY_MISMATCH: "The result or reporting period changed.",
  SELECTION_CHANGED: "Restore the original selection.",
};

/** Select from the already-authorized page. Only explicit verification runs a query. */
export function PointDetails({
  data,
  replay,
}: {
  data: QueryResult;
  replay: () => Promise<QueryResult>;
}) {
  const [row, setRow] = useState(0);
  const [index, setIndex] = useState(0);
  const [previous, setPrevious] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const info = data.explanation!;
  const selected = info.metrics.filter((m) => m.selected);
  const metric = selected[index];
  const record = data.rows[row];
  if (!record || !metric || info.output !== "aggregate") return null;
  const { comparison } = data;
  const pair = comparison?.fields[metric.id];
  const range = comparison
    ? previous
      ? comparison.previous
      : comparison.current
    : data.timeRange;
  const field = previous && pair ? pair.previous : metric.id;
  const format = resultFormat(data, metric.id);
  const columns = new Set(
    selected.flatMap((m) => [
      m.id,
      ...Object.values(comparison?.fields[m.id] ?? {}),
    ]),
  );
  const dimensions = data.columns.filter(
    (k) =>
      !columns.has(k) &&
      k !== comparison?.series?.previousField &&
      k !== data.timeSeries?.missingField &&
      k !== data.timeSeries?.previousMissingField,
  );
  const version = info.lineage?.nodes.find(
    (n) => n.key === "metric:" + metric.id,
  )?.version;
  const value = (name: string) => resultText(data, metric.id, record[name]);
  async function verify() {
    setPending(true);
    try {
      const result = await replay();
      setMessage(
        result.explanation?.execution.replay === "exact"
          ? "Exact replay verified. Same definition, snapshot and result."
          : "Exact replay unavailable.",
      );
    } catch (error) {
      const code = (error as { code?: string })?.code;
      setMessage(
        code && Object.hasOwn(messages, code)
          ? messages[code]!
          : "Unable to verify. Check access and refresh the chart.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="fb-point" aria-label="Point details">
      <span className="fb-eyebrow">DATA POINT</span>
      {selected.length > 1 && (
        <select
          aria-label="Metric"
          value={index}
          onChange={(e) => setIndex(Number(e.target.value))}
        >
          {selected.map((m, i) => (
            <option key={m.id} value={i}>
              {m.label}
            </option>
          ))}
        </select>
      )}
      {data.rows.length > 1 && (
        <select
          aria-label="Result row"
          value={row}
          onChange={(e) => setRow(Number(e.target.value))}
        >
          {data.rows.map((r, i) => (
            <option key={i} value={i}>
              {i + 1} ·{" "}
              {dimensions.map((k) => resultText(data, k, r[k])).join(" / ")}
            </option>
          ))}
        </select>
      )}
      <div role="group" aria-label={metric.label}>
        <button
          type="button"
          className="fb-small-button"
          aria-pressed={!previous}
          onClick={() => setPrevious(false)}
        >
          {pair ? "Current" : metric.label} · {value(metric.id)}
        </button>
        {pair && (
          <button
            type="button"
            className="fb-small-button"
            aria-pressed={previous}
            onClick={() => setPrevious(true)}
          >
            Previous · {value(pair.previous)}
          </button>
        )}
      </div>
      <div aria-live="polite">
        <strong>
          {metric.label} · {value(field)}{" "}
          {format?.style === "currency" ? format.currency : ""}
        </strong>
        {version !== undefined && <> · definition v{version}</>}
        {dimensions.map((k) => {
          const name =
            previous && comparison?.series?.field === k
              ? comparison.series.previousField
              : k;
          return (
            <p key={k}>
              {k} · {resultText(data, name, record[name])}
            </p>
          );
        })}
        {range && <p>{timeRangeText(range)}</p>}
        {data.timeRanges?.map((r, i) => (
          <p key={i}>{timeRangeText(r)}</p>
        ))}
        <p>
          {metric.formula}
          {metric.description && <> · {metric.description}</>}
        </p>
      </div>
      {info.execution.replay === "available" ? (
        <>
          <button
            type="button"
            disabled={pending}
            className="fb-small-button"
            onClick={verify}
          >
            {pending ? "Checking…" : "Verify by rerunning query"}
          </button>
          <p role="status">
            {pending ? "Checking the original selection…" : message}
          </p>
        </>
      ) : (
        <p>Exact replay unavailable. No verified snapshot for this result.</p>
      )}
    </div>
  );
}
