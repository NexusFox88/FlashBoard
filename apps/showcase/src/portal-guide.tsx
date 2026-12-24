import React, { useState } from "react";
import { Header, Footer, Copy } from "./showcase";
import { docs, pages, repo } from "./content";
const source = repo + "/tree/main/examples/next-postgres";
const run = [
  "npm ci",
  "npx playwright install chromium",
  "npm test",
  "npm start",
].join("\n");
const policy = `const login = await requireMembership(request)
const session = await issuer.createEmbed(dashboardId, {
  accessKey: login.keys.iframe,
  allowedOrigins: [serviceOrigin],
  rowFilters: [
    { field: "tenant", op: "eq", value: login.tenant }
  ],
  expiresIn: 300,
  permissions: {}
})`;
const query = `const { rows } = await client.queryAnalytics(dashboardId, {
  viewId, metrics: ["revenue"], dimensions: ["country"],
  orderBy: [{ field: "country", direction: "asc" }]
})
// In the React render function
return table ? <Table rows={rows} /> : <Bars rows={rows} />`;
const money = (n: number) => "$" + n.toLocaleString("en-US");
function Receipt({ custom }: { custom: boolean }) {
  const [beta, setBeta] = useState(false),
    [table, setTable] = useState(false);
  const rows = beta
    ? ([
        ["US", 5200],
        ["GB", 3800],
      ] as const)
    : ([
        ["US", 2600],
        ["GB", 1400],
      ] as const);
  return (
    <div className="receipt">
      <div className="receipt-toolbar">
        <div className="mcp-switch" role="group" aria-label="Sample customer">
          {["Acme", "Beta"].map((name, i) => (
            <button
              key={name}
              onClick={() => setBeta(i === 1)}
              aria-pressed={beta === (i === 1)}
            >
              {name}
            </button>
          ))}
        </div>
        <button className="receipt-alt" onClick={() => setTable(!table)}>
          {table ? "Bar chart" : "Table"}
        </button>
      </div>
      <div className="receipt-grid">
        <div>
          <small>Order revenue</small>
          <output aria-live="polite">{money(rows[0][1] + rows[1][1])}</output>
          <small>{beta ? "Ben · Beta" : "Ada · Acme"}</small>
        </div>
        <div className="receipt-plot" data-table={table}>
          {rows.map(([key, value]) => (
            <div key={key}>
              <span>{key}</span>
              <span>
                {!table && <i style={{ width: (value / 5200) * 100 + "%" }} />}
              </span>
              <b>{money(value)}</b>
            </div>
          ))}
        </div>
      </div>
      <div className="receipt-foot">
        <span>Local illustration</span>
        <span>
          {custom
            ? "One result · two views"
            : "Tenant policy · " + (beta ? "beta" : "acme")}
        </span>
      </div>
    </div>
  );
}
export function PortalGuide({ custom }: { custom: boolean }) {
  const entry = pages[custom ? 6 : 5],
    other = pages[custom ? 5 : 6];
  return (
    <>
      <Header base="../" />
      <main className="field-guide portal-guide" data-custom={String(custom)}>
        <div className="eyebrow">
          {custom ? "React  /  Apache ECharts" : "Next.js  /  PostgreSQL"}
        </div>
        <h1>{entry.headline}</h1>
        <p className="lede">
          {custom
            ? "Call FlashBoard’s queryAnalytics once. Give the rows to ECharts and a React table. Check the PostgreSQL statement count before and after switching views."
            : "Let a coding agent add a dashboard to your SaaS without giving it the database password. Register PostgreSQL in FlashBoard first. Your Next.js backend checks membership and issues a five-minute viewer session."}
        </p>
        <div className="case-links">
          <a className="button primary" href="#run">
            Run the example ↓
          </a>
          <a href={source}>View source ↗</a>
          <a href={docs + (custom ? "query-analytics" : "agent-embedding")}>
            {custom ? "queryAnalytics API" : "Agent setup"} ↗
          </a>
        </div>
        <Receipt custom={custom} />
        <p className="mcp-note">
          Five synthetic orders. The downloadable test checks the same values
          against PostgreSQL at 390 and 1440 pixels.
        </p>
        {custom ? (
          <section id="query">
            <h2>What does the browser get to query?</h2>
            <p>
              Suppose your app already uses ECharts. A saved chart fixes the
              query for you. A headless grant lets your app choose how to group
              a metric. That extra freedom needs an explicit limit.
            </p>
            <p>
              The sample defines revenue as the sum of order amounts, in whole
              dollars. Both the dashboard and the signed session allow only
              revenue, grouped or filtered by country. The private order count
              exists in the model but is absent from the viewer catalog.
              Requesting it returns HTTP 403.
            </p>
            <pre>
              <code>{query}</code>
            </pre>
            <p>
              Read the <a href={source + "/app/page.jsx"}>React component</a>.
              It holds the rows above the renderer switch. The ECharts instance
              is disposed on unmount. On account change the page removes the old
              result before requesting a new session.
            </p>
            <h2 id="sql-count">Does switching views run another SQL query?</h2>
            <p>
              Open the local app with <code>?view=headless</code> to omit the
              iframe. The test counts the reporting role’s revenue aggregates in{" "}
              <code>pg_stat_statements</code>. Loading Ada adds one. Three
              chart-to-table round trips add zero. Switching to Ben adds one.
              The iframe has its own queries, so we test it separately.
            </p>
            <p>
              <a href={source + "/app/ResultSwitch.jsx"}>
                Copy the React component
              </a>{" "}
              to use it with your own rows. It takes no token and has no
              database dependency.
            </p>
            <h2>When should I use a saved chart instead?</h2>
            <p>
              If a customer may see only one fixed breakdown, embed a{" "}
              <a href="../react-embedded-analytics/">saved React chart</a> on a
              dashboard scoped to that audience. A saved chart’s display filters
              do not restrict a new headless query. Keep mandatory row
              restrictions in the signed policy.
            </p>
          </section>
        ) : (
          <section id="session">
            <h2 id="agent-access">What does the coding agent need?</h2>
            <p>
              Give it a registered connection ID and a{" "}
              <a href={docs + "service-credentials"}>
                scoped author credential
              </a>{" "}
              through its private runtime. Keep the issuer in the backend. The
              sample provisions its own fixture, then scans browser documents,
              scripts and API traffic for the seven server-only values used in
              the test.
            </p>
            <p>
              Run the <a href={docs + "cli-workflow"}>CLI workflow</a> or{" "}
              <a href={docs + "mcp-integration"}>connect MCP</a>. A viewer token
              authorizes reads until expiry or revocation. Keep it out of logs.
            </p>
            <h2>Where does the tenant ID come from?</h2>
            <p>
              Ada belongs to Acme. Ben belongs to Beta. Both open the same
              dashboard ID and both have US orders. A country filter alone would
              combine their revenue. The host looks up the tenant for each login
              and signs that restriction into the viewer session.
            </p>
            <pre>
              <code>{policy}</code>
            </pre>
            <p>
              This is the boundary to adapt. Supply your own membership lookup.
              The{" "}
              <a href={source + "/app/api/viewer/route.js"}>
                runnable Route Handler
              </a>{" "}
              uses two local test identities and an opaque, HTTP-only cookie. It
              rejects a customer-supplied tenant with HTTP 400. The database
              role has SELECT access to the sample table. FlashBoard enforces
              the tenant filter at query time, independently of PostgreSQL
              row-level security.
            </p>
            <h2>Why did my iframe stop working when I added a chart?</h2>
            <p>
              Issuing a different grant under the same access key can retire the
              previous session. The iframe and the custom chart here have
              different permissions. Give each its own opaque key per login and
              revoke both on switch or logout. The test replays each previous
              request and requires a 403 while the new account still works.
            </p>
            <h2>When can I hide the loading indicator?</h2>
            <p>
              The iframe can load before PostgreSQL returns any rows.{" "}
              <a href={docs + "iframe-events"}>
                Listen for chart query completion
              </a>{" "}
              to show the result or an error. If a user opens an order and comes
              back,{" "}
              <a href={docs + "deep-links"}>restore their filtered view</a> with
              a private bookmark after checking their access again.
            </p>
          </section>
        )}
        <section id="run">
          <h2>Run both views against PostgreSQL</h2>
          <p>
            Download and extract the{" "}
            <a href="../next-postgres.tar.gz" download>
              Next.js project
            </a>
            . Open that folder with Node 22.20+ and Docker Compose. The test
            pulls a pinned FlashBoard image and PostgreSQL 17. It uses random
            loopback ports and removes its own containers and volumes when it
            finishes.
          </p>
          <div className="mcp-code">
            <pre>
              <code>{run}</code>
            </pre>
            <Copy value={run} label="Copy project commands" />
          </div>
          <p>
            Open the printed URL. Choose Ada, switch the chart to Table, then
            select Ben. Compare the total in the iframe with the custom chart
            above it. Press Ctrl+C to stop the sample.
          </p>
          <table className="case-data">
            <caption>Expected assertions at both widths</caption>
            <thead>
              <tr>
                <th>Check</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {(custom
                ? [
                    ["First grouped query", "1 POST · 1 SQL aggregate"],
                    [
                      "Chart → table → chart",
                      "0 extra POSTs · 0 SQL aggregates",
                    ],
                    ["Switch customer", "1 new POST"],
                    ["Hidden metric", "403"],
                  ]
                : [
                    ["Server secrets found in browser traffic", "0 of 7"],
                    ["Ada · Acme", "$4,000"],
                    ["Ben · Beta", "$9,000"],
                    ["Replay both old grants", "403"],
                    ["Signed out · new grant", "401"],
                  ]
              ).map(([label, value]) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Inspect the <a href="../next-postgres.json">browser results</a>,{" "}
            <a href={source + "/orders.sql"}>five source rows</a> and{" "}
            <a href={source + "/verify.mjs"}>test code</a>. The browser counts
            POSTs to <code>/analytics/query</code>. The separate headless test
            counts PostgreSQL revenue aggregates on the orders table. It
            excludes catalog lookups and does not measure latency.
          </p>
        </section>
        <section>
          <h2>Check team access with a real login</h2>
          <p>
            The{" "}
            <a href="https://github.com/NexusFox88/saas-starter/tree/flashboard-activity">
              Next.js SaaS Starter integration
            </a>{" "}
            uses the starter’s password login, team roles and PostgreSQL
            activity log. We maintain this fork. Run{" "}
            <code>pnpm analytics:test</code> in that project to check the
            results against SQL.
          </p>
          <p>
            On a fresh run, the two owners see four and two events respectively,
            including their sign-ins. The test demotes the first owner while
            their session is still active. The next request returns 403 and
            reloading removes the chart.
          </p>
        </section>
        <section>
          <h2>Bring this into your app</h2>
          <p>
            Replace the test login with your authenticated session and live
            membership checks. Keep the issuer scoped to this connection on the
            backend. Use HTTPS and secure cookies. In production,{" "}
            <a href={docs + "renew-embed-session"}>renew the iframe session</a>{" "}
            before it expires and revoke grants when membership changes. This
            local example uses a single process and omits renewal.
          </p>
          <p>
            <a href={"../" + other.slug + "/"}>{other.headline} →</a>
          </p>
          <p>
            <a
              href={
                docs +
                "embedding" +
                (custom ? "#use-your-own-chart-library" : "")
              }
            >
              Embedding reference ↗
            </a>
          </p>
        </section>
      </main>
      <Footer base="../" />
    </>
  );
}
