# Embed a dashboard in a multi-tenant SaaS app

Sign in to a small customer portal, switch workspaces and remove access while another viewer has the report open. The application owns passwords, membership and roles in PostgreSQL. FlashBoard runs the saved queries against a separate read-only login and renders an iframe.

## Start locally

Use Node 24, npm and Docker Compose v2 with a running Docker engine. Open a terminal in the extracted project and run

```sh
npm ci
npm start
```

Set **two different temporary passwords** when prompted. Use 12–128 characters for each. Nothing appears as you type. Keep these separate from your own credentials.

The launcher pulls PostgreSQL 17 and the published FlashBoard 0.8.1 native image, chooses free loopback ports, seeds synthetic orders and prints a local URL. Open that exact URL. The portal uses `localhost` and the iframe uses `127.0.0.1` so the portal cookie stays with its host. No cloud account or environment file is required.

## Try this with two windows

1. Sign in as **Alex**. Studio North has 4,000 USD. Open **Dashboard controls**, enter `US` in **Market** and check the new total of 2,600.
2. Choose **Paper Supply** in the workspace selector. The unfiltered total is 9,000. Switching invalidates the previous viewer grant. Switch back to **Studio North**.
3. In a private browser window, sign in as **Sam**. Only Studio North is available. Sam can filter orders but cannot manage members.
4. In Alex’s window, choose **Revoke access**. The server invalidates Sam’s viewer sessions. Sam’s open report disappears at the next membership check, normally within two seconds.
5. Choose **Restore access**. A signed-in Sam receives a fresh viewer grant. The old one stays invalid. Sign out to remove the current login and revoke its grants.

Press **Ctrl+C** in the terminal to remove this project's containers, data and temporary credentials. If the terminal was force-closed, use the printed Compose project ID with `npm start -- --cleanup fb-tenant-xxxxxxxxxxxx`, replacing the last argument with the actual ID.

## Verify the access boundary

```sh
npm test
```

This runs a separate disposable project, installs Chromium if missing, and opens two isolated browser sessions at 1440 px and 390 px. It checks the displayed totals and uses the scoped viewer client to query an old token after a switch, revocation, access restoration, expiry and logout. It also checks that an unauthorized origin, tenant filter and owner action fail. The test waits for a shortened session to expire and cleans up automatically. On Linux, install browser system dependencies first if needed with `npx playwright install --with-deps chromium`.

If startup fails, run `docker info`, `docker compose version` and `docker compose ls` to confirm your engine is available. Check that your network can reach Docker Hub, GHCR, npm and the Playwright download service. The warehouse, service and portal all bind to loopback. Use an interactive terminal for password setup.

## Bring the pattern into an existing app

- [setup.mjs](setup.mjs) separates the app login from the reporting login. The latter only reads orders. Use a credential with `embeds:write` limited to the connection on the request path. The bootstrap token belongs in provisioning.
- [host.mjs](host.mjs) checks the login and membership on every issuance. It compares the requested workspace with server state, signs one exact tenant equality and grants only filtering by market. The server controls the dashboard ID, permissions, viewer lifetime and allowed origin. The deployment separately restricts the embedding parent.
- [app.js](app.js) clears previous results on identity changes, discards late responses and hides reports on authorization errors. Do not put viewer URLs in logs, analytics or persistent browser storage.
- [verify.mjs](verify.mjs) shows how to exercise both the UI and service after access changes. Previously displayed or downloaded data cannot be recalled.

This loopback example uses two fixed people, one revocable membership, HTTP-only cookies, a process-local login rate limit and one transaction lock to serialize access changes. A login lasts 30 minutes. The sample issuer lasts one hour. Viewer grants last at most 120 seconds and end before the login expires. The app reloads a report after 90 seconds, resetting its local filters. Restart the example for a fresh environment.

For deployment, use your existing identity provider, HTTPS, Secure cookies, separate application and reporting hosts, persistent secrets and a durable revocation path. Replace the global lock with membership-scoped coordination at scale. Changing a database row outside the removal route bypasses immediate grant revocation. The server and warehouse here are deliberately disposable.

Operators who already have a trusted, platform-compatible unpacked FlashBoard 0.8.1 runtime and PostgreSQL 17 tools on PATH can run `npm test -- --runtime /absolute/path/to/runtime`. The directory must include the published server, renderer and installed native dependencies. This runs those files as local Node code, creates a temporary database and skips Docker. Never pass an untrusted runtime directory.
