import React from "react";
import { Header, Footer } from "./showcase";
import { sources } from "./catalog";
import { repo } from "./content";
type Report = {
  day: string;
  estimateMicros: number;
  projectUSD: number;
  gateway: { attempts: number; amount: number };
  paidCents: number;
  rows: {
    model: string;
    input: number;
    output: number;
    micros: number;
    steps: number;
  }[];
};
const currency = (amount: number) => "$" + amount.toFixed(2);
const code = repo + "/tree/main/examples/customer-usage";
const guides = [
  [
    "Two deliveries, one step",
    "Atlas costs $4 per million input tokens and $15 per million output tokens in this example. The first step adds $10. Delivering it twice leaves $10. Swift adds $1.50. The same step ID in Paper Supply belongs to another workspace.",
    "store.record(workspace, step, usage, rate)",
  ],
  [
    "A quarter to investigate",
    "Studio North’s ledger shows $11.50. The observation total is $11.25. Look at UTC boundaries, missing traces and historical prices before assigning the $0.25 difference to a cause. A daily aggregate cannot identify an individual request.",
    "await langfuseDay(project, day)",
  ],
  [
    "Three attempts, two accepted steps",
    "The gateway reports $11.75. The ledger estimates $11.50. Attempts and accepted steps use different counting rules. Inspect retries and rate changes at the gateway before deciding whether either total needs a correction.",
    "await liteLLMDay(pg, teamId, day)",
  ],
  [
    "A valid login can lose a team",
    "In this example Paper Supply uses Supabase. Look up its membership with the verified viewer before resolving service credentials. If the row disappears, fail the next request even if the browser still holds the page.",
    "await supabaseIdentity(client, token, tenant)",
  ],
  [
    "A session can outlive access",
    "Studio North uses the active Clerk organization. Read the session and confirm current membership before building the report. With the page open, remove membership and request the same report again.",
    "await clerkIdentity(auth, client)",
  ],
  [
    "$49 paid and $11.50 estimated",
    "The invoice line in this example represents a specific paid invoice. The model rows represent one day. Subtracting the two would mix reporting periods, and would also omit other costs. Fetch the invoice by a server-owned customer binding.",
    "await stripePaidCents(stripe, { customer, invoice, live })",
  ],
];
export function UsageGuide({
  index,
  accounts,
  results,
}: {
  index: number;
  accounts: string[];
  results: Report[];
}) {
  const item = sources[index],
    [heading, why, call] = guides[index];
  return (
    <>
      <Header base="../../" />
      <main className="directory">
        <div className="breadcrumb">
          <a href="../">Integrations</a> / {item.name}
        </div>
        <h1>
          {item.id === "langfuse" ? item.title + " with Langfuse" : item.title}
        </h1>
        <p className="standfirst">{item.description}</p>
        <fieldset className="ledger">
          <legend className="sr-only">Sample workspace</legend>
          {accounts.map((a, i) => (
            <React.Fragment key={a}>
              <input
                type="radio"
                id={"account" + i}
                name="account"
                defaultChecked={!i}
              />
              <label htmlFor={"account" + i}>{a}</label>
            </React.Fragment>
          ))}
          {results.map((r, i) => (
            <div className="bill" key={i}>
              <div className="bill-top">
                <span>Model usage · {r.day} UTC</span>
                <small>{i ? "Supabase" : "Clerk"} · Synthetic data</small>
              </div>
              <div className="bill-values">
                {[
                  ["Step estimate", r.estimateMicros / 1e6],
                  ["Langfuse", r.projectUSD],
                  ["LiteLLM", r.gateway.amount],
                  ["Stripe paid", r.paidCents / 100],
                ].map(([metric, value], j) => (
                  <div
                    key={metric}
                    data-emphasis={j === [0, 1, 2, 0, 0, 3][index]}
                  >
                    <span>{metric}</span>
                    <strong>{currency(Number(value))}</strong>
                  </div>
                ))}
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>Input</th>
                    <th>Output</th>
                    <th>Estimate</th>
                  </tr>
                </thead>
                <tbody>
                  {r.rows.map((row) => (
                    <tr key={row.model}>
                      <th>{row.model}</th>
                      <td>{row.input.toLocaleString("en-US")}</td>
                      <td>{row.output.toLocaleString("en-US")}</td>
                      <td>{currency(row.micros / 1e6)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <details>
                <summary>
                  {r.gateway.attempts} gateway{" "}
                  {r.gateway.attempts === 1 ? "attempt" : "attempts"} ·{" "}
                  {r.rows.reduce((n, v) => n + v.steps, 0)} accepted{" "}
                  {r.rows.reduce((n, v) => n + v.steps, 0) === 1
                    ? "step"
                    : "steps"}
                </summary>
                <p>
                  Input + output, in USD per million tokens. Atlas uses $4 +
                  $15. Swift uses $1 + $4. The invoice covers its own billing
                  period.
                </p>
              </details>
            </div>
          ))}
        </fieldset>
        <p className="bill-note">
          Switch workspaces to compare two precomputed fixtures. Both are
          public. In your app, send only the authorized report to the browser.
        </p>
        <section>
          <h2>{heading}</h2>
          <p>{why}</p>
          <p>{item.pitfall}</p>
          <a className="text-link" href={"../../" + item.next}>
            Explore the related example →
          </a>
        </section>
        <section>
          <h2>Run the adapter locally</h2>
          <p>
            From a clean checkout with Node 24 and npm, start the synthetic
            demo. No provider keys are needed.
          </p>
          <pre>
            <code>
              {
                "git clone https://github.com/NexusFox88/FlashBoard.git\ncd FlashBoard\nnpm ci\nnpm run build:packages\nnode --test tests/customer-usage.test.mjs\nnode examples/customer-usage/demo.mjs"
              }
            </code>
          </pre>
          <p>
            On the server, replace the fixture call in{" "}
            <a href={code.replace("/tree/", "/blob/") + "/sample.mjs"}>
              sample.mjs
            </a>{" "}
            with your verified binding. Scope the lookup by{" "}
            {item.scope.toLowerCase()}.
          </p>
          <pre>
            <code>{call}</code>
          </pre>
          <h3>Before going live</h3>
          <p>{item.test}</p>
          <div className="trails">
            <a href={code}>Setup and limits ↗</a>
            <a href={code.replace("/tree/", "/blob/") + "/adapters.mjs"}>
              Adapter source ↗
            </a>
            <a href={item.ref}>{item.name} reference ↗</a>
            <a href={"../../media/" + item.id + ".mp4"}>Watch walkthrough ↗</a>
          </div>
        </section>
      </main>
      <Footer base="../../" />
    </>
  );
}
