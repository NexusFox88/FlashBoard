# FlashBoard for coding agents

Build a customer dashboard, wire up a single React chart, check tenant isolation or review a metric change. The plugin includes five [skills](skills/) and a local MCP launcher. It runs no install hooks. Your application still controls sign-in.

## Set up the local tools

Use Node 22.20+ and a [FlashBoard service](https://flashboard.mintlify.app/installation). Run these commands in a terminal on macOS or Linux. Review the package and the [launcher](start.mjs) first.

```sh
umask 077
mkdir -p "$HOME/.config/flashboard"
npm install --prefix "$HOME/.config/flashboard" --save-exact --ignore-scripts @flash_board/cli@0.8.1
touch "$HOME/.config/flashboard/plugin.env"
chmod 600 "$HOME/.config/flashboard/plugin.env"
```

Open that file in a local editor. Set `FLASHBOARD_URL` to your HTTPS service origin or local loopback URL and `FLASHBOARD_TOKEN` to a [scoped author credential](https://flashboard.mintlify.app/service-credentials). For file exports set `FLASHBOARD_MCP_OUTPUT_DIR` to an existing private directory. Prefer a registered source. Only set `FLASHBOARD_CONNECTION_STRING` when registering a new read-only source. Never put these values in chat, Git, or a plugin manifest.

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

## Remove

In Claude Code run `/plugin uninstall flashboard@flashboard-tools` followed by `/plugin marketplace remove flashboard-tools`. For a manual install, remove only the plugin directory you copied. Revoke the service credential and remove the private profile if no longer in use. Uninstalling never deletes published dashboards.
