# Author and embed

All commands below are arguments to scripts/flashboard.mjs in this skill. Use the project working directory. stdout is JSON; stderr contains safe structured errors. Do not print private configuration files.

```text
doctor
connectors
connections list
connect Reporting
catalog CONNECTION_ID
schema dataset
datasets create dataset.json
datasets check DATASET_ID
query validate query.json
query query.json
dashboard check dashboard.json
dashboard create dashboard.json
init analytics-host
```

Inspect help and the specific schema instead of loading every schema. connect takes its URI from FLASHBOARD_CONNECTION_STRING, not a positional argument. Use catalog IDs/field names in the files; the generated authoring examples contain placeholders and are not a ready-made database schema. Expose fields required by the tenant policy. For updates, preserve IDs and pass the observed revision to dashboard update with --if-revision.

## Local iframe verification

init writes a new host directory, with .env.example, AGENTS.md, authoring JSON examples, server.mjs and browser modules. To verify locally, create its private .env from the example and set:

- FLASHBOARD_URL: service address reachable by the host backend.
- FLASHBOARD_IFRAME_ORIGIN: browser-visible service origin matching PUBLIC_APP_URL.
- FLASHBOARD_ADMIN_TOKEN: the existing service admin token, backend-only.
- FLASHBOARD_DASHBOARD_ID: the saved dashboard ID.
- FLASHBOARD_ROW_FILTERS: explicit policy agreed with the user; [] intentionally allows all rows.
- HOST_ORIGIN and PORT: use the generated matching loopback defaults unless occupied.

Transfer credentials with a local process that reads the authorized source configuration and writes the destination file directly with mode 0600. The process must not print secret values. Never read the token into model context, interpolate its value into tool arguments, or paste it into generated code. Tool arguments may contain configuration paths and variable names only. Start npm start in the generated directory and verify the iframe at HOST_ORIGIN. The starter has no login and should not be exposed publicly. Never put an admin token in an iframe URL; only the backend-issued short-lived session goes to the browser.

## Existing authenticated application

Read the generated README's authenticated backend integration section and authenticated-session.mjs. Wire its separate identity, permissions and signing callbacks to the existing application. Derive row policy from verified user/tenant identity. Mount the backend-returned session URL in an iframe and use session.mjs and embed-events.mjs for renewal and one-way status notifications. Configure HTTPS and EMBED_PARENT_ORIGINS before exposing the service.

For React embedding, install matching @flash_board/react@0.1.2 and @flash_board/client@0.1.2 plus React. EmbeddedDashboard receives a short-lived token, dashboardId and baseUrl from the authenticated backend; never use an admin token in React. Session renewal belongs to the host.

A useful handoff includes saved resource IDs, changed app files, the working local/application URL, query comparison evidence, filter/CSV/renewal results and remaining deployment work. Keep session tokens and credential-bearing URLs out of the handoff.
