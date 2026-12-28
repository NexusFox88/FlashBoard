# Resume an interrupted task

Before asking the agent to retry, identify the last confirmed resource. Keep the service URL, resource ID, revision and sanitized error code. Leave secrets and customer rows out of the conversation.

## Did a write finish?

| Last action        | Read first                                             | Safe next step                                                                     |
| ------------------ | ------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Register a source  | Look for the saved ID in `CONNECTION_SETUP_INCOMPLETE` | Use its resume instruction with the same ID                                        |
| Create a dataset   | Look up the saved dataset and inspect its connection   | Run `datasets check DATASET_ID`                                                    |
| Update a dashboard | Run `dashboard get DASHBOARD_ID`                       | Compare with the reviewed definition and [reconcile revisions](../ASSET_AUDIT.md)  |
| Publish a draft    | Compare the published assets with the draft            | [Review dependencies and approval](../RELEASE_WORKFLOW.md) before publishing again |

## Did a read fail?

If `config-status` reports `CONFIG_ERROR`, have the project owner check the private environment and working directory. Once `doctor` succeeds, check catalog access. A query can still fail at validation, in the queue or in the source. Use [the request ID](../QUERY_RUNTIME.md) to find that stage.

## What should I ask the agent?

> Resume the existing report. Read its saved revision and compare it with the intended change. Identify the first missing operation and show its proposed input without secrets. Stop before any write.

For a change already visible to customers, choose [one definition restore](../ASSET_HISTORY.md) or [coordinated rollback](../RELEASE_WORKFLOW.md) according to which assets changed together.
