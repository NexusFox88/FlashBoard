# Credential-free authoring examples

These files illustrate the [user guide](../../docs/USER_GUIDE.md). They are valid input shapes, not a preconfigured deployment. No file creates source tables or contains credentials.

1. Discover your source with `connect`/`catalog`.
2. Copy the files into your project. Replace every REPLACE\_\* identifier and adapt dataset schema/table/columns to the catalog. `public.sales` and tenant_id/country/revenue are illustrative.
3. Create the dataset; put its returned ID into query.json and dashboard.json.
4. Preflight and run query.json. Validate/check/create dashboard.json.
5. Adapt policy.json to the browser-visible renderer origin and the authenticated user's permitted tenant. Mint sessions only in the backend; do not commit or log the response.

The policy example deliberately does not grant all rows. Never guess a tenant identifier or silently replace it with an empty policy to make a query succeed. For multiple chart datasets, each must expose the policy fields.
