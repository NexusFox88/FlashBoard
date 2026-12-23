# @flash_board/schema

Validate FlashBoard datasets, metrics, dashboard definitions and embed policies with TypeScript and Zod before deployment.

[Working example](https://nexusfox88.github.io/FlashBoard/analytics-as-code/) · [Install FlashBoard](https://flashboard.mintlify.app/installation) · [Source](https://github.com/NexusFox88/FlashBoard)

[FlashBoard](https://nexusfox88.github.io/FlashBoard/) · [Test two tenants in one iframe](https://nexusfox88.github.io/FlashBoard/multi-tenant-analytics/)

Shared TypeScript types and Zod schemas for FlashBoard datasets, structured queries, dashboards, filters and embed policies. This package performs local validation only: it has no HTTP client, database connection, credential store or agent runtime.

Install the matching archive from the same release bundle as your client/CLI/React packages. Its pinned Zod dependency is installed by npm. Install `npm install @flash_board/schema@0.4.2` for registry installation.

## Validate an authored definition

```ts
import { dashboardInputSchema, validationIssues } from "@flash_board/schema";

// authoredDefinition is an unknown JSON value read by your application.
const result = dashboardInputSchema.safeParse(authoredDefinition);
if (!result.success) {
  const diagnostics = validationIssues(result.error);
  // Use these bounded diagnostics to repair the input; do not log raw input.
} else {
  const definition = result.data;
  // Send definition through the client validateDashboard/createDashboard flow.
}
```

Other public input validators include querySchema, datasetInputSchema and embedInputSchema. Infer or import Query, DashboardInput, Dataset, Filter and EmbedInput types instead of duplicating their shapes. The package includes JavaScript and TypeScript declarations; runtime validation remains necessary for untrusted JSON even when application code uses TypeScript.

## What validation establishes

Local schema acceptance checks document structure and implemented cross-field rules. It does not establish that a dataset exists, columns are registered, the connector supports an operation, database grants permit access or the result is correct. Follow it with service preflight and a bounded real query. Service preflight itself does not execute SQL or reserve metadata against concurrent changes.

The running service exposes JSON Schema through the client's getInputSchema method or CLI schema command. Use that interface when authoring against a deployed service whose version may differ from the local package. JSON Schema does not express every custom refinement, authorization rule or backend limitation. Match package/service versions and retain server-side validation.

## Keep inputs and saved resources separate

DashboardInput is an authored definition. A saved Dashboard also has server-issued identity and revision fields. Remove response-only id/createdAt/updatedAt before submitting an update, and pass the observed updatedAt separately as the client's expectedRevision or CLI --if-revision.

Embed policy validation does not grant permission. Only the authenticated host backend chooses which dashboard and row restrictions the user may access; the service issues and validates the scoped credential. Browser-selected filters are not authorization. Keep database connection strings and admin tokens out of authored JSON, prompts and browser bundles.

Structured queries use registered fields and supported operators, not arbitrary SQL. The execution boundary owns dialect handling and parameter binding. This package is a public contract, not an alternative execution or authorization layer.

## New in 0.2.2

Use `draftEmbed` for versioned review sessions and `chartQuery.drill.period` to select current or previous detail rows. See [draft review](https://flashboard.mintlify.app/releases#review-the-draft-in-your-app) and [comparison drill](https://flashboard.mintlify.app/drilldown#compare-the-rows-behind-two-periods).

## Order actions and private links in 0.3.1

Use the [iframe integration guide](https://flashboard.mintlify.app/embedding#open-an-order-from-a-dashboard-row) for signed `openOrder` actions and private bookmarks. Your application supplies the order endpoint, verified login and per-user view store. Check the first query after restoring and test a different account.
