# Relay · AI usage dashboard for React

[Open the interactive sample](https://nexusfox88.github.io/FlashBoard/relay/) · [Watch the walkthrough](https://nexusfox88.github.io/FlashBoard/built-with-flashboard/) · [中文](README.zh-CN.md)

Relay is a reference application maintained by FlashBoard. One model call can produce two event deliveries. Sign in, send a prompt and replay its event. The log grows by one row. Tokens and estimated spend stay put.

[![Relay showing usage and cost by model](https://nexusfox88.github.io/FlashBoard/relay/poster.jpg)](https://nexusfox88.github.io/FlashBoard/relay/demo.mp4)

## Try it in one command

```sh
npm create @flash_board/relay@latest my-relay
```

Open [Relay](http://127.0.0.1:4296/), simulate one Swift request, then replay its delivery. The estimated total stays at $17.31. This sample needs Node 22+ and npm. It does not connect to a model or database. Use a new directory. Append `-- --no-start` for CI. To launch a real workspace instead, append `-- --local` after setting up Docker and Ollama.

[Standalone project](https://github.com/NexusFox88/relay-ai-usage-dashboard) · [Versions](https://github.com/NexusFox88/relay-ai-usage-dashboard/releases) · [Usage tracker API](usage/README.md)

## Run locally

Use Node.js 24, Docker Compose v2 and Ollama with a local model. Run these commands inside the downloaded folder. The pull downloads model weights. Skip it if the model is present.

```sh
ollama pull qwen3:4b-instruct
npm ci
npm run local
```

Start Ollama first. The launcher uses its loopback API on port 11434 and starts PostgreSQL 17 on 127.0.0.1 port 55438. Open [Relay](http://127.0.0.1:4296). Read the generated passwords for alex and sam from the private file `.relay-local.json`. Keep it out of source control. Reuse this folder for subsequent starts. Stop the app with Ctrl+C and the database with `docker stop relay-local-postgres-1`. The volume persists.

For a different installed model set `RELAY_MODEL`. Rates default to zero for local inference. To see sample USD estimates per million tokens, try `RELAY_INPUT_RATE=2 RELAY_OUTPUT_RATE=8 npm run local`. Each request snapshots both rates. A rate change gives that model a separate series. Estimates exclude cached-token adjustments, tools and provider fees.

### Run both services in Docker

Use this alternative from the app folder with port 55438 free. Keep the same database password across restarts. Store generated values in a secret manager. Set URL-safe hexadecimal passwords for the database.

```sh
export RELAY_DATABASE_PASSWORD="$(openssl rand -hex 18)"
export RELAY_OWNER_PASSWORD="$(openssl rand -hex 18)"
export RELAY_VIEWER_PASSWORD="$(openssl rand -hex 18)"
docker compose -f compose.yaml -f compose.app.yaml up -d --build --wait
```

Sign in at [127.0.0.1:4296](http://127.0.0.1:4296/). The app reaches Ollama at host.docker.internal on port 11434. If the inference service listens only on the host loopback interface and your container cannot reach it, use the host Node launcher above. Do not expose Ollama to the internet. Stop both with `docker compose -f compose.yaml -f compose.app.yaml down`. The named volume persists.

### Bring your own database

Use a dedicated PostgreSQL database. The application creates a schema named relay. Set DATABASE_URL in your shell or secret manager. The following example uses a local database with credentials supplied by your PostgreSQL environment.

```sh
export DATABASE_URL=postgresql://127.0.0.1:5432/relay
export RELAY_OWNER_PASSWORD="$(openssl rand -hex 16)"
export RELAY_VIEWER_PASSWORD="$(openssl rand -hex 16)"
export RELAY_BASE_URL=http://127.0.0.1:11434/v1
export RELAY_MODEL=qwen3:4b-instruct
npm ci
npm start
```

Use alex with RELAY_OWNER_PASSWORD and sam with RELAY_VIEWER_PASSWORD. With npm start you can set an HTTPS OpenAI-compatible chat endpoint and RELAY_API_KEY on the server. Sending a prompt may incur charges. The provider must return prompt and completion token counts. Relay does not persist prompts or responses. Your provider may do so.

## Verify the boundary

1. Use separate browser profiles. Alex owns Northstar and Juniper. Sam can only read Northstar.
2. As Alex send one request and choose **Replay event**. Inspect the latest delivery to see its ID, token counts and exact calculation. Verify one distinct request and two log entries. Change workspace. Juniper starts empty.
3. Return to Northstar. Revoke Sam’s access. The next read returns 403. The foreground viewer checks every four seconds and clears its report. Restore membership to repeat.
4. Check your database. Each call may have many deliveries. Group by workspace and request ID before summing costs.

```sql
SELECT workspace, id, count(*) AS deliveries, max(input + output) AS tokens
FROM relay.calls JOIN relay.deliveries USING (workspace, id)
GROUP BY workspace, id;
```

[server.mjs](server.mjs) streams text from Vercel AI SDK with retries disabled. Only the final usage can commit a charge. An interrupted or incomplete stream requires provider reconciliation. [store.mjs](store.mjs) reserves a UUID before inference. A repeated submission gets 409. Replay copies a delivery reference within the authorized workspace and never calls the model. Unconfirmed calls stay outside the totals. Check pending or unconfirmed rows against provider records before retrying. [report.jsx](report.jsx) renders only the authorized rows with the standalone component.

## Reproduce the checks

```sh
npx playwright install chromium
npm test
npm run test:browser
npm run test:live
npm run test:live -- --model
```

The live tests require a loopback DATABASE_URL with CREATEDB. They create and remove a random test database. The default exercises the real SDK against a local HTTP fixture. The last command sends one prompt to your configured loopback model. Both check viewer restrictions, revocation, duplicate delivery, logout and persistence across restart.

Use `npm run demo` for the separate, offline synthetic sample. The two fictional workspaces and rates stay in your tab. The live app is a loopback example for small datasets. It returns the full authorized history and keeps one-hour sessions in memory. For a hosted product use your own identity provider, TLS, secure cookies, server-side pagination and reconciliation of incomplete calls. Never expose the local launcher publicly.
