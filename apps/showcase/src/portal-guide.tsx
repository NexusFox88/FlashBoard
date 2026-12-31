import React, { useEffect, useState } from "react";
import { Header, Footer, Copy } from "./showcase";
import { docs, pages, repo } from "./content";
function ExistingApp() {
  const preview = "npx --yes @flash_board/cli@0.8.1 add chart --demo";
  return (
    <section id="existing-app">
      <h2>Add analytics to an existing Next.js app</h2>
      <p>
        If your app already checks workspace membership, you can run queries
        inside a Next.js route with{" "}
        <a href="../nextjs-embedded-analytics/">
          your Drizzle or Prisma client
        </a>
        . No separate BI server is required. In the{" "}
        <a href="../sdk-sandbox/">multi-tenant dashboard sandbox</a>, switch
        accounts and inspect the SQL parameters. Then revoke access and check
        that the next request runs no dashboard queries.
      </p>
      <h3>Preview a chart with the standalone service</h3>
      <p>
        For a separately hosted dashboard, try this example in Next.js App
        Router or Vite React with an npm lockfile. The command downloads the CLI
        and lists proposed files. Stop here to cancel.
      </p>
      <div className="mcp-code">
        <pre>
          <code>{preview}</code>
        </pre>
        <Copy value={preview} label="Copy preview command" />
      </div>
      <p>
        Use Node.js 22.20+. Applying the sample requires Docker Compose and an
        available port. The chart uses five SQLite orders. Your existing routes
        and root lockfile stay intact.
      </p>
      <video
        className="inline-install"
        aria-label="Add and remove a revenue chart in Next.js"
        controls
        playsInline
        preload="metadata"
        width="1280"
        height="720"
        poster="../add-app.jpg"
      >
        <source src="../add-app.mp4" type="video/mp4" />
        <source src="../add-app.webm" type="video/webm" />
        <track
          kind="captions"
          srcLang="en"
          label="English"
          src="../add-app.vtt"
        />
      </video>
      <details>
        <summary>38 seconds · Read the walkthrough</summary>
        <p>
          Review the new analytics page, session route and flashboard directory.
          Append <code>--apply</code> and the reviewed digest. Test the handler,
          build the app and run <code>run-app</code>. The session route returns
          401 until you sign in.
        </p>
        <p>
          As Ada, check $4,000 and filter to the US for $2,600. Ben sees $9,000.
          Signing out invalidates the previous login. Stop the host, preview{" "}
          <code>undo</code> and confirm the new digest. Files you edited stay in
          place.
        </p>
      </details>
      <p>
        <a href={docs + "cli-workflow#add-analytics-to-an-existing-app"}>
          Apply the plan and connect your login →
        </a>
      </p>
    </section>
  );
}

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
// In a client component
return <ResultSwitch
  label="Revenue by country" dimension="Country" metric="Revenue"
  rows={rows.map(r => ({
    name: String(r.country),
    value: r.revenue == null ? null : Number(r.revenue)
  }))}
/>`;
const install =
  "npx shadcn@4.24.1 add https://nexusfox88.github.io/FlashBoard/r/result-switch.json";
const money = (n: number) => "$" + n.toLocaleString("en-US");
const sample = [
  {
    name: "Acme",
    owner: "Ada",
    rows: [
      { name: "GB", value: 1400 },
      { name: "US", value: 2600 },
    ],
  },
  {
    name: "Beta",
    owner: "Ben",
    rows: [
      { name: "GB", value: 3800 },
      { name: "US", value: 5200 },
    ],
  },
];
type Switch =
  typeof import("../../../examples/next-postgres/app/RevenueViews").RevenueViews;
function Receipt() {
  const [tenant, setTenant] = useState(0);
  const [market, setMarket] = useState("");
  const [Switch, setSwitch] = useState<Switch>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    import("../../../examples/next-postgres/app/RevenueViews").then(
      (m) => setSwitch(() => m.RevenueViews),
      () => setFailed(true),
    );
  }, []);
  const account = sample[tenant];
  const rows = account.rows.filter((r) => !market || r.name === market);
  return (
    <div className="receipt">
      <div className="receipt-toolbar">
        <div className="mcp-switch" role="group" aria-label="Sample customer">
          {sample.map((customer, i) => (
            <button
              key={customer.name}
              onClick={() => {
                setTenant(i);
                setMarket("");
              }}
              aria-pressed={i === tenant}
            >
              {customer.name}
            </button>
          ))}
        </div>
        <select
          aria-label="Chart market"
          value={market}
          onChange={(e) => setMarket(e.target.value)}
        >
          <option value="">All markets</option>
          <option>GB</option>
          <option>US</option>
        </select>
      </div>
      <div className="receipt-grid">
        <div>
          <small>Order revenue</small>
          <output aria-live="polite">
            {money(rows.reduce((sum, r) => sum + r.value, 0))}
          </output>
          <small>
            {account.owner} · {account.name}
          </small>
        </div>
        {Switch ? (
          <Switch
            rows={rows}
            label="Revenue by country"
            dimension="Country"
            metric="Revenue"
            format={money}
          />
        ) : (
          <div className="receipt-fallback">
            {rows.map((r) => (
              <p key={r.name}>
                {r.name} · {money(r.value)}
              </p>
            ))}
            {failed && <small>Chart unavailable. Reload to try again.</small>}
          </div>
        )}
      </div>
      <div className="receipt-foot">
        <span>Sample rows · in memory · no server requests</span>
        <a href="#run">Check SQL counts ↓</a>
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
          {custom ? "React  /  ECharts + Recharts" : "Next.js  /  PostgreSQL"}
        </div>
        <h1>{entry.headline}</h1>
        <p className="lede">
          {custom
            ? "Call FlashBoard’s queryAnalytics once. Switch between ECharts, Recharts and a table without fetching the rows again. Check the PostgreSQL statement count before and after switching views."
            : "Use your existing login to scope a dashboard to each customer. A Next.js App Router handler issues a five-minute session. PostgreSQL credentials stay out of React and your coding agent’s workspace."}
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
        <Receipt />
        <p className="mcp-note">
          Switch between chart and table. Then select US and change customers.
          This preview filters local rows. The app fetches a fresh result for
          each market or account change. The download runs the same checks
          against PostgreSQL.
        </p>
        {!custom && <ExistingApp />}
        <section id="install-chart">
          <h2>Install the ECharts and table switch</h2>
          <p>
            Already have grouped rows in React? Run this in a shadcn project.
            You get two TypeScript files and Apache ECharts 6. The component
            accepts rows and makes no requests.
          </p>
          <div className="mcp-code">
            <pre>
              <code>{install}</code>
            </pre>
            <Copy value={install} label="Copy chart install command" />
          </div>
          <p>
            <a href="../r/result-switch.json">Inspect the registry item</a> or{" "}
            <a href={source + "/app/result-switch.tsx"}>read the source</a>.
            Pass the same authorized rows to both views. Use the{" "}
            <a href={docs + "query-analytics"}>queryAnalytics example</a> for a
            FlashBoard metric.
          </p>
        </section>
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
              chart-to-table round trips add zero. Selecting US adds one, and
              switching to Ben resets the filter and adds one more. The iframe
              has its own queries, so we test it separately.
            </p>
            <p>
              Check the <a href={docs + "api"}>API and SDK reference</a> for the
              allowed request shape. To trace a total,{" "}
              <a href={docs + "explanations"}>inspect its metric definition</a>{" "}
              before changing the query.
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
            <h2>How do I reuse an existing Next.js login?</h2>
            <p>
              In your App Router POST handler, verify the session cookie and
              look up the active team on the server. Return 401 for a missing
              login and 403 for a former member. The browser sends the requested
              view. The server supplies the tenant identifier.
            </p>
            <p>
              Try the same US filter with both accounts. In PostgreSQL, Acme has
              two US orders worth $1,600 and $1,000. Beta has one worth $5,200.
              An unscoped query would return $7,800. The first customer should
              see $2,600.
            </p>
            <pre>
              <code>{`SELECT tenant, SUM(amount) AS revenue
FROM orders
WHERE country = 'US'
GROUP BY tenant
ORDER BY tenant;`}</code>
            </pre>
            <p>
              Run this cross-check only on the five fixture orders. For your own
              data,{" "}
              <a href={docs + "quickstart"}>register a read-only connection</a>{" "}
              and <a href={docs + "sql"}>model a SQL dataset</a> that retains
              the tenant column. Apply the mandatory restriction before
              aggregation.
            </p>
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
            Prefer HTTP? Run <code>node run.mjs --http</code> in the extracted
            project. The{" "}
            <a href={docs + "viewer-http"}>curl, Node and Python examples</a>{" "}
            check the same revenue, revoke the session and verify a 403. See{" "}
            <a href={docs + "analytics-catalog"}>the viewer catalog</a> or
            install{" "}
            <a href="https://www.npmjs.com/package/@flash_board/client">
              the client
            </a>{" "}
            for your own UI.
          </p>
          <p>
            Choose Ada, switch to the table, then select US. The custom total
            changes from $4,000 to $2,600. The separate iframe still covers all
            markets. Choose Ben to clear the filter and load $9,000. Press
            Ctrl+C to stop the sample.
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
                    ["Filter by US", "1 POST · 1 SQL aggregate"],
                    ["Switch customer", "1 POST · 1 SQL aggregate"],
                    ["Hidden metric", "403"],
                  ]
                : [
                    ["Server secrets found in browser traffic", "0 of 7"],
                    ["Ada · Acme", "$4,000"],
                    ["Ben · Beta", "$9,000"],
                    ["US only · Acme / Beta", "$2,600 / $5,200"],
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
            For a first run without PostgreSQL,{" "}
            <a href={docs + "first-dashboard"}>embed five SQLite orders</a>.
            When you bring your own data,{" "}
            <a href={docs + "analytics-tests"}>
              test tenant totals and access denials
            </a>{" "}
            before publishing.
          </p>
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
