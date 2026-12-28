import React from "react";
import { Header, Footer } from "./showcase";
import { site, repo, pages } from "./content";

const source = repo + "/tree/main/examples/build-vs-embed";
const files = repo + "/blob/main/examples/build-vs-embed";
const download = site + "build-vs-embed.tar.gz";
const film = "../build-vs-embed";
type Arm = "direct" | "flashboard";
type Results = {
  calls: { arm: Arm; revision: string; seconds: number }[];
  runs: {
    arm: Arm;
    stage: string;
    setupMs: number;
    registerMs: number;
    checksMs: number;
    passed: string[];
  }[];
  lines: Record<Arm, { gross: number; added: number }> & { host: number };
};

export function BuildGuide({ results: r }: { results: Results }) {
  const pair = (label: string, select: (a: Arm) => string | number) => (
    <tr key={label}>
      <th scope="row">{label}</th>
      <td>{select("direct")}</td>
      <td>{select("flashboard")}</td>
    </tr>
  );
  const run = (a: Arm, stage = "gross") =>
    r.runs.find((x) => x.arm === a && x.stage === stage)!;
  const seconds = (a: Arm, revision: string) =>
    r.calls.find((x) => x.arm === a && x.revision === revision)!.seconds + " s";
  return (
    <>
      <Header base="../" />
      <main className="field-guide study">
        <div className="eyebrow">Engineering study　/　23 December 2026</div>
        <h1>{pages[3].headline}</h1>
        <p className="lede">
          We maintain FlashBoard. For one fixed chart behind an existing login,
          we’d start with direct SQL. Codex wrote 95 lines for SQLite and 171
          for FlashBoard. Both passed the same tests.
        </p>
        <div className="case-links">
          <a href="#run" className="button primary">
            Run both ↓
          </a>
          <a href="#results">View results</a>
        </div>
        <figure id="watch" className="case-film">
          <video
            controls
            playsInline
            preload="none"
            poster={film + ".jpg"}
            width="1600"
            height="900"
            aria-label="Compare two Codex implementations of the same chart"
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
          <figcaption>
            36 seconds · Browser captures and measurements from one paired run
          </figcaption>
        </figure>
        <section id="results">
          <h2>What did Codex have to build?</h2>
          <p>
            A customer wants revenue by country, a US filter and a CSV download.
            The hard question comes after logout. Can a copied viewer ticket
            still read orders?
          </p>
          <p>
            We gave both implementations the same {r.lines.host}-line host, test
            logins, iframe, chart and download button. Each adapter had to issue
            five-minute tickets, scope queries to a tenant, export filtered
            results and revoke every ticket for one login.
          </p>
          <table className="case-data">
            <caption>One Codex run per task and path</caption>
            <thead>
              <tr>
                <th scope="col">Measure</th>
                <th scope="col">Direct SQL</th>
                <th scope="col">FlashBoard</th>
              </tr>
            </thead>
            <tbody>
              {pair("First generation", (a) => seconds(a, "gross"))}
              {pair("Adapter lines", (a) => r.lines[a].gross)}
              {pair("Change to net", (a) => seconds(a, "net"))}
              {pair("Lines replaced", (a) => r.lines[a].added)}
              {pair("Repair prompts", () => 0)}
              {pair("Manual code edits", () => 0)}
              {pair(
                "Failed checks",
                (a) =>
                  r.runs
                    .filter((x) => x.arm === a)
                    .reduce((n, x) => n + 11 - x.passed.length, 0) + " / 33",
              )}
            </tbody>
          </table>
          <p>
            We inspected each of the four outputs before running it. No repair
            prompts or manual patches were needed. Preparing the shared host,
            prompts, SDK notes and test harness took additional work outside the
            generation timer. We did not measure human labor.
          </p>
          <details>
            <summary>How long did the environments take?</summary>
            <table className="case-data">
              <caption>
                Local timings in milliseconds · setup / registration / checks
              </caption>
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Direct</th>
                  <th scope="col">FlashBoard</th>
                </tr>
              </thead>
              <tbody>
                {["gross", "net", "restore"].map((stage, i) =>
                  pair(["Gross", "Net", "Restore"][i], (a) => {
                    const t = run(a, stage);
                    return [t.setupMs, t.registerMs, t.checksMs].join(" / ");
                  }),
                )}
              </tbody>
            </table>
            <p>
              Setup includes a fresh database and host. The service arm also
              starts the published native image via the demo CLI with Docker
              running and the image cached. Registration creates the connection,
              dataset and chart. Checks include Chromium actions and HTTP
              assertions. Zero means less than half a millisecond. These timings
              say little about production query latency.
            </p>
          </details>
        </section>
        <section id="ownership">
          <h2>Why did the service need more code?</h2>
          <p>
            The <a href={files + "/direct-gross.mjs"}>direct adapter</a> uses
            Node’s read-only SQLite API. It keeps tickets in a Map, binds the
            tenant in SQL and serializes CSV. The application owns each of those
            behaviors.
          </p>
          <p>
            The <a href={files + "/flashboard-gross.mjs"}>FlashBoard adapter</a>{" "}
            registers a dataset and a saved chart. It delegates row policies,
            filtered queries, CSV and session revocation to the service. Codex
            also wrapped each signed session in a local ticket and tracked
            revocations in flight. That extra state accounts for part of the
            difference. It was an implementation choice.
          </p>
          <p>
            We intentionally kept the custom chart for both paths. Using the{" "}
            <a href="../react-embedded-analytics/">built-in React component</a>{" "}
            or a hosted dashboard iframe would change the work. This experiment
            measures the backend behind a shared UI.
          </p>
        </section>
        <section id="checks">
          <h2>Try the copied tickets after logout</h2>
          <p>
            Alex sees Acme’s four orders worth $4,000. Filter to the US and
            compare the $2,600 chart with the downloaded file. Bea sees only
            Beta’s $9,000 order. Her GB export contains just the header.
          </p>
          <pre>
            <code>{`Acme signs out       Read    CSV
First ticket          403    403
Second ticket         403    403
Beta stays signed in  200    —`}</code>
          </pre>
          <p>
            The test sent both copied application tickets to the host after
            logout. Both implementations denied all four requests. This checks
            future reads. Already downloaded files remain on the device. The
            test did not replay a raw service token or wait for natural expiry.
            For a direct service test, see{" "}
            <a href="../multi-tenant-analytics/">revoking an open dashboard</a>.
          </p>
        </section>
        <section id="change">
          <h2>Then finance asked us to subtract refunds</h2>
          <p>
            Two refunds reduce Acme to $3,700 and its US total to $2,300. The
            database already exposes a net column. Codex replaced two
            expressions in the direct adapter, one for all markets and one for a
            filtered query. The service adapter changed one metric field.
          </p>
          <pre>
            <code>{`Direct SQL · two queries
− SUM(gross) AS revenue
+ SUM(net) AS revenue

FlashBoard · one saved chart
− field: "gross"
+ field: "net"`}</code>
          </pre>
          <p>
            A shared SQL view could also centralize that change. We restored the
            original modules in clean environments and reran the checks. Both
            returned $4,000. That measures a clean redeploy. For a live
            dependency plan and rollback across two dashboards,{" "}
            <a href="../analytics-as-code/">
              run the separate release experiment
            </a>
            .
          </p>
        </section>
        <section id="decision">
          <h2>When would we add a service?</h2>
          <p>
            <strong>Start with direct SQL</strong> when a team owns one fixed
            screen, one database and a simple authorization model. You have
            fewer moving parts. You also maintain the query, ticket lifetime,
            export behavior and revocation tests.
          </p>
          <p>
            <strong>Evaluate FlashBoard</strong> when a shared metric reaches
            multiple dashboards or changes need a private preview and
            independent approval. Budget for a second process, service
            credentials, backups and upgrades. Version 0.4.0 has a single
            metadata writer. We did not measure a break-even point, long-term
            cost or high availability.
          </p>
        </section>
        <section id="run">
          <h2>Reproduce the comparison</h2>
          <p>
            <a href={download} download>
              Download the complete exercise
            </a>{" "}
            or inspect the <a href={source}>source</a> and{" "}
            <a href="../build-vs-embed.json">recorded results</a>. Start in an
            empty directory with Node 22.20+, Git and Docker Compose.
          </p>
          <pre>
            <code>{`curl -fLO ${download}
mkdir compare && cd compare
tar -xzf ../build-vs-embed.tar.gz
npm ci
npx playwright install chromium
npm test`}</code>
          </pre>
          <p>
            Expect six records with eleven passing groups each. Run{" "}
            <code>node replay.mjs --watch</code> for a visible browser. The
            default run uses the reviewed code and public FlashBoard 0.4.0
            packages and image. No model account is required.
          </p>
          <p>
            For new outputs follow the{" "}
            <a href={files + "/README.md"}>authoring instructions</a>. We used
            Codex CLI 0.162.1 with gpt-6.1-terra at medium effort, Node 24.8.0
            and identical synthetic orders. Each task had a fresh session and
            stack-specific API notes. Direct ran first for gross, FlashBoard
            first for net. We counted nonblank lines including comments after
            Prettier 3.6.2. One pair cannot predict another team’s times.
          </p>
          <p>
            Want to check tenant isolation without running Docker locally?{" "}
            <a href="https://github.com/NexusFox88/nextjs-ai-usage-dashboard#try-the-dashboard-on-github">
              Run the Next.js example in GitHub Actions
            </a>
            . It switches between two sample workspaces and checks that a
            revoked session loses access.
          </p>
          <p>
            Have a separate test app and a read-only database?{" "}
            <a href={repo + "/issues/3"}>
              Volunteer for the independent onboarding study
            </a>
            . The engineering runs above do not count as participants.
          </p>
        </section>
      </main>
      <Footer base="../" />
    </>
  );
}
