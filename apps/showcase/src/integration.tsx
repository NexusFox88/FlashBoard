import React, { useEffect, useState } from "react";
import { usageApp } from "./workshop";

function usd(micros: number) {
  return (micros < 0 ? "−" : "") + "$" + (Math.abs(micros) / 1e6).toFixed(6);
}

export function LangfuseCheck() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [extra, addToken] = useState(false);
  const [midnight, includeNextDay] = useState(false);
  // Same synthetic observations as test/langfuse-live.mjs. Work in millionths
  // of a dollar so one token stays visible even when both displays round to 15¢.
  const local = 150000 + Number(extra);
  const remote = 100000 + 50000 + (midnight ? 400000 : 0);
  return (
    <section id="langfuse" className="integration" aria-labelledby="lf-title">
      <h2 id="lf-title">Reconcile a UTC day with Langfuse</h2>
      <p>
        Two charts show $0.15. Can they still disagree? Try the Next.js test
        data below. This separate example prices input at $1 per million tokens
        and runs entirely in your browser.
      </p>
      <div className="comparison">
        <label>
          <input
            type="checkbox"
            disabled={!ready}
            checked={extra}
            onChange={(e) => addToken(e.target.checked)}
          />
          Add one unmatched input token to PostgreSQL
        </label>
        <label>
          <input
            type="checkbox"
            disabled={!ready}
            checked={midnight}
            onChange={(e) => includeNextDay(e.target.checked)}
          />
          Include the next day’s $0.40 midnight event by mistake
        </label>
        <dl aria-live="polite" aria-atomic="true">
          <div>
            <dt>Ledger · {local.toLocaleString("en-US")} tokens</dt>
            <dd>{usd(local)}</dd>
          </div>
          <div>
            <dt>Observations · $0.10 + $0.05{midnight && " + $0.40"}</dt>
            <dd>{usd(remote)}</dd>
          </div>
          <div>
            <dt>Ledger minus observations</dt>
            <dd>{usd(local - remote)}</dd>
          </div>
        </dl>
      </div>
      <p>
        Compare one workspace with one dedicated Langfuse project. Include the
        opening midnight and exclude the next one. The script rejects a
        difference as small as $0.000001. An empty project cannot prove a match.
      </p>
      <p>
        <a href={usageApp + "#reconcile-a-workspace-with-langfuse"}>
          Run the Langfuse test on GitHub
        </a>{" "}
        with disposable PostgreSQL and Langfuse v4 services, or inspect the{" "}
        <a href={usageApp + "/blob/main/test/langfuse-live.mjs"}>
          three observations
        </a>
        . The workflow needs no cloud credentials.
      </p>
    </section>
  );
}

export function ClerkCheck() {
  return (
    <section id="clerk" className="integration" aria-labelledby="clerk-title">
      <h2 id="clerk-title">Switch Clerk organizations in Next.js</h2>
      <p>
        Clearing the screen protects against a late response. To check access,
        try reading the first chart again after the second one loads. The
        separate Next.js template maps each Clerk organization to a PostgreSQL
        workspace and embeds a token chart.
      </p>
      <div className="comparison">
        <table>
          <caption>Expected iframe reads with the sample usage data</caption>
          <thead>
            <tr>
              <th scope="col">Active organization</th>
              <th scope="col">Input tokens</th>
              <th scope="col">First grant</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Studio North</th>
              <td>47,736,000</td>
              <td>200</td>
            </tr>
            <tr>
              <th scope="row">Paper Supply</th>
              <td>23,868,000</td>
              <td>403</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        <a href={usageApp + "#test-a-clerk-organization-switch"}>
          Run the Clerk browser check
        </a>{" "}
        with one existing development user in both organizations.{" "}
        <code>npm run check:clerk</code> checks both totals and retries the
        first grant before signing out. The default demo uses Better Auth.
      </p>
      <p>
        Removing a member without a workspace switch is a separate test.{" "}
        <a href={usageApp + "#remove-access-from-an-open-clerk-dashboard"}>
          Verify webhook delivery
        </a>{" "}
        while the old dashboard stays open. Without delivery, the grant can
        remain usable until a denied refresh revokes it or its 120 seconds
        expire.
      </p>
    </section>
  );
}
