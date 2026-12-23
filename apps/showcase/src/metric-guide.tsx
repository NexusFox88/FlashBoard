import React from "react";
import { Header, Footer } from "./showcase";
import { ReviewFilm, Review } from "./metric-review";
import { docs, site, repo, pages } from "./content";

const source = repo + "/tree/main/examples/reviewed-metrics";
const download = site + "reviewed-metrics.tar.gz";

export function MetricGuide() {
  return (
    <>
      <Header base="../" />
      <main className="field-guide">
        <div className="eyebrow">FlashBoard　/　Analytics as code</div>
        <h1>{pages[2].headline}</h1>
        <p className="lede">
          Finance wants revenue after refunds. Codex changes one line. Before
          anyone publishes it, can you tell which customers will see a different
          number?
        </p>
        <div className="case-links">
          <a className="button primary" href="#run">
            Run the example ↓
          </a>
          <a href="#example">Inspect the diff</a>
        </div>
        <div id="watch">
          <ReviewFilm base="../" />
        </div>
        <section id="example">
          <h2>Which dashboards use this metric?</h2>
          <p>
            The Executive and Customer dashboards both ask for{" "}
            <code>revenue</code>. The SQL dataset already computes{" "}
            <code>net = gross - refund</code> per order. Codex proposes a change
            to the column that Revenue sums. Neither dashboard file changes.
          </p>
          <div id="metric-review">
            <Review />
          </div>
          <p>
            Replay the recorded results above. To see the dependency list
            yourself, run these commands in the example’s mapped test project.
            Offline validation checks the files. The read-only plan compares
            them with the service.
          </p>
          <pre>
            <code>{`flashboard validate
flashboard plan test

# Modified    semanticView.orders
# Affected    dashboard.customer
#             dashboard.executive
# Deletions   0`}</code>
          </pre>
          <p>
            The plan knows about registered dependencies. It cannot tell you
            whether a finance report outside FlashBoard still expects gross
            sales. If both definitions matter, add a separate metric and migrate
            one dashboard at a time.
          </p>
        </section>
        <section id="verify">
          <h2>How do you verify the draft without changing live data?</h2>
          <p>
            Start with the{" "}
            <a href={repo + "/blob/main/examples/reviewed-metrics/orders.sql"}>
              five sample orders
            </a>
            . Acme paid $1,200, $800, $1,400 and $600. Subtract two refunds of
            $100 and $200. That gives us an independent expectation of{" "}
            <strong>$3,700</strong>. Beta’s order belongs to another tenant.
          </p>
          <pre>
            <code>{`flashboard preview test dashboard.executive review.json "$PRIVATE_DIR/session.json"`}</code>
          </pre>
          <p>
            The service pins the test tenant and the two allowed dashboards. The
            runner opens live and private draft iframes for Acme side by side,
            checks the unpublished label and reads each tile at desktop and
            mobile widths. Keep the session file and preview URL out of Git, CI
            logs and review comments.
          </p>
          <table className="case-data">
            <caption>Acme revenue per dashboard · USD</caption>
            <thead>
              <tr>
                <th scope="col">Stage</th>
                <th scope="col">Executive</th>
                <th scope="col">Customer</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Live", "$4,000"],
                ["Private draft", "$3,700"],
                ["Published", "$3,700"],
                ["Rolled back", "$4,000"],
              ].map(([stage, value]) => (
                <tr key={stage}>
                  <th scope="row">{stage}</th>
                  <td>{value}</td>
                  <td>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            While the draft is open, both live tiles still show $4,000. The
            runner also queries Beta in a separate live session. Beta starts at
            $9,000, moves to $8,500 after publication and returns to $9,000
            after rollback.
          </p>
        </section>
        <section id="approval">
          <h2>What invalidates an approved change?</h2>
          <p>
            We tried three ways to publish the first review. All three failed.
            The service recorded zero releases.
          </p>
          <ol>
            <li>
              The author tried to publish. <code>INSUFFICIENT_SCOPE</code> kept
              the author and publisher roles separate.
            </li>
            <li>
              We changed the local metric file after review. The publisher got{" "}
              <code>PROJECT_CHANGED</code>.
            </li>
            <li>
              We restored that file, then changed the Customer chart title on
              the server. Even with an identical metric diff, the publisher got{" "}
              <code>REMOTE_CHANGED</code>.
            </li>
          </ol>
          <p>
            Pull into a clean directory, preserve the other author’s title,
            reapply the edit, plan again and compare both previews. The new
            review has a different digest. Ask for fresh approval.
          </p>
          <pre>
            <code>{`# Separate publisher job, using the approved review
flashboard apply test review.json "$APPROVED_SHA256"
# To restore the previous definitions
flashboard rollback test review.json "$APPROVED_SHA256"`}</code>
          </pre>
          <p>
            The first apply returns <code>published</code>. Repeating it with
            the same inputs returns <code>unchanged</code>. One release exists.
            Renew live sessions after each transition. Rollback restores the
            connected definitions together. Orders, refunds and any later
            database writes stay in the source.
          </p>
        </section>
        <section id="run">
          <h2>Run the review locally</h2>
          <p>
            <a href={download} download>
              Download the example
            </a>{" "}
            or read the <a href={source}>source and assertions</a>. Start in an
            empty directory with Git, Node.js 22.20+ and Docker Compose running.
            This uses the published FlashBoard 0.4.0 CLI, client and native
            image.
          </p>
          <pre>
            <code>{`curl -fLO ${download}
mkdir review && cd review
tar -xzf ../reviewed-metrics.tar.gz
npm ci
npx playwright install chromium
npm test`}</code>
          </pre>
          <p>
            Use <code>npm run watch</code> to see Chromium. With a signed-in
            Codex CLI, run <code>npm run codex -- --watch</code> to have Codex
            write the patch and identify dependencies from synthetic
            definitions. The default test replays the same edit without a model.
            Both runs create a disposable service and remove it on completion.
          </p>
          <p>
            The example simulates approval by checking a fixed patch, amounts
            and review digest. In your app, protect the publisher job and have
            an independent reviewer approve the exact digest. Follow the{" "}
            <a href={docs + "releases#preview-and-promote-a-git-change"}>
              private preview setup
            </a>{" "}
            before adapting these commands.
          </p>
          <div className="case-links">
            <a href="../multi-tenant-analytics/">Test tenant revocation →</a>
            <a href="../react-embedded-analytics/">Embed one React chart →</a>
          </div>
        </section>
      </main>
      <Footer base="../" />
    </>
  );
}
