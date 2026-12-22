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

export function OrderGuide({ single }: { single: boolean }) {
  const page = pages[single ? 1 : 0];
  const other = pages[single ? 0 : 1];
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
            : "Multi-tenant dashboards without a second login"}
        </h1>
        <p className="lede">{page.intro}</p>
        <div className="case-links">
          <a
            className="button primary"
            href="../embedded-orders.tar.gz"
            download
          >
            Download example ↓
          </a>
          <a className="text-link" href={example}>
            Source and tests ↗
          </a>
        </div>
        <section id="example">
          <h2>
            {single
              ? "Try the revenue chart"
              : "Which orders can each customer see?"}
          </h2>
          <p>
            Choose US only. Acme drops from $4,000 to $2,600. Switch to Beta to
            see its single $9,000 order.
          </p>
          <div id="order-sample" data-mode={single ? "chart" : "tenant"}>
            <OrderSample single={single} />
          </div>
          <noscript>
            Enable JavaScript to change the sample. The full app and tests are
            available below.
          </noscript>
          <p className="case-note">
            Public sample · Five synthetic orders in your browser.{" "}
            {single
              ? "This preview uses FlashBoard’s local renderer. Run the app below to measure real network requests."
              : "The preview shows both datasets. Only the downloaded app checks login and enforces row access on the server."}
          </p>
        </section>
        <section id="run">
          <h2>Run the app with SQLite</h2>
          <p>
            Use Node.js 22.20 or newer, npm and Docker with Compose. From a
            fresh directory, run these commands in a macOS or Linux terminal.
            The example installs FlashBoard 0.4.0 from npm and pulls the pinned
            public image.
          </p>
          <pre>
            <code>{setup}</code>
          </pre>
          <p>
            Open the printed loopback URL. Sign in as <code>alex</code> with{" "}
            <code>sample-a</code> for Acme.{" "}
            {single
              ? "Select React chart. You should see only Revenue by country."
              : "The host opens a signed iframe. No second BI login is needed."}{" "}
            Sign out and use <code>bea</code> with <code>sample-b</code> for
            Beta in the same browser.
          </p>
          <p>
            These public accounts are for local testing only. For an application
            login, follow the <a href={docs + "embedding"}>OIDC host guide</a>.
          </p>
        </section>
        {single ? (
          <section id="chart">
            <h2>How do you query just one saved chart?</h2>
            <p>
              The server signs a short-lived session for your exact React
              application origin. Pass its viewer token to the component in
              memory. The service credential stays on the server.
            </p>
            <pre>
              <code>{`import { Chart } from "@flash_board/react";
import "@flash_board/react/styles.css";

export function Revenue({ baseUrl, dashboardId, token }) {
  return (
    <Chart baseUrl={baseUrl} dashboardId={dashboardId}
           token={token} chartId="countries" />
  );
}`}</code>
            </pre>
            <p>
              Look for POST requests ending in <code>/query</code> in DevTools.
              On first mount you should see one query for <code>countries</code>
              , plus a separate metadata read. Filtering to US runs one more
              chart query. The full iframe loads four charts.
            </p>
            <p>
              The chart ID controls layout. The signed dashboard policy controls
              access. A viewer with detail permission can still request the
              orders table even if it is absent from this page. Use a separate
              dashboard for a different audience.
            </p>
          </section>
        ) : (
          <section id="policy">
            <h2>Derive the tenant from the login</h2>
            <p>
              Both accounts use the same dashboard ID. Your backend reads the
              tenant from verified membership on each session request. The
              viewer can narrow the country filter but cannot change the signed
              tenant.
            </p>
            <pre>
              <code>{`const session = await admin.createEmbed(dashboardId, {
  allowedOrigins: [baseUrl],
  accessKey: login.accessKey,
  expiresIn: 300,
  rowFilters: [
    { field: "tenant_id", op: "eq", value: login.tenant }
  ],
  permissions: login.summary ? {} : {
    filters: true, details: true, exportCsv: true
  }
});`}</code>
            </pre>
            <p>
              Return only the short-lived iframe URL to the host page. On
              sign-out, revoke the login’s sessions and unmount the iframe. For
              React, sign the app origin instead of the iframe origin.
            </p>
            <h2>How do you test for cross-tenant data leaks?</h2>
            <p>
              In Acme, filter to US and export Orders. The CSV should contain
              only orders 1 and 3. Select <strong>Restrict to summary</strong>.
              Acme returns to $4,000. The table and export controls disappear,
              and requesting orders with the new viewer token returns HTTP 403.
            </p>
          </section>
        )}
        <section id="verify">
          <h2>Verify the result on desktop and mobile</h2>
          <p>
            Stop the host with Ctrl+C. Run the browser checks in the same
            directory while Docker stays up.
          </p>
          <pre>
            <code>{`npx playwright install chromium
npm test
npm run stop`}</code>
          </pre>
          <p>
            At 1440 and 390 pixels, the{" "}
            <a href={repo + "/blob/main/examples/embedded-orders/verify.mjs"}>
              browser test
            </a>{" "}
            compares SQLite totals, checks the filtered CSV, counts React
            queries and confirms the service rejects revoked access.{" "}
            <a href={docs + "readiness"}>Review deployment limits</a> before
            using customer data. When you change the dashboard,{" "}
            <a href="../analytics-as-code/">review the diff in Git</a> and
            repeat these checks against the draft before publishing.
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
