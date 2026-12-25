import React from "react";
import type { QueryResult } from "@flash_board/schema";
import {
  resultText,
  resultFormat,
  valueText,
  numberText,
  metricText,
} from "./format.js";

export function Metric({
  data,
  field = data.columns[0],
}: {
  data: QueryResult;
  field?: string;
}) {
  const value = data.rows[0][field];
  const format = resultFormat(data, field);
  const fields = data.comparison?.fields[field];
  return (
    <>
      <div className="fb-metric">
        {format
          ? metricText(value, format)
          : typeof value === "number"
            ? numberText(value)
            : valueText(value)}
      </div>
      {fields && (
        <dl className="fb-comparison" aria-label="Period comparison">
          {[
            ["Previous", fields.previous],
            ["Change", fields.change],
            ["Change rate", fields.changeRate],
          ].map(([label, key]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{resultText(data, key, data.rows[0][key])}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

function orderKey(value: unknown) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0)
    return String(value);
  return typeof value === "string" && /^[1-9][0-9]{0,18}$/.test(value)
    ? value
    : undefined;
}
export function ResultTable({
  data,
  orderAction,
  paginated = false,
  selectField,
  onSelect,
}: {
  data: QueryResult;
  orderAction?: { field: string; open: (id: string) => void };
  paginated?: boolean;
  selectField?: string;
  onSelect?: (field: string, value: unknown) => void;
}) {
  return (
    <div className="fb-table-scroll">
      <table className="fb-table">
        <thead>
          <tr>
            {data.columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
            {orderAction && <th scope="col">Order</th>}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r, i) => {
            const key =
              orderAction && data.columns.includes(orderAction.field)
                ? orderKey(r[orderAction.field])
                : undefined;
            return (
              <tr key={i}>
                {data.columns.map((c) => (
                  <td
                    key={c}
                    className={
                      data.timeSeries?.field === c ||
                      data.comparison?.series?.field === c ||
                      data.comparison?.series?.previousField === c
                        ? "fb-time-cell"
                        : undefined
                    }
                    title={resultFormat(data, c) ? valueText(r[c]) : undefined}
                  >
                    {selectField &&
                    (c === selectField ||
                      (selectField === data.comparison?.series?.field &&
                        c === data.comparison.series.previousField)) &&
                    onSelect &&
                    !(data.comparison?.series && r[c] == null) ? (
                      <button
                        type="button"
                        className="fb-drill-value"
                        onClick={() => onSelect(c, r[c])}
                      >
                        {resultText(data, c, r[c]) || "Missing"}
                      </button>
                    ) : (
                      resultText(data, c, r[c])
                    )}
                  </td>
                ))}
                {orderAction && (
                  <td>
                    {key && (
                      <button
                        type="button"
                        className="fb-small-button"
                        aria-label={"Open order " + key}
                        onClick={() => orderAction.open(key)}
                      >
                        Open order
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {data.truncated && (
        <p className="fb-note">
          {paginated
            ? "More rows are available on the next page."
            : "Result limit reached. Narrow your filters to see more specific data."}
        </p>
      )}
    </div>
  );
}
