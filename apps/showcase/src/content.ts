export const site = "https://nexusfox88.github.io/FlashBoard/";
export const docs = "https://flashboard.mintlify.app/";
export const repo = "https://github.com/NexusFox88/FlashBoard";
export const title =
  "FlashBoard — Open-source embedded analytics for coding agents";
export const description =
  "Build customer dashboards with Claude Code or Codex. Embed with React or an iframe, keep your existing login and review changes in Git.";
export const pages = [
  {
    slug: "multi-tenant-analytics",
    name: "Multi-tenant dashboards",
    headline: "How to revoke access to a multi-tenant embedded dashboard",
    film: "revoke",
    intro:
      "Can an open dashboard still read orders after a role change? Test tenant isolation, CSV exports and session revocation in a working SQLite app.",
  },
  {
    slug: "react-embedded-analytics",
    name: "React embedded analytics",
    headline:
      "Embed a single React chart without an iframe and count its queries",
    film: "one-chart",
    intro:
      "How many requests does one embedded React chart make? Measure the metadata read, chart query and filter update in a working four-chart example.",
  },
  {
    slug: "analytics-as-code",
    name: "Analytics as code",
    goal: "Review changes in Git",
    intro:
      "Trace a changed revenue metric to every affected dashboard, preview it for a test tenant and roll back the release together.",
    steps: [
      [
        "Check the impact",
        "Pull the project into a clean directory. Keep credentials and connection mappings outside Git. Run flashboard validate offline, then flashboard plan test against the mapped service to see changed and dependent assets.",
      ],
      [
        "Compare draft and live",
        "Enable project previews on a test instance. Use a scoped developer credential and compare the private draft iframe with the live dashboard for the same test tenant. Do not post preview URLs in pull requests.",
      ],
      [
        "Publish the reviewed revision",
        "Use a separate publisher for the approved digest. If files or the service changed, recompute the plan and obtain fresh review. After publication, check totals and verify rollback using the original release versions.",
      ],
    ],
    links: [
      ["Read the CLI workflow", "cli"],
      ["Preview and roll back", "releases"],
      ["Set up access", "service-credentials"],
    ],
  },
];
