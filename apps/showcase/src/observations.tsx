import React, { useState } from "react";
import records from "../../../examples/next-postgres/expected.json";

export function Dispatch({
  deliveries,
  conflict = false,
}: {
  deliveries: { id: string }[];
  conflict?: boolean;
}) {
  const same = deliveries[0].id === deliveries[1].id;
  return (
    <div className="observation">
      <div className="deliveries" aria-hidden="true">
        {deliveries.map(({ id }, i) => (
          <span
            key={i}
            data-kind={
              conflict && i < 2
                ? "conflict"
                : i === 1 && same
                  ? "duplicate"
                  : "counted"
            }
          >
            {id}
          </span>
        ))}
      </div>
      {conflict
        ? "Two versions of r1 disagree. Pause billing."
        : same
          ? "The second r1 repeats the first delivery. Count it once."
          : "The second delivery has its own ID, r8. Count both."}
    </div>
  );
}

export function Scope({
  account,
  response,
}: {
  account: string | null;
  response: string | null;
}) {
  return (
    <div className="observation owner-track">
      <span>
        Signed in<b>{account ?? "Nobody"}</b>
      </span>
      <span>
        Result for<b>{response ?? "—"}</b>
      </span>
      <span>
        Decision
        <b data-stop={account !== response}>
          {!account ? "Clear" : response === account ? "Render" : "Discard"}
        </b>
      </span>
    </div>
  );
}

function Strip({
  label,
  value,
  range,
  detail,
}: {
  label: string;
  value: number | null;
  range: number;
  detail: string;
}) {
  return (
    <div className="obs-strip">
      <span>{label}</span>
      <span aria-hidden="true" data-empty={value === null}>
        <i style={{ width: (100 * (value ?? 0)) / range + "%" }} />
      </span>
      <b>{detail}</b>
    </div>
  );
}
export function ReceiptPlot({ cash, mrr }: { cash: number; mrr: number }) {
  return (
    <div className="observation">
      <Strip label="Cash" value={cash} range={3000} detail={"$" + cash} />
      <Strip label="MRR" value={mrr} range={3000} detail={"$" + mrr} />
      June USD · fixed scale from $0 to $3,000
    </div>
  );
}
export function WindowPlot({
  rows,
}: {
  rows: { start: string; retained: number | null; users: number }[];
}) {
  return (
    <div className="observation">
      {rows.map((r) => (
        <Strip
          key={r.start}
          label={"Jan " + Number(r.start.slice(-2))}
          value={r.retained}
          range={r.users}
          detail={r.retained === null ? "Open" : r.retained + " / " + r.users}
        />
      ))}
      {rows.some((r) => r.retained === null)
        ? "Hatching marks a return week still open."
        : "Both return weeks are closed. Empty means zero."}
    </div>
  );
}
export function Stages({
  stages,
  events,
}: {
  stages: { name: string; count: number }[];
  events: { step: string }[];
}) {
  return (
    <div className="observation">
      {stages.map((s) => (
        <Strip
          key={s.name}
          label={s.name}
          value={s.count}
          range={stages[0].count}
          detail={s.count + " of " + stages[0].count}
        />
      ))}
      Payment events without a new buyer ·{" "}
      {events.filter((e) => e.step === "Pay").length - stages[2].count}
    </div>
  );
}

const sample = records[0];
const deltas = [
  sample.postgresInitial,
  sample.postgresToggle,
  sample.postgresFilter,
  sample.postgresAccount,
];
const steps = ["Open", "Table", "US only", "Switch"];
const totals = deltas.map((_, i) =>
  deltas.slice(0, i + 1).reduce((a, b) => a + b, 0),
);
const explanations = [
  "Ada opens the report. PostgreSQL groups Acme orders by country.",
  "React renders the same rows as a table. No new aggregate runs.",
  "The US filter changes the selection. PostgreSQL runs another aggregate.",
  "Ben signs in. A fresh grant replaces Ada’s scope and the US filter clears.",
];
export function AggregateTrace() {
  const [step, setStep] = useState(1);
  const [ready, setReady] = useState(false);
  React.useEffect(() => setReady(true), []);
  return (
    <>
      <h2>Count what reaches PostgreSQL</h2>
      <p>
        The example above runs on local rows. For a database check, we ran the
        Next.js project against five orders in PostgreSQL with the iframe turned
        off. Both the 390 px and 1,440 px runs returned the same sequence.
        Replay the <a href="../../next-postgres.json">fixture results</a> below.
      </p>
      <figure>
        <div className="note-demo aggregate-replay">
          <div role="group" aria-label="Replay query counts">
            {steps.map((label, i) => (
              <button
                type="button"
                disabled={!ready}
                key={label}
                aria-pressed={i === step}
                onClick={() => setStep(i)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="reading" aria-live="polite" aria-atomic="true">
            Matching aggregates since opening
            <strong>
              {totals[step]} total · +{deltas[step]} this step
            </strong>
            <div>{explanations[step]}</div>
          </div>
          <svg
            viewBox="0 0 480 156"
            role="img"
            aria-label={
              "Cumulative aggregates for opening, switching views, filtering and changing accounts: " +
              totals.join(", ")
            }
          >
            {[0, 1, 2, 3].map((v) => (
              <g key={v}>
                <text x="0" y={144 - v * 40} fill="#52657b" fontSize="16">
                  {v}
                </text>
                <path
                  d={"M24 " + (139 - v * 40) + "H478"}
                  stroke="#cfdce5"
                  strokeDasharray="3 4"
                />
              </g>
            ))}
            {totals.map((n, i) => {
              const x = 80 + i * 113,
                y = 139 - n * 40;
              return (
                <g key={i} opacity={i > step ? 0.36 : 1}>
                  <path
                    d={
                      "M" +
                      (x - (i ? 113 : 56)) +
                      " " +
                      (139 - (totals[i - 1] ?? 0) * 40) +
                      " H" +
                      x +
                      " V" +
                      y
                    }
                    stroke="#116ba5"
                    strokeWidth="3"
                    fill="none"
                  />
                  {step === i && (
                    <circle cx={x} cy={y} r="14" fill="#009b87" opacity=".17" />
                  )}
                  <circle
                    cx={x}
                    cy={y}
                    r="6"
                    stroke="white"
                    strokeWidth="2"
                    fill={step === i ? "#00776b" : "#116ba5"}
                  />
                </g>
              );
            })}
          </svg>
          <div className="obs-axis" aria-hidden="true">
            {steps.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
        </div>
        <figcaption>
          Aggregate calls above baseline. Opening adds one, switching views adds
          zero, filtering adds one and switching accounts adds one. This
          measures query reuse, not latency.
        </figcaption>
      </figure>
      <p>
        Download the <a href="../../next-postgres.tar.gz">standalone project</a>
        . With Node.js 22.20+ and Docker Compose v2, extract it and run the
        following in the project directory.
      </p>
      <pre tabIndex={0}>
        <code>{"npm ci\nnpx playwright install chromium\nnpm test"}</code>
      </pre>
      <p>
        The{" "}
        <a href="https://github.com/NexusFox88/FlashBoard/blob/main/examples/next-postgres/run.mjs">
          counter
        </a>{" "}
        sums <code>pg_stat_statements.calls</code> for the reporting role and
        statements matching both <code>orders</code> and <code>SUM(</code>. The{" "}
        <a href="https://github.com/NexusFox88/FlashBoard/blob/main/examples/next-postgres/verify.mjs">
          browser test
        </a>{" "}
        subtracts adjacent readings. This excludes metadata reads. Another
        client running similar SQL under the same role would contaminate the
        count, so run it in the isolated database.
      </p>
    </>
  );
}
