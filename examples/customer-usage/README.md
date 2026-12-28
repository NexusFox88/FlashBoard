# Show customers where their AI usage went

A model step can arrive twice. A gateway can record a retry. A paid invoice can cover a whole month. This example uses [FlashBoard’s React chart](../../packages/react/) to inspect one customer's model usage and keeps the four numbers separate.

## Run the example

From the repository root with Node 24 and npm, run

```sh
npm ci
npm run build:packages
node --test tests/customer-usage.test.mjs
node examples/customer-usage/demo.mjs
```

Open [localhost on port 4216](http://127.0.0.1:4216/). Use **Show table** to check the input and output tokens. Change the workspace to **Paper Supply**. The previous chart and totals disappear before the new report loads.

| June 11 UTC                   | Studio North | Paper Supply |
| ----------------------------- | -----------: | -----------: |
| Model steps in SQLite         |            2 |            1 |
| Estimate using recorded rates |       $11.50 |        $5.00 |
| Langfuse project cost         |       $11.25 |        $4.75 |
| LiteLLM attempts              |            3 |            1 |
| LiteLLM spend                 |       $11.75 |        $5.00 |
| Selected Stripe invoice paid  |       $49.00 |       $19.00 |

Both workspaces are synthetic and public. The demo uses a real in-memory SQLite ledger, fixture responses and a local React bundle. It makes no model calls, signs nobody in and processes no payments. The workspace selector simply chooses a demo. **Never expose the demo routes to real data.**

## Record accepted steps on the server

Import the [adapters](adapters.mjs) from server code. Open one writable ledger on your application host. Take the workspace from a verified server-side session. Keep a stable occurrence ID and the rate that applied when the step ran.

```js
import Database from "better-sqlite3";
import { ledger } from "./adapters.mjs";

const store = ledger(new Database("usage.sqlite"));
const step = { id: "run_7-step_1", day: "2026-06-11", model: "Atlas" };
const rate = { input: 4, output: 15 };

const options = {
  onFinish: async ({ totalUsage }) => {
    store.record(verifiedTenant, step, totalUsage, rate);
  },
};
```

Pass `options` to [AI SDK generateText](https://ai-sdk.dev/docs/ai-sdk-core/generating-text) for one model and one step. For multi-step runs, record each completed step with its own stable ID, model and usage. Omit the whole-run callback in that case. Never save the prompt, completion or key. Your host owns durable delivery and retries.

The SDK adapter expects both token counts. A missing count fails. An actual zero stays zero. Identical retries are harmless. A replay with different counts, model, date or cost fails. The sample accepts only nonnegative whole USD rates per million tokens and stores integer microdollars. For Atlas the input million contributes $4 and 400,000 output tokens contribute $6. Account for cache, reasoning, discounts and fractional provider rates in your own price model.

## Resolve one viewer before and after the read

Choose **one** identity adapter per route. Require your own permission to view provider costs and invoices at both checks. Remove those fields if your product should only show usage. Use a single canonical workspace key across the ledger and provider bindings.

- **Clerk** — Pass server-side `auth` and `await clerkClient()` to `clerkIdentity(auth, client)`. It checks an active session, matching user and last active organization, and a [current membership](https://clerk.com/docs/reference/backend/organization/get-organization-membership-list). It denies sessions without a recorded active organization. A stale tab must refresh its organization context.
- **Supabase** — Pass a request-scoped client using the viewer’s bearer token and a publishable key to `supabaseIdentity(client, token, tenant)`. The adapter [verifies the user](https://supabase.com/docs/reference/javascript/auth-getuser), then filters `memberships` on both `user_id` and `tenant`. Give authenticated viewers read access only to their own membership rows with RLS. See the [Supabase example](../supabase/) for a complete login.

For example, in a Clerk route, use a server-owned directory and the logged-in user's current organization.

```js
import {
  clerkIdentity,
  langfuseDay,
  liteLLMDay,
  report,
  stripePaidCents,
} from "./adapters.mjs";

const authorize = async () => {
  const identity = await clerkIdentity(auth, client);
  if (!(await canReadCosts(identity))) throw Error("Access denied");
  return identity;
};

const bindings = new Map(
  directory.map((account) => [
    account.tenant,
    {
      project: (day) => langfuseDay(account.project, day),
      gateway: (day) => liteLLMDay(readOnlyPool, account.teamId, day),
      invoice: () => stripePaidCents(stripe, account.invoice),
    },
  ]),
);
const result = await report(authorize, store, bindings, "2026-06-11");
```

Your app supplies the directory, clients and permission check. Validate a one-to-one mapping between each tenant and its provider accounts before deploying. Resolve project keys, team and invoice exclusively from this directory. Return only the authorized result with `Cache-Control: private, no-store`. Fail closed on authorization or source errors, and redact upstream errors. Clear old data on logout or tenant change and ignore late responses. The [React view](view.jsx) remounts on identity change.

## Read the four figures

| Source                                                                        | Required server binding                                                     | Interpretation                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AI SDK                                                                        | Ledger workspace and UTC day                                                | The recorded estimate sums accepted steps. No steps gives `null`.                                                                                                                                                                                                                    |
| [Langfuse Metrics v2](https://langfuse.com/docs/metrics/features/metrics-api) | `{ origin, publicKey, secret }` for a **dedicated project per tenant**      | Use an HTTPS origin without a trailing slash. The observation sum excludes the following UTC midnight. A project shared by multiple customers would disclose their combined spend.                                                                                                   |
| [LiteLLM](https://docs.litellm.ai/docs/proxy/cost_tracking)                   | A read-only PostgreSQL pool and a dedicated `team_id`                       | The query uses the [Prisma spend-log schema](https://github.com/BerriAI/litellm/blob/main/litellm/proxy/schema.prisma), UTC timestamps and double precision spend. Missing or invalid spend makes the total unknown. A reported zero can still signal unconfigured provider pricing. |
| [Stripe](https://docs.stripe.com/api/invoices/retrieve)                       | Stripe server client and `{ customer, invoice, live: false }` for test mode | Read `amount_paid` on one matching paid USD invoice in cents. The invoice has its own period. It may contain fees, taxes and other products.                                                                                                                                         |

Use the differences to guide investigation. A daily aggregate cannot identify a duplicated attempt or establish that a customer was overcharged. Inspect individual attempts, timestamps and pricing history before drawing conclusions.

## Check the SDK contracts

From the same checkout run

```sh
npm ci --prefix examples/customer-usage/verify --ignore-scripts
npm test --prefix examples/customer-usage/verify
```

These tests run the official AI SDK with a mock model, Supabase JS, Clerk Backend and Stripe Node with local response fixtures. They verify request and response handling without cloud credentials. The main tests exercise the Langfuse HTTP envelope and LiteLLM query. To run the PostgreSQL case, set `CUSTOMER_USAGE_TEST_PG` to a disposable database named `customer_usage_test` on `127.0.0.1` with permission to create a temporary table. Without that setting the PostgreSQL case is skipped.
