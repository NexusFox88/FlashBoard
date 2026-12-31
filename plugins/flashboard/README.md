# FlashBoard for coding agents

Build a customer dashboard, wire up a single React chart, check tenant isolation or review a metric change. The plugin includes five [skills](skills/) and a local MCP launcher. It runs no install hooks. Your application still controls sign-in.

## Set up the local tools

Use Node 22.20+ and a [FlashBoard service](https://flashboard.mintlify.app/installation). Run these commands in a terminal on macOS or Linux. Review the package and the [launcher](start.mjs) first.

```sh
umask 077
mkdir -p "$HOME/.config/flashboard"
npm install --prefix "$HOME/.config/flashboard" --save-exact --ignore-scripts @flash_board/cli@0.8.2
touch "$HOME/.config/flashboard/plugin.env"
chmod 600 "$HOME/.config/flashboard/plugin.env"
```

Open that file in a local editor. Set `FLASHBOARD_URL` to your HTTPS service origin or local loopback URL and `FLASHBOARD_TOKEN` to a [scoped author credential](https://flashboard.mintlify.app/service-credentials). For file exports set `FLASHBOARD_MCP_OUTPUT_DIR` to an existing private directory. Prefer a registered source. Only set `FLASHBOARD_CONNECTION_STRING` when registering a new read-only source. Never put these values in chat, Git, or a plugin manifest.

MCP never prompts or turns on reporting. If you previously enabled it in the CLI or SDK installer, set `FLASHBOARD_TELEMETRY=0` in the launcher environment or in `plugin.env` to pause it. [See what is shared](https://flashboard.mintlify.app/cli#optional-usage-reporting).

This profile is shared by all enabled workspaces for this OS user. Use only with trusted projects. The MCP launcher ignores inherited admin tokens and project configuration. Use [individual skills](https://github.com/NexusFox88/FlashBoard#install-the-skill) for a project-specific setup or to skip MCP. Disable any other FlashBoard MCP entry to avoid duplicate tools.

## Install

In Claude Code run each line separately.

```text
/plugin marketplace add NexusFox88/FlashBoard
/plugin install flashboard@flashboard-tools
/reload-plugins
```

For Cursor clients supporting local plugins, copy this directory including its hidden files into `~/.cursor/plugins/local/flashboard/` and reload the window. If your client only supports managed marketplaces, use the [stdio configuration](https://flashboard.mintlify.app/mcp-integration) and install the individual skills. The manifests live in this repository. No official marketplace listing is required for Claude Code's repository install.

Open the client's MCP status, check that FlashBoard is connected and ask for a read-only discovery first.

> List the available datasets and fields for a monthly AI usage chart. Identify request IDs, tenant keys and token counts. Explain which retries should be counted. Wait for my review before changing anything.

Then ask for one customer-scoped chart. Compare a known total and a denied viewer before embedding. For a shared metric change, ask for the dependency plan and private preview before authorizing publication.

## Connect Cursor Agent from a terminal

If `cursor-agent mcp list` already shows FlashBoard, skip these steps. Some clients read only the explicit MCP configuration. Keep a reviewed copy of this plugin in a stable directory and complete the private profile setup above. From the **application directory** run

```sh
plugin="$HOME/.cursor/plugins/local/flashboard"
node "$plugin/cursor.mjs"          # preview only
node "$plugin/cursor.mjs" --install
cursor-agent mcp list
```

If Cursor reports `needs approval`, review the Node and launcher paths in the project entry. Once you trust both paths, run `cursor-agent mcp enable flashboard` in this project. Then verify the server and tools.

```sh
cursor-agent mcp list
cursor-agent mcp list-tools flashboard
```

Look for `flashboard: ready` and `flashboard_health`. Listing tools checks the launcher. Ask the agent to check service health and list datasets before granting access to an application.

The installer creates a project-local `.cursor/mcp.json` only if it is absent. If the file exists, it stops and prints the proposed configuration. Merge only the `flashboard` entry under `mcpServers`. Keep the machine-specific paths out of Git. No token is written to the project. Rerun the preview if you move the plugin or change the Node installation. This entry sets up MCP only. Use [project skills](https://github.com/NexusFox88/FlashBoard#install-the-skill) if your client does not load plugin skills.

## Remove

In Claude Code run `/plugin uninstall flashboard@flashboard-tools` followed by `/plugin marketplace remove flashboard-tools`. For Cursor Agent, run `cursor-agent mcp disable flashboard`, then remove only the `flashboard` entry from the project MCP configuration and confirm that the server disappears from `cursor-agent mcp list`. For a manual install, remove only the plugin directory you copied. Revoke the service credential and remove the private profile if no longer in use. Uninstalling never deletes published dashboards.
