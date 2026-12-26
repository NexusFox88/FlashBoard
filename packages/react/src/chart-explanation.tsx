import { PointDetails } from "./point-details.js";
import React from "react";
import type { QueryResult } from "@flash_board/schema";
import { timeRangeText } from "./format.js";

export function ChartExplanation({
  data,
  title,
  replay,
}: {
  data: QueryResult;
  title: string;
  replay: () => Promise<QueryResult>;
}) {
  const explanation = data.explanation;
  if (!explanation) return null;
  const { source, metrics, selection, execution, page } = explanation;
  const ranges = [
    ...(data.timeRange ? [data.timeRange] : []),
    ...(data.timeRanges ?? []),
  ];
  return (
    <section className="fb-explanation" aria-label={`Explanation for ${title}`}>
      <PointDetails data={data} replay={replay} key={execution.requestId} />
      <div className="fb-explanation-source">
        <span className="fb-eyebrow">SOURCE</span>
        <strong>{source.dataset.name}</strong>
        <span>
          {source.kind === "sql"
            ? "SQL dataset"
            : source.kind === "joined"
              ? "Joined dataset"
              : "Table dataset"}{" "}
          · version {source.dataset.version}
        </span>
        {source.semanticView && (
          <span>
            {source.semanticView.name} · metric model version{" "}
            {source.semanticView.version}
          </span>
        )}
        {!!source.related?.length && (
          <ul aria-label="Related sources">
            {source.related.map((related) => (
              <li key={related.relationshipId}>
                <strong>{related.semanticView.name}</strong>
                {" · "}
                {related.dataset.name} · version {related.dataset.version}
                {" · model version "}
                {related.semanticView.version}
                <span>
                  {" — "}
                  {related.columns.map((column) => column.as).join(", ")}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p>
          Source lineage stops at this registered dataset. Physical SQL lineage
          is not inferred.
        </p>
      </div>
      {explanation.output === "source_rows" ? (
        <p>
          Source rows in this selection. Individual metric conditions may
          differ.
        </p>
      ) : (
        <div className="fb-explanation-metrics">
          {metrics.map((metric) => (
            <div key={metric.id}>
              <strong>{metric.label}</strong>
              {!metric.selected && <small>Supporting metric</small>}
              <code>{metric.formula}</code>
              {metric.description && <p>{metric.description}</p>}
              {metric.conditional && (
                <p>
                  A fixed metric condition applies; its private values are not
                  disclosed.
                </p>
              )}
            </div>
          ))}
          {metrics.some((m) => m.formula.includes("÷")) && (
            <p className="fb-note">
              Ratios use the aggregated inputs. Division by zero returns NULL.
            </p>
          )}
        </div>
      )}
      <div>
        <span className="fb-eyebrow">CURRENT SELECTION</span>
        {selection.filters.length ? (
          <ul>
            {selection.filters.map((f, i) => (
              <li key={i}>
                {f.field} {f.op} {JSON.stringify(f.value)}
              </li>
            ))}
          </ul>
        ) : (
          <p>No viewer dimension filters.</p>
        )}
        {selection.drill?.values.length ? (
          <p>
            Exploration:{" "}
            {selection.drill.values
              .map((v) => (v === null ? "Missing" : String(v)))
              .join(" → ")}
          </p>
        ) : null}
        {ranges.map((range, i) => (
          <p key={i}>{timeRangeText(range)}</p>
        ))}
        {data.comparison && (
          <p>
            Comparison: {timeRangeText(data.comparison.current)} against{" "}
            {timeRangeText(data.comparison.previous)}
          </p>
        )}
        {selection.fixedConditions && (
          <p>Fixed source conditions also apply.</p>
        )}
        {source.kind === "sql" && (
          <p>
            The saved SQL may impose additional conditions that are not shown
            here.
          </p>
        )}
        <p className="fb-note">
          Application access rules remain enforced. SQL, credentials and private
          policy values are not included.
        </p>
      </div>
      <dl className="fb-explanation-execution">
        <div>
          <dt>Query completed</dt>
          <dd>{execution.completedAt}</dd>
        </div>
        <div>
          <dt>Service query time</dt>
          <dd>{execution.durationMs} ms</dd>
        </div>
        <div>
          <dt>Source updated</dt>
          <dd>Unknown</dd>
        </div>
        <div>
          <dt>Result</dt>
          <dd>
            {page.returned} rows · offset {page.offset} · limit {page.limit}
            {page.truncated ? " · more rows available" : ""}
          </dd>
        </div>
        <div>
          <dt>Query reference</dt>
          <dd>
            <code>{execution.requestId}</code>
          </dd>
        </div>
      </dl>
      <p className="fb-note">
        Query completion is not a data refresh timestamp.
      </p>
    </section>
  );
}
