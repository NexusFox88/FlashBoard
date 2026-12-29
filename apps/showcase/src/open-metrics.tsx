import React, { useState } from "react";
import { Header, Footer } from "./showcase";

type Day = { day: string; downloads: number };
type Repo = {
  stars: number;
  forks: number;
  releases: { tag: string; assetDownloads: number }[];
};
type Snapshot = Repo & {
  capturedAt: string;
  relay: Repo;
  npm: { id: string; days: Day[] | null }[];
};
const num = (v: number) => v.toLocaleString("en-US");
const stamp = (day: string) =>
  new Date(day + "T00:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const total = (rows: Day[]) => rows.reduce((a, r) => a + r.downloads, 0);
export function OpenMetrics({ data }: { data: Snapshot }) {
  const [active, choose] = useState("@flash_board/cli");
  const [period, change] = useState(30);
  const [focus, pick] = useState<number>();
  const series = data.npm.find((p) => p.id === active)!;
  const days = series.days?.slice(-period) ?? [];
  const peak = Math.max(1, ...days.map((d) => d.downloads));
  const shown = days[focus ?? days.length - 1];
  const prior = series.days?.slice(-period * 2, -period) ?? [];
  const delta =
    prior.length === period && total(prior) > 0
      ? (total(days) / total(prior) - 1) * 100
      : null;
  const url = "https://github.com/NexusFox88/";
  const table = days.map((r) => r.day + "," + r.downloads).join("\n");
  return (
    <>
      <Header base="../" />
      <main className="om" data-open-metrics={JSON.stringify(data)}>
        <div className="om-top">
          <div>
            <h1>Open metrics</h1>
            <p>
              Public download and repository activity for FlashBoard and Relay.
            </p>
          </div>
          <div className="om-stamp">
            Snapshot ·{" "}
            <time dateTime={data.capturedAt}>
              {data.capturedAt.slice(0, 16).replace("T", " ")} UTC
            </time>
            <a href="snapshot.json" download>
              Download JSON ↓
            </a>
          </div>
        </div>
        <section className="om-board" aria-label="npm downloads">
          <div className="om-main">
            <div className="om-line">
              <h2>npm downloads</h2>
              <div className="om-period">
                {[7, 14, 30].map((n) => (
                  <button
                    key={n}
                    aria-pressed={period === n}
                    onClick={() => {
                      change(n);
                      pick(undefined);
                    }}
                  >
                    {n}d
                  </button>
                ))}
              </div>
            </div>
            <div className="om-value">
              <strong>{days.length ? num(total(days)) : "—"}</strong>
              {delta !== null && (
                <span>
                  {delta > 0 ? "+" : ""}
                  {delta.toFixed(1)}% vs prior {period}d
                </span>
              )}
            </div>
            <div className="om-line om-caption">
              <b>{active}</b>
              {shown && (
                <output>
                  {stamp(shown.day)} · {num(shown.downloads)}
                </output>
              )}
            </div>
            {days.length ? (
              <>
                <div className="om-bars" onMouseLeave={() => pick(undefined)}>
                  {days.map((d, i) => (
                    <button
                      key={d.day}
                      aria-label={
                        d.day + " · " + num(d.downloads) + " downloads"
                      }
                      aria-pressed={shown === d}
                      onFocus={() => pick(i)}
                      onMouseEnter={() => pick(i)}
                      onClick={() => pick(i)}
                    >
                      <span
                        style={{ height: (100 * d.downloads) / peak + "%" }}
                      />
                    </button>
                  ))}
                </div>
                <div className="om-line om-axis">
                  <span>{stamp(days[0].day)}</span>
                  <span>{stamp(days.at(-1)!.day)} UTC</span>
                </div>
                <details>
                  <summary>Daily values</summary>
                  <table>
                    <thead>
                      <tr>
                        <th>UTC date</th>
                        <th>Downloads</th>
                      </tr>
                    </thead>
                    <tbody>
                      {days.map((r) => (
                        <tr key={r.day}>
                          <td>{r.day}</td>
                          <td>{num(r.downloads)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              </>
            ) : (
              <p className="om-missing">
                npm has not returned a download history for this package. A
                missing value does not mean zero downloads.
              </p>
            )}
            <div className="om-line om-links">
              <a
                href={
                  "https://api.npmjs.org/downloads/range/last-month/" + active
                }
              >
                Check npm source ↗
              </a>
              {days.length > 0 && (
                <a
                  download={active.split("/")[1] + "-" + period + "d.csv"}
                  href={
                    "data:text/csv;charset=utf-8," +
                    encodeURIComponent("date,downloads\n" + table + "\n")
                  }
                >
                  Export CSV ↓
                </a>
              )}
            </div>
          </div>
          <aside>
            <div className="om-line">
              <h2>Packages</h2>
              <span>{period} days</span>
            </div>
            {data.npm.map(({ id, days: rows }) => (
              <button
                key={id}
                aria-pressed={id === active}
                onClick={() => {
                  choose(id);
                  pick(undefined);
                }}
              >
                <span>{id.split("/")[1]}</span>
                <strong>
                  {rows ? num(total(rows.slice(-period))) : "Pending"}
                </strong>
              </button>
            ))}
          </aside>
        </section>
        <section className="om-repos" aria-label="GitHub repositories">
          {(
            [
              ["FlashBoard", "FlashBoard", data],
              ["Relay", "relay-ai-usage-dashboard", data.relay],
            ] as const
          ).map(([label, slug, repo]) => (
            <article key={slug}>
              <div className="om-line">
                <h2>
                  <a href={url + slug}>{label} ↗</a>
                </h2>
                <a href={url + slug + "/releases"}>
                  {repo.releases.length}{" "}
                  {repo.releases.length === 1 ? "release" : "releases"}
                </a>
              </div>
              <dl>
                {[
                  ["Stars", repo.stars],
                  ["Forks", repo.forks],
                  [
                    "Asset downloads",
                    repo.releases.reduce((s, x) => s + x.assetDownloads, 0),
                  ],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{num(Number(value))}</dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
        </section>
        <section className="om-notes">
          <h2>What counts?</h2>
          <p>
            npm reports daily downloads in UTC. Each window ends on the latest
            day returned for that package. Reinstalls and CI jobs count. One
            installation can fetch several packages, so these counts cannot tell
            us how many people use FlashBoard.
          </p>
          <p>
            GitHub totals cover the lifetime of currently published release
            assets, excluding automatic source archives. Stars and forks reflect
            the snapshot time. The site refreshes daily after a successful
            build.
          </p>
          <a href={url + "FlashBoard/tree/main/examples/open-metrics"}>
            Inspect the collector ↗
          </a>{" "}
          ·{" "}
          <a href="../built-with-flashboard/">
            Try the Relay AI usage dashboard →
          </a>
        </section>
      </main>
      <Footer base="../" />
    </>
  );
}
