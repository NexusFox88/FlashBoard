# Prepare a project for the Skill

The Skill runs in your project. An operator can register the database once and give the agent an existing connection ID. This keeps the database password out of the authoring environment.

## Check the working directory

Open the package that owns the application route. Install the project-local CLI if it is missing.

```sh
npm install --save-dev @flash_board/cli@0.8.1
npx --no-install flashboard help
```

Ask the agent to use the installed Skill runner's `config-status` command from that directory. It reports presence flags. It cannot prove a service is reachable.

## Choose what to configure

| Result                         | What to do                                                                                     |
| ------------------------------ | ---------------------------------------------------------------------------------------------- |
| No service exists              | Have the operator [install the service](../REGISTRY_INSTALL.md) and select a connector profile |
| Service exists, no connection  | Have the operator [register the source](../DATA_SOURCES.md) with a read-only account           |
| Connection already saved       | Supply the ID and a [scoped author credential](../SERVICE_CREDENTIALS.md)                      |
| `serviceCredential` is present | Ask the runner for `doctor`, then `catalog CONNECTION_ID`                                      |
| `connectionString` is absent   | Leave it absent when reusing a saved connection                                                |

The runner can load private project settings. Direct CLI calls need environment variables supplied by your shell or secret manager. Do not assume a successful check in one process configured the other.

## Verify the boundary

The author should see approved columns and should lack permission to create viewer sessions. Put the issuer in your application backend. If you cannot list the catalog, [isolate the failure](recovery.md) before registering anything else.
