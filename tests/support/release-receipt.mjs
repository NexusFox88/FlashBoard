// Synthetic fixtures shared by the observer and the release collector.
const iso = (ms) => new Date(Date.UTC(2026, 0, 1) + ms).toISOString();
export function syntheticRelease(release, sourceCommit) {
  const tag = {
    tagName: "v" + release,
    publishedAt: iso(-1),
    isDraft: false,
    sourceCommit,
  };
  const workflow = { headSha: sourceCommit, conclusion: "success" };
  const packages = Object.fromEntries(
    ["schema", "client", "react", "cli"].map((name, index) => [
      "@flash_board/" + name,
      "sha512-" + Buffer.alloc(64, index + 1).toString("base64"),
    ]),
  );
  const digest = (n) => "sha256:" + String(n).repeat(64);
  const images = [release, release + "-native"].map((tag, i) => ({
    tag,
    digest: digest(i + 1),
    platforms: ["amd64", "arm64"].map((architecture, j) => ({
      architecture,
      configDigest: digest(3 + 2 * i + j),
    })),
  }));
  const receipt = {
    version: release,
    sourceCommit,
    verifiedAt: iso(-2),
    publication: workflow,
    publicRegistries: {
      version: release,
      sourceCommit,
      anonymousRegistryChecks: true,
      packages: Object.entries(packages).map(([name, integrity]) => ({
        name,
        integrity,
        version: release,
      })),
      images,
    },
    publicAcceptance: [
      ["base", "postgres"],
      ["native", "postgres"],
      ["native", "tutorial-sqlite"],
    ].map(([profile, source]) => {
      const tutorial = source === "tutorial-sqlite";
      const index = images[profile === "base" ? 0 : 1];
      const image = "ghcr.io/nexusfox88/flashboard@" + index.digest;
      return {
        workflow,
        profile,
        source,
        receipts: index.platforms.map(({ architecture, configDigest }, i) => ({
          runner: i ? "ubuntu-24.04-arm" : "ubuntu-24.04",
          profile,
          source: tutorial ? source : "postgresql-fixture",
          version: release,
          passed: true,
          packageSource: "npm",
          packages: { ...packages },
          sourceBuildPerformed: false,
          image,
          publishedImage: {
            architecture,
            sourceCommit,
            digests: [image],
            id: configDigest,
          },
          sqlModel: !tutorial,
          scopedTotal: tutorial ? 4000 : 5400,
          renewals: tutorial ? [2600, 2600] : [3000, 3000],
          browserViewports: 2,
          ...(tutorial
            ? {
                demos: {
                  onboarding: {
                    passed: true,
                    image,
                    checks: [
                      "no-config-demo",
                      "real-sqlite",
                      "iframe-filter",
                      "oidc-browser-login",
                      "signed-identity",
                      "two-tenants",
                      "same-browser-account-switch",
                      "browser-policy-override-ignored",
                      "authenticated-host-filter",
                      "permission-downgrade-clears-filter-and-orders",
                      "summary-direct-query-denied",
                      "unauthenticated-denied",
                      "unassigned-denied",
                      "renewal-preserves-filter",
                      "grant-removal",
                      "logout",
                      "issued-iframe-session-revocation",
                      "permission-removal-revokes-existing-session",
                    ],
                  },
                  "demo-controls": {
                    passed: true,
                    results: [1340, 390].map((width) => ({
                      width,
                      detailDenied: true,
                      oldSessionDenied: true,
                      trendQueriesPerChange: 1,
                      fixedQueriesPerChange: 0,
                      amounts: {
                        "US-1": [120, 100],
                        "US-2": [200, 100],
                        "EU-2": [50, 100],
                        "-1": [170, 200],
                      },
                    })),
                  },
                },
              }
            : {
                embeddedRelease: {
                  draftPreview: true,
                  current: 120,
                  previous: 100,
                  previousCsv: true,
                  published: true,
                  stalePreviewRejected: true,
                  rollback: true,
                  restoredTotal: 350,
                },
              }),
        })),
      };
    }),
  };
  return { tag, receipt };
}
