# Troubleshooting

With the API URL and administrator token configured, run `flashboard doctor` to identify a failing health, connector-discovery or schema-discovery stage without creating resources. DIAGNOSTIC_FAILED includes the passed checks, failing stage, cause code and retry command. An INVALID_RESPONSE cause can indicate the wrong service URL, an incompatible server or a proxy returning a different JSON document with HTTP 200. Check routing before retrying. This is not a database readiness or embed check.

Start with the error code, the failing command and the operation stage. Do not collect tokens, database URIs or raw private driver logs in issues. Commands below assume the installed CLI and configured environment; see [the Skill quickstart](QUICKSTART.md) and [published installation](REGISTRY_INSTALL.md).

| Symptom/code                          | Check                                                        | Next action                                                                                                                           |
| ------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| CLI unavailable                       | Is @flash_board/cli installed in this application directory? | Install with `npm install --registry=https://registry.npmjs.org @flash_board/cli@0.8.2`, then run `npx --no-install flashboard help`. |
| USAGE_ERROR                           | `error.details.usage` and help                               | Correct all arguments. There is no generic --dry-run flag.                                                                            |
| Health endpoint unreachable           | Service process, port, proxy and FLASHBOARD_URL              | Run `flashboard health`; localhost refers to the machine making the request.                                                          |
| Authentication rejected               | Backend environment and matching admin token                 | Check secret configuration without printing it; do not put it into browser code.                                                      |
| CONNECTOR_NOT_FOUND                   | Running `connectors` inventory                               | Correct the URI scheme or ask the operator about the installed runtime.                                                               |
| DRIVER_UNAVAILABLE                    | Isolated Python environment and installed routes             | Operator installs a compatible profile and restarts; retry the existing saved connection.                                             |
| CONNECTION_SETUP_INCOMPLETE           | details.connectionId, stage, cause and resume                | Connection is already saved. Repair then run connections test/catalog; do not duplicate it.                                           |
| VALIDATION_ERROR                      | details path/pointer and live `schema`                       | Repair the indicated JSON fields, preflight again, then perform a bounded real query.                                                 |
| UNSUPPORTED_QUERY                     | Operation and selected backend                               | Choose a supported query or operator-approved runtime; successful shape validation is not engine certification.                       |
| DATABASE_ERROR                        | Structured reason, source grants and field types             | For timeout/resource_limit narrow data, projection or grouping. Do not blindly repeat expensive queries.                              |
| SESSION_FAILED                        | Saved dashboard ID, row-policy fields and API credentials    | Confirm every chart dataset exposes policy fields and backend credentials are current.                                                |
| ORIGIN_MISMATCH                       | PUBLIC_APP_URL vs FLASHBOARD_IFRAME_ORIGIN                   | Make the renderer origins match; the parent website is a separate origin.                                                             |
| HOST_DENIED                           | Browser URL vs HOST_ORIGIN                                   | Use the exact scheme/host/port; localhost differs from 127.0.0.1.                                                                     |
| iframe refused/blank before loading   | CSP frame-ancestors and proxy X-Frame-Options                | Allow the parent in EMBED_PARENT_ORIGINS. Embed /embed/:id, not the studio.                                                           |
| Session invalid after edit/revocation | Dashboard revision and host authorization                    | Reissue only if access is still allowed. Never drop tenant filters to recover.                                                        |
| Empty chart                           | Query, exposed filters, row policy and NULL behavior         | Compare a bounded authorized result with expected data; empty is not automatically an error.                                          |
| Wrong aggregate totals                | Join keys/cardinality and tenant conditions                  | Repeated join matches multiply rows. Inspect the source and model, not only chart formatting.                                         |
| Missing saved data after restart      | DATA_DIR, persistent volume and CONNECTION_KEY               | Stop writes and inspect the original storage/configuration. Never regenerate the key as a repair.                                     |

## Find the first failed request

Open the browser Network panel and repeat one action. Keep the status, route without query parameters, error code and request ID. Remove bearer tokens, cookies, grant URLs and returned rows before sharing anything.

| Observation                                               | First thing to inspect                                                           |
| --------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Your app rejects the viewer request                       | Current login and active team membership                                         |
| FlashBoard returns `ORIGIN_DENIED`                        | [Exact scheme, host and port](embed/allowed-origins.md)                          |
| Catalog succeeds but the query returns `ANALYTICS_DENIED` | [Granted metric and dimension IDs](embed/analytics-catalog.md)                   |
| HTTP succeeds but a total looks low                       | Result truncation, filters, units and [point explanation](EXPLAINING_RESULTS.md) |
| A chart is waiting                                        | [Queue and execution times](QUERY_RUNTIME.md) for that request                   |

## Preserve state while recovering

Inspect saved connections before retrying a create whose response was lost. Inspect the current dashboard revision before retrying updates or revocation. Names are not unique. Export files must use new paths. Do not use `docker compose down -v` during an upgrade or incident.

For a service created by the published CLI (the default Skill path), run from the application directory:

```sh
docker compose --project-directory analytics-service ps
docker compose --project-directory analytics-service logs --tail=100 flashboard
```

Use the actual deployment directory if you chose a different name. Do not add source-build overlays to this generated deployment.

Only for an existing source-built independent connector overlay, use the same file pair used at startup:

```sh
docker compose -f compose.yaml -f compose.connectors.yaml ps
docker compose -f compose.yaml -f compose.connectors.yaml logs --tail=100 flashboard
```

Review logs privately and redact before sharing. Keep the same driver profile and deployment environment used to start the service. Configuration inspection can reveal secrets; do not paste full `docker compose config` output into a public issue.

For stale writer locks, backups, restoring into a new directory, encryption-key rotation or metadata upgrades, follow the specific [deployment procedure](DEPLOYMENT.md). Do not remove a live writer lock or run multiple instances against the same metadata directory.

## Report a reproducible issue

Run `npx --no-install flashboard version` (or `--version`) for the installed CLI version and Node/platform details. This command works offline without credentials and does not identify the deployed server version; record the service source commit/image tag separately.

Include the commit/version, runtime/profile, database type/version, command name, fixed error code and redacted structural validation details. Use synthetic data and minimal credential-free JSON. State whether failure occurs during connection, discovery, authoring, query, session creation, document framing or renewal. Never attach .env, token-bearing URLs, connection credentials or unredacted metadata backups.

## Client-side request deadline

Optional FLASHBOARD_TIMEOUT_MS sets a per-request deadline from 1 to 300000 milliseconds, including response body reading. Use decimal digits only; invalid values fail before network requests. If omitted, the existing transport-default behavior remains. REQUEST_TIMEOUT does not prove that a write was cancelled; inspect saved state before retrying. No automatic retries are added. The connect command contains several requests, so this is not a total command deadline; a timeout after registration can appear inside CONNECTION_SETUP_INCOMPLETE and its resume instructions. Offline help/version/init/validation do not use this network setting.
