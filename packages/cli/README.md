# @flash_board/cli

Build embedded dashboards from the terminal or with Codex and Claude Code. Run a local demo, test metrics, trace queries and connect over stdio MCP.

[Choose an integration](https://nexusfox88.github.io/FlashBoard/#start) · [Run the sample locally](https://flashboard.mintlify.app/first-dashboard) · [0.8.1 upgrade guide](https://flashboard.mintlify.app/upgrade)

[Connect an MCP client](https://nexusfox88.github.io/FlashBoard/embedded-analytics-mcp/) · [Use your own database](https://flashboard.mintlify.app/quickstart) · [Review a change in Git](https://nexusfox88.github.io/FlashBoard/analytics-as-code/)

Try sample data before adding a query service. [Explore four React templates](https://nexusfox88.github.io/FlashBoard/components/#templates) · [Browse source](https://github.com/NexusFox88/FlashBoard/tree/main/examples/starters)

## Choose a business dashboard

Use the [integration CLI archive](https://flashboard.mintlify.app/cli-workflow#start-with-a-business-dashboard) to preview `add ai-usage`, `add customer-analytics`, `add revenue` or `add tenant-dashboard`. Each preset includes a signed dashboard, a synthetic two-workspace sample and a data contract for your own service. The original `@flash_board/cli@0.8.1` package supports `chart`, `dashboard` and `analytics-api`.

## Add a chart to an existing app

From a trusted Next.js App Router or Vite React project with an npm lock, preview the files first. Use the npm CLI and the 0.8.1 service. Preview and removal use the same CLI version.

```sh
npx --yes @flash_board/cli@0.8.2 add chart --demo
```

Stop here to cancel. To install, repeat with `--apply` and the reviewed digest. The new route and server adapter leave your existing pages and root lock untouched. Try Ada ($4,000), US ($2,600) and Ben ($9,000). Preview `undo` before removing anything. [Build, sign in and undo](https://flashboard.mintlify.app/cli-workflow#add-analytics-to-an-existing-app) · [Watch 38 seconds](https://nexusfox88.github.io/FlashBoard/nextjs-postgres-embedded-analytics/#existing-app)

## See a dashboard before connecting your database

Use Node.js 22.20+ and Docker Compose v2. Run in a new directory. The demo starts a local service with sample orders. Start the generated host in the last two steps.

```sh
npm install @flash_board/cli@0.8.2
npx --no-install flashboard version
npx --no-install flashboard demo analytics-demo
cd analytics-demo/host
npm start
```

Open the printed address, filter the orders and inspect the exported rows. The demo uses simulated users. Follow the generated instructions to stop the service. For a host scaffold without starting Docker, run `npx --no-install flashboard init analytics-host` in a directory where that destination does not yet exist.

## Connect your coding agent

The same executable supports JSON commands and MCP over stdio. Install it in the project. Set `FLASHBOARD_URL` and a scoped `FLASHBOARD_TOKEN` in the private launcher environment. Use the local binary as the MCP command with one argument, `mcp`. A launcher running outside the project needs an absolute path.

```json
{
  "mcpServers": {
    "flashboard": {
      "command": "./node_modules/.bin/flashboard",
      "args": ["mcp"]
    }
  }
}
```

Check [client setup and tool permissions](https://flashboard.mintlify.app/mcp-integration). The server uses your running FlashBoard service. Your agent supplies the model.

> Inspect our registered orders dataset. Validate revenue by country against the source. Show me the proposed dashboard and its dependencies before saving it. Embed the approved chart in our billing page and verify that switching teams revokes the old session.

## Ship a customer dashboard

1. Run `flashboard health` and `flashboard connectors`. Inspect the installed routes and reuse an existing connection when possible. Register new read-only credentials through the private environment, never through a prompt.
2. Inspect the catalog. Adapt the dataset and dashboard files in the generated host. Run `flashboard schema query` to see the input format. Validate the query and run a bounded check before saving.
3. Review versioned definitions with `flashboard pull dev`, `flashboard validate` and `flashboard plan dev`. Confirm the target and approval before applying anything. Use `flashboard help` for JSON command syntax.
4. Choose an [iframe](https://nexusfox88.github.io/FlashBoard/nextjs-postgres-embedded-analytics/), [React chart](https://www.npmjs.com/package/@flash_board/react) or [headless client](https://www.npmjs.com/package/@flash_board/client). Derive tenant filters from your verified login and check both access and denial with two accounts.

Keep generated environment files and viewer URLs private. A chart reference or saved filter never authorizes a viewer.

[Source](https://github.com/NexusFox88/FlashBoard/tree/main/packages/cli) · [Documentation](https://flashboard.mintlify.app/) · [Report a problem](https://github.com/NexusFox88/FlashBoard/issues) · MIT

## Optional usage reporting

On first interactive use, **Enter enables usage reporting**, **n** remembers a refusal and **s** skips once. The CLI, SDK installer and local MCP tools share your OS account’s choice. No first-run prompt or enrollment in JSON mode, pipelines or MCP. Set `DO_NOT_TRACK=1` before starting to suppress reporting. Run `flashboard telemetry preview` offline or `flashboard telemetry disable` to delete the ID and keep reporting off.

Cloudflare relays a random installation ID, tool, operation, outcome, version, OS and CPU family to PostHog US. No arguments, SQL, paths, prompts, row data or credentials are included. The server SDK, React components and generated reports send no usage events. [Fields and privacy controls](https://github.com/NexusFox88/FlashBoard/blob/main/docs/reference/CLI.md#optional-usage-reporting).
