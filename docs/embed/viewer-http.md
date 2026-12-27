# Issue, query and revoke a viewer over HTTP

Run a full session against PostgreSQL with curl, Node.js and Python. The sample creates five orders across two tenants. Ada can read three orders worth $4,000. After revocation, even the list of fields must be inaccessible.

## Run all three clients

Extract the [Next.js project](https://nexusfox88.github.io/FlashBoard/next-postgres.tar.gz) in a new folder. Use Node.js 22.20 or newer, Docker Compose v2, Python 3, Bash, curl and jq. The runner creates temporary credentials and removes its containers and database on exit.

```sh
npm ci
node run.mjs --http
```

Each client must report GB 1400, US 2600 and a final 403. Inspect [curl](../../examples/next-postgres/http/client.sh), [Node.js](../../examples/next-postgres/http/client.mjs) or [Python](../../examples/next-postgres/http/client.py). Python uses only its standard library. Run `npm test` after installing Chromium with `npx playwright install chromium` to check the browser and PostgreSQL query counts.

## HTTP contract for 0.8.1

Use POST with Content-Type application/json. All paths below follow `/api/dashboards/{id}/`. Send a bearer credential for the role in each row. Viewer calls also need the permitted Origin.

| Path                    | Caller                 | Request                                                                                                           | Expected result                                                                      |
| ----------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `embed`                 | Host with embeds:write | [Short lifetime, allowed origin, server-derived row policy and explicit analytics grant](create-embed-session.md) | Keep sessionId on the server. Give the viewer only the token or iframe URL it needs. |
| `analytics/catalog`     | Viewer                 | `{}`                                                                                                              | [Allowed view and field IDs](analytics-catalog.md)                                   |
| `analytics/query`       | Viewer                 | viewId, metrics, dimensions and optional filters                                                                  | columns, rows and truncated                                                          |
| `embed/sessions/revoke` | Host with embeds:write | `{"sessionId":"<issued ID>"}`                                                                                     | Successful revocation                                                                |
| `analytics/catalog`     | Same viewer            | `{}`                                                                                                              | HTTP 403                                                                             |

For example, use the view ID from the catalog and only the approved fields.

```json
{
  "viewId": "<catalog viewId>",
  "metrics": ["revenue"],
  "dimensions": ["country"]
}
```

The HTTP clients above can read the 403 directly. In a browser, [origin checks can hide the status](allowed-origins.md). A 400 indicates invalid input. On 401 or 403, remove the result and recheck the current login, scope and origin. On an incomplete result, show a narrower filter or an error. Never present truncated rows as the full total. After a role change, [block reissue and revoke old access](revoke-user-access.md). Removing the iframe alone leaves any copied URL usable until expiry or revocation.

## Connect a different backend

Use the [host examples](../../examples/host-adapters/README.md) for Nuxt, Django, FastAPI, Rails and Laravel. They issue fixed-dashboard iframe URLs and do not enable custom queries. Keep authentication and CSRF protection in your host. For an iframe, allow the renderer origin on the grant and the host origin in EMBED_PARENT_ORIGINS. For a direct browser query, allow the application's origin on the grant.
