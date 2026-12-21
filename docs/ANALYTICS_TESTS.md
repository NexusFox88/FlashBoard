# Test a dashboard before publishing

A chart can render successfully and still overstate revenue. Give your coding agent an independent answer to check before it hands a change to the publisher.

**Development builds only.** Use a matching CLI, renderer and service with `test` in `flashboard help`. The public 0.2.2 release does not include this workflow.

## Check one number

Suppose the largest order in your frozen test data is $240. The draft dashboard should show $240 for tenant Alpha. If the agent accidentally sums all orders, the chart still loads. This check catches that mistake.

1. [Configure the test tenant and pull the project](RELEASE_WORKFLOW.md#preview-and-promote-a-git-change-development-build). Use a disposable test database. Confirm the expected value independently against that snapshot.
2. Before creating a preview, commit the following file as `analytics/acceptance.json` alongside your proposed edit. Replace `dashboard.one` with the dashboard filename without `.json`, `total` with the chart ID, and `revenue` with the query result alias. Keep sensitive values out of Git.
3. Have someone review the business rule and reference value separately from the proposed model change.

```json
{
  "version": 1,
  "cases": [
    {
      "id": "largest-order",
      "asset": "dashboard.one",
      "chart": "total",
      "session": "primary",
      "context": "fixture",
      "kind": "amount",
      "field": "revenue",
      "expected": "240"
    }
  ]
}
```

Run from your application root with the developer credential and `FLASHBOARD_URL` set to your test service.

```sh
flashboard validate
flashboard plan test
private_dir=$(mktemp -d)
flashboard preview test dashboard.one review.json "$private_dir/session.json"
```

Save the returned review digest for the approval step. Only the trusted staging host and test job should have access to the viewer session.

## Bind a viewer to a known snapshot

The test operator supplies a private JSON file. The `expected` entry describes the reference data. The session's `context` describes the actual grant and database fixture. Derive those facts independently. The runner compares the declarations. It cannot detect a changing database behind an unchanged snapshot label. If you cannot establish a shared snapshot, stop the release.

Create `context.json` in the private directory outside Git. Replace the example path with the absolute path to the session file and set `origin` to the allowed parent origin, without a trailing slash. Use the same owner as the running CLI and mode 0600 for both files.

```json
{
  "environment": "test",
  "expected": {
    "fixture": {
      "snapshot": "sales-v1",
      "tenant": "alpha",
      "identity": "viewer",
      "currency": "USD",
      "timezone": "UTC",
      "window": "all",
      "grain": "total"
    }
  },
  "sessions": {
    "primary": {
      "origin": "https://staging.example.com",
      "sessionFile": "/absolute/private/session.json",
      "context": {
        "snapshot": "sales-v1",
        "tenant": "alpha",
        "identity": "viewer",
        "currency": "USD",
        "timezone": "UTC",
        "window": "all",
        "grain": "total"
      }
    }
  }
}
```

```sh
chmod 600 "$private_dir/context.json"
export FLASHBOARD_TEST_CONTEXT="$private_dir/context.json"
flashboard test
```

The test command uses the private viewer grant. It needs no author token. You should see `{"exitCode":0,"passed":1,"failures":[]}`. For a different project location use `flashboard test path/to/analytics`.

| Exit | What happened                           | Next action                                                                                              |
| ---- | --------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 0    | All checks passed                       | Review the affected dashboards and exact file digest.                                                    |
| 1    | An assertion failed                     | Use `id`, `asset`, `path`, `expected`, `actual`, `hint` and the optional `requestId` to investigate.     |
| 2    | The comparison could not be established | Verify the fixture, scope, environment, session expiry and browser installation. Rerun before approving. |

For example, an `AMOUNT` failure at `rows.0.revenue` with `above reference` tells you to check the aggregation and join grain. Correct the model, rerun the plan and create a fresh preview with new output filenames. Update the private session path and rerun the original checks. Never loosen the expected value to match the new output.

## Find the first fix

A failed run returns a short `summary` and the complete `failures` list. Both the CLI and MCP use the same paths. If one assertion fails and another check cannot run, exit 2 takes priority. Restore the test conditions first, then rerun every case.

For example, two correct totals can come from two different draft versions. When you see `otherSession.draft`, look up the draft and version you approved. [Renew the second grant](#keep-release-approval-separate) for that revision. Keep the first grant and your expected totals unchanged.

| Reported path                           | What to check                                                                                                                                             |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `acceptance.json.cases.0.expected`      | The first case needs a decimal **string** such as `"240.00"`. Review any file correction and obtain fresh approval. Indexes start at zero.                |
| `FLASHBOARD_TEST_CONTEXT`               | Confirm the job has a readable private JSON file owned by its user, mode 0600, with `expected` and `sessions`. Keep the contents out of logs and prompts. |
| `session.context.snapshot`              | Compare the viewer fixture and reference snapshot independently. If they differ, rerun against the same frozen data. Never relabel a live source.         |
| `session.sessionFile`                   | Check the absolute path, owner and permissions. Renew the preview grant if needed.                                                                        |
| `session.origin` or `session.dashboard` | Check the exact parent origin, dashboard access and grant expiry. Use the origin without a path or trailing slash.                                        |
| `session.query`                         | Inspect the chart input and permissions. When a request ID is available, an authorized operator can run `flashboard runs get REQUEST_ID`.                 |
| `rows.0.revenue`                        | Compare the aggregation, grouping and effective filters to the approved business rule.                                                                    |

For isolation checks, `otherSession` identifies the second viewer. Private context paths describe the role of the grant and the field. They omit the file location, tenant name and reference values.

## Choose the check that matches the risk

Use 1–100 cases with unique IDs. Every case has `id`, `asset`, `chart`, `session`, `context` and `kind`. Query cases accept optional structured chart input in `query`. Scalar checks require one complete row. Use decimal strings for `expected` and any optional absolute `tolerance`. The default tolerance is zero. Request precise decimal strings from the source when numeric conversion could lose precision.

| Kind         | Additional fields                                                                | What must be true                                                                                                                                          |
| ------------ | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `amount`     | `field`, `expected`                                                              | The amount matches the reference.                                                                                                                          |
| `distinct`   | `field`, `expected`                                                              | The distinct count matches an independent count of business keys.                                                                                          |
| `ratio`      | `field`, `numerator`, `denominator`                                              | The ratio matches the two aggregate columns in the row.                                                                                                    |
| `null`       | `field`                                                                          | The value is explicitly null. Use this for zero denominators.                                                                                              |
| `comparison` | `field`, `expected`, `current`, `previous`                                       | Both half-open windows and timezones match, along with the selected value. Use objects like `{"start":"2026-03-10","end":"2026-03-11"}`.                   |
| `columns`    | `columns`                                                                        | The authorized aliases match in order, for example `["id","amount"]`.                                                                                      |
| `isolation`  | `field`, `expected`, `otherSession`, `otherContext`, `otherExpected`, `sharedId` | Two grants for the same draft and version see the same business ID and their own tenant's expected amount.                                                 |
| `iframe`     | `visible`                                                                        | Chromium sees the unpublished preview marker and the exact displayed metric, comparison value or table cell in the requested chart. Uses the default view. |
| `restored`   | `field`, `expected`                                                              | A fresh live viewer sees the expected value after rollback.                                                                                                |

### Trace a failed iframe check

The browser loads the full dashboard. FlashBoard compares the target chart's live `X-Request-Id` with **Query details** on the rendered tile. The CLI does not issue an extra chart query. Budget for all charts that the dashboard loads.

| Reported `actual`            | Next step                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `no chart response`          | Verify the renderer URL, allowed origin and chart ID. There is no chart request ID to look up.                                                   |
| `chart query failed`         | Exit 2. Inspect the failing request with `flashboard runs get REQUEST_ID` using an authorized operator credential.                               |
| `expected value not visible` | Check the default filters and number formatting against the reviewed value. The report identifies the browser query.                             |
| `request ID mismatch`        | Check that your proxy forwards `X-Request-Id` and the renderer is on the matching version. A page containing the right number alone cannot pass. |

`apply` checks SQL dependencies before it starts browser tests. If it stops with `DATABASE_ERROR`, look up the preflight request and restore the source first. Run `flashboard test` again with a valid preview before retrying the approved change.

For `isolation`, issue both tenant sessions from the same draft ID and version. Recreating a preview for just one tenant can leave two correct totals that belong to different edits. In that case the CLI returns `CONTEXT_MISMATCH` with exit code 2 before querying either tenant.

For `iframe`, install the browser in the job that runs the CLI. The check opens an isolated parent page at the configured origin and loads the real FlashBoard renderer. Test your application's own login and routing separately.

```sh
npm install --save-dev playwright-core@1.65.2
npx --no-install playwright-core install chromium
```

## Keep release approval separate

Give the agent access to `flashboard test` or call `flashboard_test` with `{}` over MCP from the project root. Check `structuredContent.result.exitCode` even when the tool call succeeds. Keep the private files, service URL and publisher credential under the workflow operator's control.

Project preview sessions last at most five minutes. When one expires, use the original developer grant to issue another for the same draft and version. In a private options file supply `{"expectedVersion":1,"dashboardId":"PHYSICAL_ID"}` with your actual values and any required SQL `validation`. The service chooses the viewer policy.

```sh
flashboard drafts project-preview DRAFT_ID "$private_dir/options.json" "$private_dir/renewed.json"
```

Point `sessionFile` at the new file. In the protected job, [apply the approved revision](RELEASE_WORKFLOW.md#apply-once-and-recover-safely) with the same test context. A new `apply` reruns the reviewed suite and requires a check against the approved draft and version. Either failure code blocks the write. Changing the suite invalidates the approval. Restrict the publisher credential to this trusted job because direct API publication does not run project files.

After rollback, issue a new live session. Run `restored` against the original value in a separate verification checkout with the matching asset map. Keep the original reviewed files unchanged. A successful check verifies the number. Use the release history to confirm which revision restored it.
