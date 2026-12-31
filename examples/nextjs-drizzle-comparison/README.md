# Compare embedded reports on the same Next.js host

Run `bash run.sh` from this folder on macOS or Linux as an unprivileged user. Use Node 24, npm, curl, tar, Chromium's system dependencies and PostgreSQL 17 tools (`initdb`, `createdb`, `pg_ctl`, `psql`) on PATH. Allow downloads from GitHub, npm and Playwright. Leave localhost port 36971 free.

The script verifies and unpacks [Next.js SaaS Starter](https://github.com/nextjs/saas-starter/tree/6e33e58b1e553a41fe22e6b941a7229a002de361) with its MIT license, then applies `overlay/`. The replacement npm lock pins the same Drizzle ORM and postgres.js for both endpoints. `--legacy-peer-deps` skips optional client integrations that the server example does not use. The pinned starter is for local testing only. Do not deploy this fixture or give it production credentials.

- `overlay/compare/access.ts` resolves the viewer and team from the original session and current membership.
- `overlay/flashboard/` defines a two-key scope, two totals and an action breakdown. `overlay/app/api/cube/route.ts` defines the corresponding cube with a security predicate and a host input schema.
- `overlay/check.mjs` signs in two accounts, switches the first account's membership, checks both routes against known counts and exercises a common comparison page in Chromium. It also checks the native FlashBoard report separately.
- `seed.sql` creates synthetic rows only. The database is created in a temporary cluster on a private Unix socket and removed on exit.

The output folder printed at startup contains screenshots, PostgreSQL statement logs and `proof.json`. Keep these files local. The runner prints median and p95 HTTP latency in milliseconds for each warmed request shape. Counts include two report statements per successful full request, separate from membership checks. The results describe a single local development server with sequential requests. They cannot establish a production throughput advantage.

The common route tests use up to 1,000 categories. With the 201 additional categories expect 204 distinct actions and 226 events. Removing either key from the predicate should fail the 25-event check. After revocation expect HTTP 403 and no previous counts in either panel.
