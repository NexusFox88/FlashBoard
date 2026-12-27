# @flash_board/schema

Validate dashboard JSON, metric queries and embed policies locally with Zod and TypeScript. Check analytics definitions in CI before deploying.

[Choose an integration](https://nexusfox88.github.io/FlashBoard/#start) · [Check metric results](https://flashboard.mintlify.app/analytics-tests) · [0.8.1 upgrade guide](https://flashboard.mintlify.app/upgrade)

[Follow a metric change through Git](https://nexusfox88.github.io/FlashBoard/analytics-as-code/) · [Download the review exercise](https://nexusfox88.github.io/FlashBoard/reviewed-metrics.tar.gz)

Check the expected shape of the sample data before mapping your own rows. [Explore four React templates](https://nexusfox88.github.io/FlashBoard/components/#templates) · [Browse source](https://github.com/NexusFox88/FlashBoard/tree/main/examples/starters)

## Validate a dashboard before opening a pull request

Run locally with Node.js 22+. No database, service or credentials are needed.

```sh
npm install @flash_board/schema@0.8.1
```

Save as `check.mjs` and run `node check.mjs`. Pass a file with `node check.mjs dashboard.json` to check an authored definition instead.

```js
import { readFile } from "node:fs/promises";
import { dashboardInputSchema, validationIssues } from "@flash_board/schema";

const file = process.argv[2];
const input = file
  ? JSON.parse(await readFile(file, "utf8"))
  : {
      title: "Orders",
      charts: [
        {
          id: "total",
          type: "metric",
          title: "Revenue",
          y: "revenue",
          query: {
            datasetId: "orders",
            semantic: { viewId: "sales", metrics: ["revenue"] },
          },
        },
      ],
    };
const result = dashboardInputSchema.safeParse(input);
if (result.success) {
  console.log("Valid dashboard");
} else {
  console.error(validationIssues(result.error).map((issue) => issue.path));
  process.exitCode = 1;
}
```

Expect `Valid dashboard`. Try a file containing `{"title":"Orders","charts":[]}`. The process exits with code 1 and identifies the charts field. Keep raw input out of CI logs.

## What belongs in CI?

| Change                        | Local validator      | Check against the running service           |
| ----------------------------- | -------------------- | ------------------------------------------- |
| Dataset fields                | datasetInputSchema   | Source columns and read access              |
| Dimensions, metrics or limits | querySchema          | Real totals and metric grain                |
| Dashboard JSON                | dashboardInputSchema | Dependencies and a private viewer preview   |
| Viewer restrictions           | embedInputSchema     | Two tenants, allowed origins and revocation |

Local validation checks structure. It cannot establish whether an ID exists, a formula matches the business definition or a viewer is authorized. Use the [CLI](https://www.npmjs.com/package/@flash_board/cli) for live checks and approval before applying changes. The package exports TypeScript types including `DashboardInput`, `Query` and `EmbedInput`.

[Source](https://github.com/NexusFox88/FlashBoard/tree/main/packages/schema) · [Documentation](https://flashboard.mintlify.app/) · [Report a problem](https://github.com/NexusFox88/FlashBoard/issues) · MIT
