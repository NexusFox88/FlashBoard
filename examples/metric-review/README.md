# Would you ship this refund metric?

Two tenants both have order 1. One customer has a settled refund of $70 and a pending refund of $10. The other has a pending refund of $5. Switching from gross to recognized revenue should move only the first total. Finance can export orders. Support can see the total.

## Check a candidate in CI

From this directory, use Node’s JUnit reporter in the published image. This checks the proposed field against the synthetic ledger without publishing.

```sh
docker run --rm --network none -e REVENUE_FIELD=net -v "$PWD:/app/examples/metric-review:ro" ghcr.io/nexusfox88/flashboard:0.7.0-native node --test --test-reporter=junit examples/metric-review/check.mjs > revenue.xml
```

With `net`, all twelve tests pass. Use `pending` for the negative control. Six tests fail and the process exits 1. Test names identify the tenant, role and operation. Missing or unknown fields fail the job. Keep the report private. [Inspect the independent calculation](https://nexusfox88.github.io/FlashBoard/testing-embedded-analytics/#verification) or [trace one request through a restart](https://nexusfox88.github.io/FlashBoard/embedded-analytics-observability/#request).

## Run with Docker

From this directory, use the published native image. The container creates its own synthetic database, starts an isolated service, verifies two rejections, publishes and rolls back. It then restarts the service and checks the saved request ID against the retained operations. No Codex login, local build or external data is needed.

```sh
docker run --rm --network none -v "$PWD:/app/examples/metric-review:ro" ghcr.io/nexusfox88/flashboard:0.7.0-native node examples/metric-review/replay.mjs
```

Look for `REVIEW_FAILED`, then `REVIEW_SUITE_CHANGED`. The verified totals are 1130 and 460. Rollback restores 1200 and 460. The final line confirms the original query completed. Assertion failures exit nonzero.

[Compare both drafts](https://nexusfox88.github.io/FlashBoard/testing-embedded-analytics/) · [Resume the collector](https://nexusfox88.github.io/FlashBoard/embedded-analytics-observability/)

## Include a browser and optional Codex session

From the repository root, use Node 24, npm and Playwright Chromium. The exercise creates a disposable local SQLite database, a FlashBoard service, test credentials and an HTTP host with synthetic login cookies. It closes them on exit.

```sh
npm ci
npm run build
npx playwright install chromium
mkdir -p .test-runtime
node tests/g12/run.mjs .test-runtime/refund-review.json
```

Use a new output filename for each run. To repeat the optional controlled agent exercise with a signed-in Codex CLI, append `--codex`. This calls the configured Codex model and can use account quota. Default runs require no model. The parent holds the service credentials. The CLI sees a synthetic proposal, checks and an allowlisted request adapter.

| What to inspect | Expected result                                                                                                      |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| `report.impact` | total, trend, statement. The unrelated count stays at 1.                                                             |
| `report.checks` | 12 live/draft pairs, 8 allowed and 4 denied on each side                                                             |
| `faults`        | repeated orders, pending refunds, a $5 error for beta alone and unauthorized support CSV all blocked                 |
| `denials`       | 11 causes across CLI, MCP and HTTP, zero releases                                                                    |
| `history`       | One publication per proposal even after retry. Signed-in frames show 1130 and 460, then 1200 and 460 after rollback. |

[Read the source ledger](ledger.sql), [inspect the independent verifier](verify.mjs) or [configure a protected service](../../docs/RELEASE_WORKFLOW.md#require-independent-verification-on-the-server). This test reads the underlying orders and refunds separately to compute the reference. It reuses the CLI decimal checker, exercises browser login and sends real requests to the service. All numeric reports are for synthetic fixtures only. Keep real customer values, private sessions, credentials and the independent expected results out of pull requests.
