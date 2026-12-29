import React from "react";
import { version } from "../package.json";
import { Header, Footer, Copy } from "./showcase";
import { docs, repo, pages } from "./content";

const starter = repo + "/tree/main/examples/supabase";
const files = repo + "/blob/main/examples/supabase/";
const install = "npm ci\nnpx playwright install chromium\nnpm test\nnpm start";
function Snippet({ text }: { text: string }) {
  return (
    <div className="mcp-code">
      <pre>
        <code>{text}</code>
      </pre>
      <Copy label="Copy example" value={text} />
    </div>
  );
}

function TenantGuide() {
  return (
    <>
      <section>
        <h2>Which team is allowed to see these orders?</h2>
        <p>
          Ada belongs to Acme. Her authenticated Data API request can read only
          Acme’s orders. Ben belongs to Beta. Cam can sign in but has no
          membership, so the application must stop before issuing a viewer
          session.
        </p>
        <p>
          The <a href={files + "orders.sql"}>SQL fixture</a> enables row-level
          security on both tables. Each user can see only their membership.
          Orders are visible to the team returned by that lookup.
        </p>
        <Snippet
          text={`create policy own_orders on public.orders
for select to authenticated using (
  tenant in (
    select tenant from public.memberships
    where user_id = (select auth.uid())
  )
);`}
        />
        <p>
          Use this policy with the fixture’s grants and membership policy. The{" "}
          <a href="https://supabase.com/docs/guides/database/postgres/row-level-security">
            Supabase RLS guide
          </a>{" "}
          explains how the Data API gets the user ID.
        </p>
      </section>
      <section>
        <h2>Why does FlashBoard need a second check?</h2>
        <p>
          A direct PostgreSQL connection uses a reporting role. It has read
          access to both teams’ orders and never receives Ada’s Supabase JWT.
          Without an explicit tenant restriction, a valid reporting query could
          add the two totals together.
        </p>
        <ol>
          <li>
            In the{" "}
            <a href={files + "app/api/revenue/route.js"}>Next.js route</a>,
            verify the access token with <code>auth.getUser</code>. Read the
            membership with the same user’s token, under RLS.
          </li>
          <li>
            Reject missing membership and any browser-supplied tenant. Issue a
            60-second viewer grant with the team from that lookup.
          </li>
          <li>
            Query one saved chart. Recheck membership before returning totals,
            then revoke the grant even on error.
          </li>
        </ol>
        <Snippet
          text={`const grant = await api.createEmbed(dashboardId, {
  allowedOrigins: [appOrigin],
  rowFilters: [{ field: "tenant", op: "eq", value: tenant }],
  expiresIn: 60
})`}
        />
        <p>
          Remove Ada’s membership during the test. Her next read must return 403
          and remove the chart. Values already delivered remain visible until
          the host clears them. See{" "}
          <a href={docs + "row-level-security"}>row policies</a> and{" "}
          <a href={docs + "revoke-embed-session"}>session revocation</a>.
        </p>
      </section>
    </>
  );
}
function ChartGuide() {
  return (
    <>
      <section>
        <h2>Return twelve totals instead of raw orders</h2>
        <p>
          The <a href={files + "provision.mjs"}>saved chart</a> groups orders by
          month and country. FlashBoard sums the amount after applying the
          tenant restriction. In the{" "}
          <a href={files + "app/api/revenue/route.js"}>server route</a>, the
          scoped viewer calls <code>queryChart</code>. The client component only
          receives the resulting monthly totals.
        </p>
        <Snippet
          text={`const { rows } = await viewer.queryChart(
  dashboardId, "monthly", []
)
// Acme, January
// { month: 1, country: "US", revenue: 250 }
// { month: 1, country: "GB", revenue: 130 }`}
        />
        <p>
          Use <a href={docs + "query-chart"}>the chart query reference</a> to
          build the viewer. Never put the issuer token in a React bundle.
        </p>
      </section>
      <section>
        <h2>Keep the selected market in React</h2>
        <p>
          The <a href={files + "components/report.jsx"}>report component</a>{" "}
          pivots six pairs of rows into six points. January becomes{" "}
          <code>{'{ month: "Jan", US: 250, GB: 130 }'}</code>. Mount a bar for
          each visible market.
        </p>
        <Snippet
          text={`<BarChart data={points}>
  <XAxis dataKey="month" />
  {markets.map(key => (
    <Bar key={key} dataKey={key}
      fill={\`var(--color-\${key})\`} />
  ))}
</BarChart>`}
        />
        <p>
          Filtering locally works because this fixture has a complete result and
          each team can see both markets. For a restricted market, enforce it on
          the server. For a partial page, request an aggregate before displaying
          a total.
        </p>
        <h2>Count the requests</h2>
        <p>
          In the local app, filter the Network tab to <code>/api/revenue</code>.
          After login there is one read. Choose US, select Table and return to
          Chart. The <a href={files + "verify.mjs"}>browser test</a> requires
          zero extra reads. Refresh performs a new membership check and query.
          The public preview below uses static rows throughout.
        </p>
      </section>
    </>
  );
}
function UiGuide() {
  return (
    <>
      <section>
        <h2>Take the component or the whole starter</h2>
        <p>
          Already have authorized task data in React? Install the{" "}
          <a href={repo + "/tree/main/examples/task-analytics"}>
            task analytics block
          </a>{" "}
          for weekly completions, open work and assignments. It runs in your
          browser and exports CSV.
        </p>
        <Snippet text="npx shadcn@4.24.1 add https://nexusfox88.github.io/FlashBoard/r/task-analytics.json" />
        <p>
          Already using shadcn/ui? Copy{" "}
          <a href={files + "components/report.jsx"}>Report</a> and use your
          existing Card, Chart and Table imports. The{" "}
          <a href={starter + "/components/ui"}>supplied components</a> use the
          new-york-v4 registry with local imports and a spacing adjustment. Keep
          the MIT notice. The starter uses Recharts 3 and Tailwind CSS 4.
        </p>
        <Snippet
          text={`import { Report } from "./components/report"
import sample from "./sample.json"

export default function Example() {
  return <Report key="acme" data={sample.acme} />
}`}
        />
        <p>
          The <a href={files + "sample.json"}>sample prop</a> contains six
          months, two markets and only one selected team. In your application,
          pass rows authorized by the server and change the component key on
          identity changes. Unmount the old report before fetching another team.
        </p>
        <h2>What should change on a phone?</h2>
        <p>
          At 390 pixels the market switch moves below the legend. The total
          remains visible above the fold. Choose Table for exact values without
          relying on color or hover. The same selection survives a
          chart-to-table switch.
        </p>
      </section>
      <section>
        <h2>Deploy the UI separately</h2>
        <p>
          <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FNexusFox88%2FFlashBoard%2Ftree%2Fmain%2Fexamples%2Fsupabase">
            Deploy the preview on Vercel ↗
          </a>{" "}
          or import the repository using <code>examples/supabase</code> as the
          root. Select Vite, build with <code>npm run preview:build</code> and
          serve <code>dist</code>. Both teams’ synthetic rows are public. No
          secrets or database are needed.
        </p>
        <p>
          For real logins use the separate{" "}
          <a href="../supabase-embedded-analytics/">Supabase integration</a>.
          Replace fixture credentials and the in-memory login store before
          deployment.
        </p>
      </section>
    </>
  );
}
function Compare() {
  return (
    <>
      <section id="comparison">
        <h2>What belongs inside your product?</h2>
        <p>
          <a href="../agent-friendly-embedded-bi/">
            Compare real MCP writes and tenant queries
          </a>{" "}
          in FlashBoard, Superset and Metabase.{" "}
          <a href="../zh/agent-friendly-embedded-bi/" lang="zh-Hans">
            中文实测
          </a>
        </p>
        <p>
          Imagine a billing page with one chart and a download button. Your team
          owns the login. A customer who loses access should fail the next read.
          Which pieces do you want to operate?
        </p>
        <table className="case-data">
          <thead>
            <tr>
              <th>Option</th>
              <th>Best fit</th>
              <th>Check first</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>FlashBoard</td>
              <td>App-owned components and reviewed definitions</td>
              <td>Single-writer operation and host authorization</td>
            </tr>
            <tr>
              <td>Metabase</td>
              <td>BI authors building reusable dashboard content</td>
              <td>Guest embed or paid modular React SDK</td>
            </tr>
            <tr>
              <td>Superset</td>
              <td>Teams with a Superset dashboard catalog</td>
              <td>Guest token service and iframe deployment</td>
            </tr>
          </tbody>
        </table>
        <p className="case-note">
          Compare the same signed-in billing page. The{" "}
          <a href={repo + "/releases/tag/v" + version}>
            FlashBoard {version} release
          </a>{" "}
          includes a local iframe example. The Supabase example pins its service
          image by digest in Compose. The other entries use vendor
          documentation, with no performance comparison.
        </p>
      </section>
      <section>
        <h2>Which part should your team own?</h2>
        <p>
          For a dashboard your analysts already maintain, start with the
          existing catalog. For a single metric inside your UI, compare a
          <a href="../react-embedded-analytics/#example"> React chart</a> with a{" "}
          <a href="../headless-embedded-analytics/#query">headless query</a>. If
          the app already has authorized rows, try the{" "}
          <a href="../headless-embedded-analytics/#install-chart">
            standalone table switch
          </a>{" "}
          before deploying a service.
        </p>
        <p>
          Check the exact package and edition you would deploy. In every path,
          remove a viewer’s access and repeat the query and CSV export. Record
          whether the next request fails and what the user can still see.
        </p>
      </section>
      <section>
        <h2>When to keep Metabase</h2>
        <p>
          If analysts already own your dashboards, start with{" "}
          <a href="https://www.metabase.com/docs/latest/embedding/guest-embedding">
            guest embedding
          </a>
          . Review{" "}
          <a href="https://www.metabase.com/docs/latest/embedding/parameters">
            locked parameters
          </a>{" "}
          for the tenant boundary. For standalone React components, Metabase
          lists its{" "}
          <a href="https://www.metabase.com/docs/latest/embedding/sdk/introduction">
            modular SDK
          </a>{" "}
          on Pro and Enterprise. Check the current plan and branding terms for
          your deployment.
        </p>
        <p>
          Consider FlashBoard if the unit you want to ship is{" "}
          <a href="../react-embedded-analytics/">one React chart</a> or an
          aggregate for your existing UI, and your application can operate the
          session endpoint. Moving requires translating datasets, metrics and
          grants. There is no automatic dashboard import.
        </p>
      </section>
      <section>
        <h2>When to keep Apache Superset</h2>
        <p>
          If you already maintain a chart catalog and want to reuse it in an
          iframe, evaluate{" "}
          <a href="https://superset.apache.org/docs/using-superset/embedding/">
            Superset embedding
          </a>
          . Its{" "}
          <a href="https://github.com/apache/superset/blob/master/superset-embedded-sdk/README.md">
            Embedded SDK
          </a>{" "}
          documents backend guest tokens, allowed domains and row-level filters.
        </p>
        <p>
          For an application that owns every pixel, try{" "}
          <a href="../recharts-embedded-dashboard/">
            Recharts over a saved query
          </a>
          . FlashBoard supports a small set of built-in renderers. Expect to
          implement specialized interactions yourself. If you need active-active
          metadata writers, read the{" "}
          <a href={docs + "readiness"}>deployment constraints</a> before
          committing.
        </p>
      </section>
      <section>
        <h2>Run a two-tenant evaluation</h2>
        <ol>
          <li>
            Sign in to two accounts. Match the chart and the downloaded rows to
            each tenant’s SQL totals.
          </li>
          <li>
            Keep a viewer open while removing access. Record the next request
            status, the time until denial and when the UI clears. Test an
            earlier session separately.
          </li>
          <li>
            Change a shared metric. Record the affected dashboards, review steps
            and rollback result.
          </li>
        </ol>
        <p>
          Use the <a href="../multi-tenant-analytics/">revocation case</a>,{" "}
          <a href="../analytics-as-code/">metric change</a> and{" "}
          <a href="../build-vs-embed/">direct SQL comparison</a> as a starting
          point. Include database, hosting, backups, engineering time and any
          required vendor plan in your cost estimate.
        </p>
      </section>
    </>
  );
}
export function StudioGuide({ slug }: { slug: string }) {
  const page = pages.find((x) => x.slug === slug)!;
  const compare = slug === "open-source-embedded-analytics";
  return (
    <>
      <Header base="../" />
      <main className="field-guide studio-guide" data-studio={slug}>
        <div className="eyebrow">
          {compare ? "Engineering decisions" : page.name}
        </div>
        <h1>{page.headline}</h1>
        <p className="lede">{page.intro}</p>
        {compare ? (
          <Compare />
        ) : (
          <>
            <div className="case-links">
              <a className="button primary" href="#run">
                Run the project ↓
              </a>
              <a href={starter}>View source ↗</a>
            </div>
            <iframe
              className="studio-sample"
              src="../sales-demo/"
              title="Interactive sales preview"
              loading="lazy"
            />
            <p className="mcp-note">
              Public preview with synthetic rows.{" "}
              <a href="../sales-demo/">Open full screen ↗</a>
            </p>
            {slug.startsWith("supabase") ? (
              <TenantGuide />
            ) : slug.startsWith("recharts") ? (
              <ChartGuide />
            ) : (
              <UiGuide />
            )}
            <section id="run">
              <h2>Verify the live data path</h2>
              <p>
                Extract{" "}
                <a href="../supabase.tar.gz" download>
                  the Next.js project
                </a>{" "}
                in an empty directory. Use Node 22.20+ and Docker Compose v2.
                Run these commands in that directory.
              </p>
              <Snippet text={install} />
              <p>
                The test starts disposable Supabase Postgres, Auth, PostgREST
                and FlashBoard containers. It compares the chart against SQL and
                the Data API, attempts a tenant override and replays a
                signed-out session. A fresh set of accounts is created on each
                start.
              </p>
              <p>
                Open the printed URL. Use password <code>sample-only</code>. Ada
                sees $4,000 and Ben sees $9,000. Choose US for $2,600 and $5,200
                respectively. Cam has no membership and gets 403. Stop with
                Ctrl+C.
              </p>
              <p>
                Follow the implementation from{" "}
                <a href="../supabase-embedded-analytics/">Supabase Auth</a> to{" "}
                <a href="../recharts-embedded-dashboard/">Recharts</a> and{" "}
                <a href="../shadcn-dashboard-template/">shadcn/ui</a>.
              </p>
            </section>
          </>
        )}
      </main>
      <Footer base="../" />
    </>
  );
}
