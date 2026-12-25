# Would you ship this refund metric?

Two tenants both have order 1. One customer has a settled refund of $70 and a pending refund of $10. The other has a pending refund of $5. Switching from gross to recognized revenue should move only the first total. Finance can export orders. Support can see the total.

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
