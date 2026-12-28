# Author a report with the Skill

Start with a connection ID, an approved source and one answer you can calculate independently. The [Next.js project](../AGENT_EMBEDDING.md) uses five orders split across two accounts. Replace the expected values below when working with another source.

## First ask for a read

> Inspect the registered orders table. Identify the tenant key, country, amount type and row grain. Check whether an existing revenue metric already sums whole-dollar amounts. Return only the IDs and proposed query. Do not create resources.

A missing tenant field is a reason to stop. If a join duplicates an order, [fix the grain](../SEMANTIC_VIEWS.md) before saving the metric.

## Then ask for a bounded change

> Reuse the approved metric. Validate a total and a country breakdown against the sample. Check the dashboard definition before saving. If the existing dashboard has changed, show me the diff. Return the saved ID and revision.

Read the proposed filter and aggregation. A working preview under author access does not prove the customer scope.

## Review the embedded result

Ask the application owner to connect the saved ID to [an authenticated endpoint](../AGENT_EMBEDDING.md). Give the agent browser checks with explicit expected outcomes.

1. Acme sees 4,000. The US filter leaves 2,600.
2. Switching to Beta removes Acme rows and resets the country. Beta sees 9,000.
3. Logging out blocks new grants and invalidates the old token. Check the two requests separately.

If a check fails, keep the failing request ID and [resume from the saved resource](recovery.md).
