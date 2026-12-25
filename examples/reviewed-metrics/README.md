# Review a metric change across two embedded dashboards

[Watch the 30-second case](https://nexusfox88.github.io/FlashBoard/analytics-as-code/#watch) · [Configure your own preview](https://flashboard.mintlify.app/releases#preview-and-promote-a-git-change)

What happens to the Customer dashboard when Finance changes Revenue on the Executive dashboard? Both use the same metric. Inspect a one-line Git diff, compare private and live iframes, invalidate an approval and roll back one release.

## Reproduce it

Use a fresh directory, Node.js 22.20+, Git and running Docker Compose. Allow downloads from npm, GHCR and Playwright. The CLI and client are pinned to 0.4.0. The fixture pins the public native image by digest.

```sh
npm ci
npx playwright install chromium
npm test
```

On Linux, install missing browser libraries with `npx playwright install --with-deps chromium`. With a desktop display, `npm run watch` shows the actual browser. Both commands use a deterministic edit and require no AI account.

For a real model run, install and sign in to Codex CLI, then run `npm run codex` or `npm run codex -- --watch`. This uses your account and sends four synthetic definitions to Codex. The runner uses an ephemeral read-only session without custom CLI settings. Codex proposes a JSON Patch operation and identifies dependent dashboards. The runner checks both against fixed expectations and applies only the verified field edit to a temporary working tree. Unexpected output stops the run.

## Read the evidence

1. Check the baseline from `orders.sql`. Acme has four orders totaling $4,000 and two refunds totaling $300. Beta has a separate $9,000 order and a $500 refund.
2. Find `gross` → `net` in the Git diff. The plan must modify only `semanticView.orders`, affect `dashboard.customer` and `dashboard.executive`, and propose zero deletions.
3. Check both dashboards at 1440 and 390 CSS pixels. The Acme draft shows $3,700 while live stays at $4,000. A separate API query checks Beta live. The draft is private to the test author and tenant.
4. Look for three expected rejections. The editor cannot publish (`INSUFFICIENT_SCOPE`). Changing the local metric invalidates review (`PROJECT_CHANGED`). Restoring it and editing the Customer chart title remotely also invalidates review (`REMOTE_CHANGED`). Zero releases exist at this point.
5. Pull the updated project into a clean directory. Reapply the edit and verify a new preview and digest. Apply twice with the same approval. Expect `published`, then `unchanged` and one release. Fresh sessions show Acme $3,700 and Beta $8,500.
6. Roll back that release. Expect `Restored`, Acme $4,000 and Beta $9,000. The analytics definitions change together. The refunds stay in SQLite.

## Trust boundary

`fixture.mjs` creates the isolated local service, read-only SQLite source, preview rules and scoped credentials. `run.mjs` uses separate author and publisher credentials, checks the private session file permissions and never prints bearer URLs. Test approval is simulated in one process by checking the exact patch, results and digest. An operator must protect the real publishing job and supply an independently approved digest. Do not point this example at a customer deployment.

A failed check exits nonzero. For setup failures, check Docker and registry access. For a Codex edit failure, check CLI login and model availability, then run the deterministic case separately. The runner removes its temporary Compose project and files on normal exit. After a forced interruption use `docker compose ls` to locate the specific temporary service and run `docker compose down -v` in its service directory. Treat the directory as private.
