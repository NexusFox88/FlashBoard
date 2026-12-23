import React from "react";
import { docs, repo, pages, site } from "./content";
import { Header, Footer } from "./showcase";
import { OrderSample } from "./order-sample";

const example = repo + "/tree/main/examples/embedded-orders";
const download = site + "embedded-orders.tar.gz";
const setup = `curl -fLO ${download}
mkdir embedded-orders && cd embedded-orders
tar -xzf ../embedded-orders.tar.gz
npm ci && npm run setup && npm start`;

const source = repo + "/blob/main/examples/embedded-orders/";

function Requests() {
  return (
    <section id="chart">
      <h2>What does one React chart load?</h2>
      <p>
        In FlashBoard 0.4.0, the orders dashboard has four saved charts. Our
        React page mounts just <strong>Revenue by country</strong>. Here’s what
        Chromium sent to the dashboard API with the same Acme login.
      </p>
      <table className="case-data">
        <caption>New POST requests per action</caption>
        <thead>
          <tr>
            <th scope="col">View</th>
            <th scope="col">Metadata</th>
            <th scope="col">Chart queries</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Full iframe</th>
            <td>1</td>
            <td>4</td>
          </tr>
          <tr>
            <th scope="row">React mount</th>
            <td>1</td>
            <td>1</td>
          </tr>
          <tr>
            <th scope="row">Filter to US</th>
            <td>0</td>
            <td>1</td>
          </tr>
        </tbody>
      </table>
      <p>
        Open DevTools → Network. Wait for the iframe to finish, clear the log,
        then select <strong>React chart</strong>. Look for these POST paths
        under <code>/api/dashboards/{"{id}"}</code>.
      </p>
      <pre>
        <code>{`/read                     dashboard metadata
/charts/countries/query   GB $1,400 · US $2,600

# Set Country to US
/charts/countries/query   US $2,600`}</code>
      </pre>
      <p>
        The host also calls <code>/session/chart</code> to get a viewer session.
        The counts above exclude that call, static files and CORS preflights.
        They measure browser traffic for this production React build. Database
        statements, latency and cost need separate measurements.
      </p>
      <h2>Mount the saved chart on your orders page</h2>
      <p>
        Your server checks the login and signs a five-minute session for the
        exact React origin. Pass the viewer token in memory. Keep the service
        credential on the server. The{" "}
        <a href={source + "app.jsx"}>working component</a> reuses the saved
        metric and filters.
      </p>
      <pre>
        <code>{`import { Chart } from "@flash_board/react";
import "@flash_board/react/styles.css";

export function Revenue({ baseUrl, dashboardId, token }) {
  return (
    <Chart
      baseUrl={baseUrl}
      dashboardId={dashboardId}
      token={token}
      chartId="countries"
    />
  );
}`}</code>
      </pre>
      <h2>Can this viewer still read the orders table?</h2>
      <p>
        Yes. With order access, a direct request for the absent table returned{" "}
        <strong>HTTP 200</strong>. The chart ID picks what to render. The
        session controls what the viewer can read.{" "}
        <a href="../multi-tenant-analytics/#policy">Revoke detail access</a> and
        the same request returns 403. Use a separate dashboard when an audience
        should only have access to selected charts.
      </p>
      <h2>React, iframe or headless?</h2>
      <p>
        Choose <strong>React</strong> for a saved chart beside a product action.
        Choose an <strong>iframe</strong> for the whole dashboard with its own
        controls. If you need to design every mark, axis and tooltip, use the{" "}
        <a href={repo + "/tree/v0.4.0/examples/analytics"}>
          headless metric example
        </a>{" "}
        and render the authorized results in your own library.
      </p>
    </section>
  );
}

function Revocation() {
  return (
    <section id="policy">
      <h2>Can a revoked session still read order details?</h2>
      <p>
        Alex has the dashboard open when Acme removes access to individual
        orders. The table disappears. To check the change, repeat the same
        request with the token that loaded the data.
      </p>
      <table className="case-data">
        <caption>POST …/charts/orders/query · FlashBoard 0.4.0</caption>
        <thead>
          <tr>
            <th scope="col">Acme session</th>
            <th scope="col">Before</th>
            <th scope="col">After</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Original viewer</th>
            <td>200</td>
            <td>403</td>
          </tr>
          <tr>
            <th scope="row">Second grant for this login</th>
            <td>200</td>
            <td>403</td>
          </tr>
          <tr>
            <th scope="row">New summary viewer</th>
            <td>—</td>
            <td>403</td>
          </tr>
        </tbody>
      </table>
      <p>
        Both old grants returned 403 in this run. The test accepts 401 or 403
        for revoked grants. The new session must return 403 for details while
        the full Acme total stays visible at <strong>$4,000</strong>.
      </p>
      <h2>Where does the tenant come from?</h2>
      <p>
        The <a href={source + "server.mjs"}>host server</a> maps the signed-in
        account to a tenant and stores that membership behind an HttpOnly
        cookie. Both customers use the same dashboard. The browser can narrow
        Country to US. Asking for Beta in the session request as Alex still
        returns only Acme rows.
      </p>
      <pre>
        <code>{`const session = await admin.createEmbed(dashboardId, {
  accessKey: login.accessKey,
  expiresIn: 300,
  allowedOrigins: [iframe ? baseUrl : origin],
  rowFilters: [
    { field: "tenant_id", op: "eq", value: login.tenant }
  ],
  permissions: login.summary ? {} : {
    filters: true, details: true, exportCsv: true
  }
});`}</code>
      </pre>
      <p>
        <a href={docs + "allowed-origins"}>Choose the origin</a> of the page
        making the query. For the iframe, use the dashboard origin. For React,
        use the application origin. When you{" "}
        <a href={docs + "create-embed-session"}>issue a viewer session</a>, give
        each login its own random <code>accessKey</code> so the host can revoke
        all its grants together.
      </p>
      <h2>What happens during a role change?</h2>
      <p>
        Choose <strong>Restrict to summary</strong>. The host unmounts the view,
        records the downgrade and waits for revocation before requesting a new
        session.
      </p>
      <pre>
        <code>{`login.summary = true;
await admin.revokeEmbedSessions(dashboardId, {
  accessKey: login.accessKey
});`}</code>
      </pre>
      <p>
        What if a full-access session was still being created? After issuance,
        the server rechecks the login and role. If either changed, it revokes
        that specific session and withholds it from the browser.
      </p>
      <p>
        The button changes one local login. In your app,{" "}
        <a href={docs + "revoke-user-access"}>revoke access on every device</a>{" "}
        when membership changes and notify open tabs to clear stale views. Check{" "}
        <a href={docs + "export-permissions"}>CSV permissions</a> before each
        download. Revocation cannot erase a file the customer already saved.
      </p>
    </section>
  );
}

export function OrderGuide({ single }: { single: boolean }) {
  const page = pages[single ? 1 : 0];
  const other = pages[single ? 0 : 1];
  const film = "../" + page.film;
  return (
    <>
      <Header base="../" />
      <main className="field-guide">
        <div className="eyebrow">
          FlashBoard　/　{single ? "React" : "Multi-tenant analytics"}
        </div>
        <h1>
          {single
            ? "Embed one React chart without an iframe"
            : "Revoke access to a multi-tenant dashboard"}
        </h1>
        <p className="lede">
          {single
            ? "How many queries does one chart need? In our four-chart example, React made one chart query and one metadata read. Filtering to US added one chart query."
            : "Can Alex still read orders after a role change? We revoked the old sessions and issued a summary-only one. Both the old and new sessions got HTTP 403 for details."}
        </p>
        <div className="case-links">
          <a className="button primary" href="#run">
            Run the example ↓
          </a>
          <a href="#example">Try the data</a>
        </div>
        <figure id="watch" className="case-film">
          <video
            controls
            playsInline
            preload="none"
            poster={film + ".jpg"}
            width="1600"
            height="900"
            aria-label={page.headline}
          >
            <source src={film + ".mp4"} type="video/mp4" />
            <source src={film + ".webm"} type="video/webm" />
            <track
              kind="captions"
              src={film + ".vtt"}
              srcLang="en"
              label="English"
            />
          </video>
          <figcaption>18 seconds · App screens and test results</figcaption>
        </figure>
        {single ? <Requests /> : <Revocation />}
        <section id="example">
          <h2>
            {single
              ? "Try the country filter"
              : "Check the CSV against five orders"}
          </h2>
          <p>
            Choose <strong>US only</strong>. Acme drops from $4,000 to $2,600.{" "}
            {single
              ? "The GB bar disappears."
              : "Export the CSV. Order 1 is $1,200 and order 3 is $1,400. If order 5 appears, tenant isolation has failed even if the total looks right."}{" "}
            Switch to Beta to see its single $9,000 order.
          </p>
          <div id="order-sample" data-mode={single ? "chart" : "tenant"}>
            <OrderSample single={single} />
          </div>
          <noscript>
            Enable JavaScript to change the sample. The full app and tests are
            available below.
          </noscript>
          <p className="case-note">
            This public preview contains all five synthetic orders in your
            browser.{" "}
            {single
              ? "Use the downloaded app to measure network requests."
              : "Run the app below to test server-side enforcement."}
          </p>
        </section>
        <section id="run">
          <h2>Run the example with SQLite</h2>
          <p>
            Use macOS or Linux with Node.js 22.20+, npm and Docker Compose.{" "}
            <a href="../embedded-orders.tar.gz" download>
              Download the example
            </a>{" "}
            or run these commands in a fresh directory. Setup installs
            FlashBoard 0.4.0 from npm and pulls the{" "}
            <a href={source + "setup.mjs"}>pinned public image</a>.{" "}
            <a href={example}>Inspect the source and tests ↗</a>
          </p>
          <pre>
            <code>{setup}</code>
          </pre>
          <ol>
            <li>
              Open the printed loopback URL. Sign in as <code>alex</code> with{" "}
              <code>sample-a</code>. The iframe shows Acme’s $4,000 without a
              second login.
            </li>
            {single ? (
              <>
                <li>
                  Clear the Network panel. Select <strong>React chart</strong>.
                  Find one metadata read and one chart query.
                </li>
                <li>
                  Enter US in Country. Check for one more query and $2,600. If
                  other chart IDs appear, check whether the iframe is still
                  mounted.
                </li>
              </>
            ) : (
              <>
                <li>
                  Enter US in Country. Download Orders as CSV. Check for exactly
                  IDs 1 and 3.
                </li>
                <li>
                  Select <strong>React chart</strong>, then{" "}
                  <strong>Restrict to summary</strong>. Return to{" "}
                  <strong>Dashboard iframe</strong>. Expect $4,000 without the
                  table, filter or CSV controls.
                </li>
              </>
            )}
            <li>
              Sign out. In the same browser, sign in as <code>bea</code> with{" "}
              <code>sample-b</code>. Only Beta’s $9,000 order should appear.
            </li>
          </ol>
          <p>
            These accounts are public fixtures. Replace them with{" "}
            <a href={docs + "embedding"}>your application login</a> before using
            private data.
          </p>
        </section>
        <section id="verify">
          <h2>Repeat the browser test</h2>
          <p>
            Stop the host with Ctrl+C and keep Docker running. In the same
            directory, run the{" "}
            <a href={source + "verify.mjs"}>Playwright test</a> at 1440 and 390
            pixels.
          </p>
          <pre>
            <code>{`npx playwright install chromium
npm test
npm run stop`}</code>
          </pre>
          <p>
            {single ? (
              <>
                Each JSON line lists the paths under <code>mount</code> and{" "}
                <code>filter</code>. Check for one article, zero iframes and no
                requests for the other three charts.
              </>
            ) : (
              <>
                Read <code>csvIds</code> and <code>orders</code> in each JSON
                line. The test replays detail requests with actual viewer
                grants. A successful read after revocation fails the test.
              </>
            )}
          </p>
          <p>
            Before deploying, <a href={docs + "readiness"}>review the limits</a>
            . When a metric changes,{" "}
            <a href="../analytics-as-code/">review the diff in Git</a> and
            repeat the checks against the draft.
          </p>
          <div className="case-links">
            <a href={"../" + other.slug + "/"}>{other.name} →</a>
            <a href={docs + (single ? "react-embedding" : "embedding")}>
              {single ? "React API" : "iframe integration"} ↗
            </a>
          </div>
        </section>
      </main>
      <Footer base="../" />
    </>
  );
}
