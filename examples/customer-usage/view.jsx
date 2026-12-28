import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ResultChart } from "@flash_board/react/chart";
import "@flash_board/react/styles.css";
import "./view.css";

const usd = (value) =>
  value == null
    ? "Unavailable"
    : value > 0 && value < 1e-6
      ? "< $0.000001"
      : value.toLocaleString("en-US", {
          style: "currency",
          currency: "USD",
          maximumFractionDigits: 6,
        });
function Usage({ id }) {
  const [result, set] = useState(null);
  useEffect(() => {
    const control = new AbortController();
    fetch("/demo/" + id, { signal: control.signal, cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw Error();
        return response.json();
      })
      .then(set)
      .catch(() => {
        if (!control.signal.aborted) set(false);
      });
    return () => control.abort();
  }, [id]);
  if (result === false) return <p role="alert">Unable to load this report.</p>;
  if (!result) return <p role="status">Checking membership…</p>;
  const rows = result.rows.map(({ model, input, output }) => ({
    model,
    input,
    output,
  }));
  return (
    <>
      <p>
        {result.day} UTC ·{" "}
        {id === "0" ? "Clerk organization" : "Supabase membership"}
      </p>
      <dl>
        <div>
          <dt>AI SDK estimate</dt>
          <dd>
            {usd(
              result.estimateMicros == null
                ? null
                : result.estimateMicros / 1e6,
            )}
          </dd>
        </div>
        <div>
          <dt>Langfuse project</dt>
          <dd>{usd(result.projectUSD)}</dd>
        </div>
        <div>
          <dt>
            LiteLLM · {result.gateway.attempts}{" "}
            {result.gateway.attempts === 1 ? "attempt" : "attempts"}
          </dt>
          <dd>{usd(result.gateway.amount)}</dd>
        </div>
      </dl>
      <ResultChart
        type="bar"
        title="Tokens by model"
        x="model"
        series={[
          { field: "input", label: "Input", color: "#145bd6" },
          { field: "output", label: "Output", color: "#008478" },
        ]}
        data={{
          columns: ["model", "input", "output"],
          rows,
          rowCount: rows.length,
          truncated: false,
        }}
      />
      <aside>
        <strong>Stripe · selected paid invoice</strong>{" "}
        <b>{usd(result.paidCents / 100)}</b>
      </aside>
      <p>
        Each source counts a different event. The invoice can span other days
        and include fees. Never add it to daily estimates.
      </p>
    </>
  );
}
function App() {
  const [id, set] = useState("0");
  return (
    <>
      <header>
        <span>FlashBoard / Synthetic data</span>
        <select
          aria-label="Workspace"
          value={id}
          onChange={(e) => set(e.target.value)}
        >
          <option value="0">Studio North</option>
          <option value="1">Paper Supply</option>
        </select>
      </header>
      <h1>Model usage</h1>
      <Usage key={id} id={id} />
    </>
  );
}
createRoot(document.querySelector("main")).render(<App />);
