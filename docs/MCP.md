# Build an embedded dashboard through MCP

[Connect a client](https://nexusfox88.github.io/FlashBoard/embedded-analytics-mcp/#connect) · [Choose a Skill](https://nexusfox88.github.io/FlashBoard/embedded-analytics-mcp/#skills) · [Official registry entry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.NexusFox88%2Fflashboard/versions/latest)

Using Claude Code? [Install the repository plugin](https://github.com/NexusFox88/FlashBoard/tree/main/plugins/flashboard) to load the five skills and a pinned CLI launcher together. It uses a separate private profile under your home directory. Check that the client lists `flashboard_health`, then ask for the dataset schema. Skip the manual launcher below if the plugin is active.

Using Cursor Agent? If `cursor-agent mcp list` does not show FlashBoard, [preview and install a project entry](https://github.com/NexusFox88/FlashBoard/tree/main/plugins/flashboard#connect-cursor-agent-from-a-terminal). The installer leaves existing MCP files untouched.

Find `io.github.NexusFox88/flashboard` in the MCP Registry. The launcher uses the npm package `@flash_board/cli` with the positional argument `mcp`. Registering a server does not deploy a database service. For a local project, choose either the registry launch or the explicit configuration below to avoid duplicate tools.

The registry entry uses CLI 0.8.1. For [usage controls](reference/CLI.md#optional-usage-reporting), install npm CLI 0.8.2 as shown below. Both work with the 0.8.1 service. MCP never prompts or enrolls you. A running MCP server honors `flashboard telemetry disable` on subsequent calls.

Your coding agent can discover a database, reuse semantic metrics, verify a query, save a dashboard and generate its host integration through MCP tools. FlashBoard still runs the database/query service; the MCP process is a small stdio adapter over the same SDK used by the CLI. It does not run an LLM, open an additional HTTP port or create a separate permission system.

[Compare MCP dashboard creation](https://nexusfox88.github.io/FlashBoard/agent-friendly-embedded-bi/) in three self-hosted tools. The example separates creating a dashboard from querying it as a customer. [中文实测](https://nexusfox88.github.io/FlashBoard/zh/agent-friendly-embedded-bi/)

## Test the narrowest useful task

With an author credential scoped to an existing connection, ask the client to list available tables, identify a numeric measure and return the proposed grouping without saving anything. Compare the result against `flashboard catalog CONNECTION_ID` under the same identity. A working tool list confirms transport only. A successful catalog read also exercises authorization and the database route.

## Connect an MCP-capable agent

Start a matching FlashBoard service and obtain a private service credential with the required [operation and connection scopes](SERVICE_CREDENTIALS.md). A scoped agent can use an existing connection without receiving its database password. Creating a new connection additionally requires `connections:write` with all-connection authority; provide its read-only database URI privately as `FLASHBOARD_CONNECTION_STRING`. Issuing sessions requires `embeds:write`. Avoid using the bootstrap administration token for routine authoring.

Install the published CLI in your application directory:

```sh
npm install @flash_board/cli@0.8.2
```

Prepare a private environment file outside version control. Its values are configuration for the subprocess, not text to paste into the agent conversation:

```dotenv
FLASHBOARD_URL=http://localhost:4170
FLASHBOARD_TOKEN=REPLACE_WITH_PRIVATE_SERVICE_CREDENTIAL
FLASHBOARD_MCP_OUTPUT_DIR=/absolute/path/to/private-artifacts
```

Create the output directory first and restrict access to it and the environment file. For a new source, add `FLASHBOARD_CONNECTION_STRING` using the [database's URI recipe](DATA_SOURCES.md). The source path in a SQLite/DuckDB URI must be accessible to the **service**, which may be in a container; the output directory belongs to the local **MCP process**.

Configure your agent's MCP launcher to run Node 22.20+ with these arguments. Replace the absolute paths with your actual private environment file and installed CLI entry:

```json
{
  "mcpServers": {
    "flashboard": {
      "command": "node",
      "args": [
        "--env-file=/absolute/path/to/private/flashboard.env",
        "/absolute/path/to/your-app/node_modules/@flash_board/cli/dist/index.js",
        "mcp"
      ]
    }
  }
}
```

This is the common JSON launcher shape; individual agent hosts may use a different settings file or configuration format. The executable and argument list are the integration contract. The installed entry is `/absolute/path/to/project/node_modules/@flash_board/cli/dist/index.js`. Node loads the private environment file; the CLI itself does not automatically load dotenv files. Existing process environment takes precedence, so remove stale `FLASHBOARD_TOKEN` or `FLASHBOARD_ORIGIN` overrides before connecting an authoring credential.

When the connection succeeds, the agent should discover `flashboard_health`, `flashboard_schema`, `flashboard_connections_list` and the other tools. `mcp` keeps stdin/stdout exclusively for MCP; do not run it with a wrapper that prints banners to stdout. It remains attached until the MCP client disconnects.

### Connect Codex

Use the same paths in your Codex configuration. The [setup page](https://nexusfox88.github.io/FlashBoard/embedded-analytics-mcp/#connect) includes both launcher formats.

```toml
[mcp_servers.flashboard]
command = "node"
args = [
  "--env-file=/absolute/path/to/private/flashboard.env",
  "/absolute/path/to/your-app/node_modules/@flash_board/cli/dist/index.js",
  "mcp",
]
```

Start a new session. Ask the agent to list the connections it can see, inspect one catalog and validate a query against a known total. Use a disposable project for your first write.

If validation succeeds but saving fails, check the client's approval for `flashboard_dashboard_create` and the service credential's `dashboards:write` scope separately. A client may require an interactive decision before sending the request. Check the saved dashboards before retrying a write with an uncertain outcome. Keep production approval requirements in place. See [Codex MCP settings](https://developers.openai.com/codex/config-reference/) and [service scopes](SERVICE_CREDENTIALS.md).

When automating Codex CLI with a child process, close the child's input after supplying the prompt. The launcher may wait for additional input. Keep the MCP server's own stdio pipes open for the duration of the session.

## Ask for the result you need

> Use FlashBoard to build an embedded revenue dashboard from my configured database. Reuse existing metric definitions where possible. Verify revenue against known source totals, add country filtering, and generate the integration for my existing application. Use the tenant policy derived from my backend login; verify that another tenant's rows are excluded. Keep credentials and bearer URLs in private files.

The useful completion is a verified dashboard and integration in your application. Tool success alone does not prove that the metric is correct or that the browser flow works.

| Step     | Tools                                                                                                  | Evidence to keep                                                                               |
| -------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Discover | `health`, `connectors`, `connections_list`, `catalog`                                                  | Existing connection ID, real columns and supported capabilities. Use `connect` once if needed. |
| Model    | `schema`, `datasets_list`, `dataset_create`, `views_list`, `metrics_list`, `metric_get`, `view_create` | An explicit dataset and reusable named metrics, with declared grain.                           |
| Verify   | `sql_validate`, `sql_preview`, `dataset_check`, `view_check`, `query_validate`, `query`                | A bounded result compared with known source values; validation alone is insufficient.          |
| Save     | `dashboard_validate`, `dashboard_create`, `asset_revision`, `dashboard_update`                         | Persisted dashboard ID and version. Save is not a versioned publish/rollback workflow.         |
| Embed    | `host_init`, `embed_create`, `chart_query`, `chart_export`                                             | New integration directory, private scoped session file, tenant-scoped results and CSV.         |
| Maintain | `view_usage`, `asset_revision`, resource update/delete tools, `embed_revoke`                           | Inspected dependencies and explicit conflict handling.                                         |

All tool names have the `flashboard_` prefix. The advertised tool index keeps schemas small: fetch `flashboard_schema` for the relevant nested `input`, `options`, `policy` or `context` document. It returns the existing live service schema; field constraints and permission checks still run in the shared implementation.

For updates, read `asset_revision` with `kind` set to `dataset`, `semanticView` or `dashboard`. Pass its `version` as `expectedVersion`. On `REVISION_CONFLICT`, reload the resource and reconcile the edit; never blindly retry the same write.

## Keep the host responsible for access

`embed_create` takes a dashboard ID, a policy matching schema `embed`, and a **new filename** such as `preview-session.json`. It writes the bearer URL/token to that file with mode `0600`; the tool returns only its path, dashboard ID and expiry. `chart_export` likewise writes a new private CSV and returns its path and row metadata. Existing files are never overwritten. Names cannot contain path separators.

These files remain sensitive: the agent should not read their token contents into chat, commit them, or serve them as public assets. The adapter prevents direct token output from session creation; it cannot restrict unrelated filesystem tools granted to the coding agent.

`host_init` creates a new directory under `FLASHBOARD_MCP_OUTPUT_DIR`:

- `mode: "local"` generates the fixed-policy, loopback development host and existing-backend integration modules. It has **no application login**.
- `mode: "oidc"` generates the OIDC host. It needs the user's real issuer/client configuration and trusted identity-to-tenant mapping.

Follow the generated README and [iframe integration guide](EMBEDDING.md). In production, your backend authenticates its user, determines dashboard access and row restrictions, and issues short-lived sessions. An agent's author-time identity simulation or a browser-provided tenant field is never that authorization.

To verify an existing session through MCP, start a separate client with its private `FLASHBOARD_TOKEN` and exact `FLASHBOARD_ORIGIN`. Only viewer operations such as `chart_query` and `chart_export` are permitted; catalog, SQL authoring and metadata writes remain denied. `chart_query` uses the saved chart's declared filters, dates, drill paths and opt-in explanation contract. A service credential is administrative and is **not** a substitute for this tenant-scoped verification.

## Errors and limits

Service failures are MCP tool results with `isError: true` and the existing `{error: {code, message, details}}` envelope in `structuredContent`. Shared document-validation failures use `VALIDATION_ERROR` with bounded, sanitized issues. MCP-level argument or protocol validation can instead produce the SDK's standard error text; do not assume every rejected tool call contains JSON. Successful tools return `{result: ...}` in `structuredContent` and an equivalent JSON text block.

- `CONNECTION_SETUP_INCOMPLETE`: registration succeeded; resume the returned connection ID rather than creating another one.
- `MCP_SOURCE_REQUIRED`: configure the source URI privately or reuse an existing connection.
- `MCP_OUTPUT_REQUIRED` / `OUTPUT_ERROR`: configure an existing writable private output directory.
- `OUTPUT_EXISTS` / `TARGET_EXISTS`: choose a new artifact or directory name; the existing one was preserved.
- `MCP_BUSY`: eight operations are already active; wait for one to finish.
- `MCP_RESULT_TOO_LARGE`: the serialized result exceeds 1 MiB. Narrow the result or export CSV. A write may already have committed: inspect state before retrying.

Each service request defaults to a 60-second client deadline, overridable with `FLASHBOARD_TIMEOUT_MS` (1–300000). The service's own read-only execution, query timeout and result limits still apply. The stdio receive buffer is bounded to 1 MiB. No operation is automatically retried. MCP cancellation/disconnection is not a guarantee that a database query or metadata write has stopped; inspect state and rely on the service's execution limits.

The adapter reuses the [official TypeScript MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk) for tool registration, protocol negotiation and stdio transport. Its complete upstream license is included in the CLI package's `THIRD_PARTY_NOTICES`.

## Restore a retained definition

The development tools `asset_history`, `asset_snapshot`, `asset_diff` and `asset_restore` share the CLI/SDK [history workflow](ASSET_HISTORY.md). Pass `{kind,id,version,options:{expectedVersion,validation?}}` to restore. Review differences and dependencies first, then query and renew host sessions after a successful change. History can contain private SQL/model conditions; embed credentials cannot read it. A stale expectedVersion returns REVISION_CONFLICT. Missing history, deleted assets and source data cannot be reconstructed by this operation.

## Publish a coordinated change

Use drafts to edit a dependency component without changing live definitions. Check and preview it, publish atomically, then renew host sessions; a release can be rolled back as a complete component when its versions still match. See [the full release workflow](RELEASE_WORKFLOW.md) for CLI/SDK/MCP and HTTP operations, separate draft/publisher scopes, fresh SQL validation context, conflicts and retention.

## Diagnose execution

Use `flashboard_runs_list`, `flashboard_run_get` and `flashboard_run_cancel` with the server request ID from query results or errors. Reads/cancellation are restricted to the configured credential, except the bootstrap administrator. A cancelled tool transport is not a confirmed database cancellation: inspect the run. See [query diagnostics](QUERY_RUNTIME.md).

FlashBoard exposes `flashboard_query_diagnose({input})`: runs an authorized query and returns private author SQL, parameter types, safe driver codes, next actions and correlated execution status without bound values or result rows. Check `outcome`; never forward this report to a viewer. Both `datasets:read` and `queries:execute` are required. Asset update tools require the version observed before editing; the service now rejects unconditional updates. [Diagnostic guide](QUERY_RUNTIME.md#diagnose-an-author-query).

### Review an unpublished dashboard

**New in 0.2.2.** If the server advertises `draftEmbed`, use `flashboard_draft_embed` with `{id,input,file}`. Pass the draft ID, [review options](RELEASE_WORKFLOW.md#review-the-draft-in-your-app) and a fresh filename inside the MCP output directory. The tool returns the path and session receipt. Let your trusted host read the private file. Never paste its contents into the conversation.

## Check a draft before handoff

With a development CLI advertising `flashboard_test`, start MCP at the application root with the operator-provided `FLASHBOARD_TEST_CONTEXT` and `FLASHBOARD_URL`. Call `flashboard_test` with `{}`. It reads [the same reviewed suite](ANALYTICS_TESTS.md) from `analytics/acceptance.json` as the CLI. Session data stays in private files. Check `structuredContent.result.exitCode` on every successful tool response. On 1, use the field path and request ID to fix the model and preview again. On 2, resolve the missing or mismatched test context. Only hand off a passing revision to the publisher.
