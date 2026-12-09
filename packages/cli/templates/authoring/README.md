# Authoring files for your agent

These four files are credential-free examples, not configured resources. Read [the agent instructions](../AGENTS.md) and run the installed Flashboard CLI from the project where it is installed, passing paths to these files.

1. Run health/connectors, then connect and inspect the actual catalog. Save the returned connection ID. If setup partially fails, resume that ID rather than registering again.
2. Adapt dataset.json to your actual schema/table/fields and replace REPLACE_CONNECTION_ID. The example public.sales and tenant_id/country/revenue fields are illustrative. Include required permission fields.
3. Create the dataset. Replace REPLACE_DATASET_ID in query.json and dashboard.json with the saved ID, and adapt every field reference.
4. Preflight and run the query. Compare expected results, validate/check the dashboard, then create it and save the returned ID/revision.
5. Adapt policy.json to the renderer origin and a tenant allowed by your application's authenticated backend. It is an example policy input, not a session credential. Never use a guessed tenant or remove restrictions to make a test pass.
6. Configure the host's .env and run it as described in [the host guide](../README.md). Verify the real iframe, scoped results, filters, export and session renewal.

Do not commit .env, database credentials, session tokens or returned embed URLs. Authored JSON can be version-controlled after removing private business details. Keep server response fields id/createdAt/updatedAt out of dashboard update inputs; pass the observed updatedAt separately as --if-revision.
