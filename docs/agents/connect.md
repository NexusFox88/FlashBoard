# Connect your coding agent

Give your agent a task it can verify. If the app already fetches authorized rows, ask for a local chart. If the agent needs to discover fields or save a dashboard, give it a connection ID and a scoped author credential.

## Choose one entry point

| You already have                | Use                                     | First result to check                      |
| ------------------------------- | --------------------------------------- | ------------------------------------------ |
| A Skill-compatible coding agent | Install the Skill below                 | `flashboard` appears in the installed list |
| An MCP client                   | [Connect the MCP server](../MCP.md)     | Read the permitted catalog                 |
| A terminal or build job         | [Use the CLI](../CLI_WORKFLOW.md)       | Inspect a preview before modifying the app |
| A React app with rows           | [Install a component](../COMPONENTS.md) | Render the supplied rows without a service |

## Install the Skill

Inside the application project, run the following and choose your agent when prompted.

```sh
npx skills add NexusFox88/FlashBoard --skill flashboard
npx skills list
```

Open a fresh agent session in that project. Try a read-only task first.

> Use the FlashBoard Skill. Identify the app framework and the login boundary. Show where you would add a single revenue chart. Do not edit files, print configuration values or query customer rows.

## Make the first change reviewable

Ask for a preview that names the route, files, dependencies and any conflict. Verify which server endpoint supplies the viewer grant. Keep your login code under application control. If you have no data yet, [try the five-order sample](../FIRST_DASHBOARD.md).

For a live source, [prepare the service](service.md) and [author the first report](workflow.md). You can also inspect the [installed Skill instructions](../../skills/flashboard/SKILL.md).
