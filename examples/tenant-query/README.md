# Which open-source embedded BI tools work with coding agents?

[English walkthrough](https://nexusfox88.github.io/FlashBoard/agent-friendly-embedded-bi/) · [中文实测](https://nexusfox88.github.io/FlashBoard/zh/agent-friendly-embedded-bi/)

Run one tenant-scoped metric with FlashBoard, Apache Superset or Metabase. Use an empty PostgreSQL 17 database. Keep credentials in server configuration. Run [orders.sql](orders.sql) as the database owner and grant your BI reader SELECT on public.orders. The reader must see all four rows so the test exercises application filtering. Use synthetic data only.

```sh
psql -X -v ON_ERROR_STOP=1 -f orders.sql
```

| Viewer | No region selected |   US |
| ------ | -----------------: | ---: |
| acme   |               4000 | 2600 |
| beta   |               9000 | 8000 |

An unscoped sum returns 13000, or 10600 with US selected. Repeat in the same order with a fresh viewer token per tenant. The host resolves the tenant from membership. Never use a tenant taken directly from a request. Changing region should not change the tenant.

## FlashBoard 0.8.1

Register public.orders and the four fields. Define revenue as SUM(amount), use region as a dashboard text filter, and allow filters. See the [working host](../tenant-starter/host.mjs) and [dataset setup](../tenant-starter/setup.mjs) for a separate database with a similar field named market. Use region throughout for this fixture.

```js
const grant = await issuer.createEmbed(dashboardId, {
  expiresIn: 120,
  allowedOrigins: [hostOrigin],
  permissions: { filters: true },
  rowFilters: [{ field: "tenant", op: "eq", value: verifiedTenant }],
});
```

Use the short-lived grant in the authorized app origin. Use the viewer client's queryChart with an empty filter list, then with `[{ field: "region", op: "eq", value: "US" }]`. Keep issuer credentials on the server.

## Apache Superset 6.1.0

Enable EMBEDDED_SUPERSET. Register the physical table, save the revenue metric, add its chart to an embedded dashboard, and configure a region filter. Use [guest tokens](https://github.com/apache/superset/tree/master/superset-embedded-sdk) with the embedded dashboard ID and one rule from a server-owned map.

```python
clauses = {"acme": "tenant = 'acme'", "beta": "tenant = 'beta'"}
rls = [{"clause": clauses[verified_tenant]}]
```

For a query-layer check inside a Superset request with an authenticated guest, assert that the security manager resolves the rule and run the following with the registered SqlaTable. The dashboard resource and allowed domains require a separate browser test.

```python
assert security_manager.get_guest_rls_filters(table)
for filters in ([], [{"col": "region", "op": "==", "val": "US"}]):
    result = table.query({"metrics": ["revenue"], "filter": filters,
                          "columns": [], "is_timeseries": False})
    print(result.df.iloc[0]["revenue"])
```

## Metabase OSS 0.66.3

Save this as a native question. Set both variables to Text, require tenant, then publish for guest embedding with tenant **locked** and region **editable**. [Metabase parameter reference](https://www.metabase.com/docs/latest/embedding/static-embedding-parameters)

```sql
SELECT SUM(amount) AS revenue FROM public.orders
WHERE tenant={{tenant}} [[AND region={{region}}]]
```

Sign a short-lived guest token on the server with `resource: {question: questionId}` and `params: {tenant: verifiedTenant}`. Run the guest question twice, with no region and with region US. For a dashboard repeat the test on each card to verify every filter connection. A locked question parameter is specific to that question.

## What can the agent write?

Connect an author client to each product's MCP server. Call tools/list, following pagination if present. Look for flashboard_dashboard_create, generate_dashboard or dashboard_write respectively. Inspect the input schema and granted permissions before making changes. Tool discovery alone does not demonstrate a successful write. Keep this author connection out of the customer application.

To try an author write, use a disposable instance and call the matching tool through your MCP client. Use a valid chart or question ID from that instance. These are argument shapes, with local variables in place of IDs.

```js
// FlashBoard. The metric and dataset must already exist.
await client.callTool({
  name: "flashboard_dashboard_create",
  arguments: {
    input: {
      title: "Sales",
      permissions: { filters: true },
      filters: [{ field: "region", label: "Region", type: "text" }],
      charts: [
        {
          id: "revenue",
          title: "Revenue",
          type: "metric",
          y: "revenue",
          query: { datasetId, semantic: { viewId, metrics: ["revenue"] } },
        },
      ],
    },
  },
});

// Superset. Use an existing chart on the orders dataset.
await client.callTool({
  name: "generate_dashboard",
  arguments: {
    request: { chart_ids: [chartId], dashboard_title: "Sales" },
  },
});

// Metabase. Use the saved SQL question as the first card.
await client.callTool({
  name: "dashboard_write",
  arguments: {
    method: "create",
    name: "Sales",
    ops: [{ op: "add_card", id: -1, card_id: questionId }],
  },
});
```

Inspect the returned content for errors and verify the saved dashboard before retrying. These calls create content. They do not configure customer access.
