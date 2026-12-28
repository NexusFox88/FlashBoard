# Service and private configuration

## Check the configured project

Use the bundled runner inside the trusted application directory. It resolves the local CLI dependency. Run this first, even if the CLI is missing.

```sh
node /path/to/this/skill/scripts/flashboard.mjs config-status
```

- `serviceCredential` indicates that a credential is present. Only `doctor` can check the service. A credential does not imply permission for every operation.
- `connectionString` is needed to register a new source. If the project already has a connection, reuse its ID and leave the URI unset.
- `CONFIG_ERROR` indicates a configuration problem. Follow [recovery](recovery.md). Never open, print, copy or search a private file. Only the runner and preview helper load private settings.

## First installation

Installing a service is a separate operation from building a chart. Reuse the application’s existing deployment. If setup is explicitly requested, use the [operator installation guide](https://flashboard.mintlify.app/installation) for the approved project and the [database recipes](data-sources.md) for the selected profile. Preserve all existing resources. Resume authoring with `config-status`, `version`, `doctor` and `connectors` once the service is ready.

The operator supplies the intended origin and a scoped credential through the private project environment. Both helpers give FLASHBOARD_TOKEN priority and reject an empty scoped token. To switch services, select a matching project configuration. Overriding the configured project origin while reusing credentials or a connection string from that file returns CONFIG_ERROR. Use a service credential with embeds:write for preview and never substitute an administrator when authorization is denied. The default local origin is http://localhost:4170. Use credentials restricted to the requested authoring tasks. Keep database access read-only and use the [credential guide](https://flashboard.mintlify.app/service-credentials) to separate authoring and publication.

The database address is resolved from the service/container, not the agent's laptop or browser. A laptop database on Docker Desktop commonly uses host.docker.internal; Linux needs a reachable address or an explicit host-gateway mapping. File-backed databases require service-side mounts. The default image includes PostgreSQL, SQLite and DuckDB; other profiles/routes are described by the running connectors command and the repository connector guide. Do not assume source localhost reaches the host machine.

Run commands through the runner, e.g. node /installed/skill/scripts/flashboard.mjs doctor. Explicit process environment overrides .flashboard.env, which overrides the service file. FLASHBOARD_CONFIG and FLASHBOARD_SERVICE_ENV may select other files. An explicit missing file is an error; absent default files are allowed for environment-only usage. Files are parsed as dotenv, never executed as shell code.
