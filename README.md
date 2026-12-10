# FlashBoard

<p align="left"><img src="apps/playground/public/logo.svg" alt="FlashBoard" width="520" /></p>

**Open-source embedded BI for your own coding agent.** Connect a read-only data source, let Claude/Codex author a saved interactive dashboard, and embed it in your application through an iframe or React component.

Flashboard provides the service, declarative query/dashboard interfaces and renderer. Your agent runs in your environment; your application owns user authentication. Database execution, agent authoring and rendering have separate interfaces. No hosted model subscription or internal agent runtime is required by Flashboard.

**Developer preview · 0.1.1.** [Download the public preview](https://github.com/NexusFox88/FlashBoard/releases/tag/v0.1.1). Public AMD64/ARM64 containers and matching package archives let you [install without building source](docs/REGISTRY_INSTALL.md). npm registry publication is still pending. Administration uses a shared token and metadata uses a single writer; see [readiness and limitations](docs/PRODUCT_READINESS.md).

## Start here

| You want to…                                               | Guide                                                             |
| ---------------------------------------------------------- | ----------------------------------------------------------------- |
| Deploy and connect your own Claude/Codex                   | [Getting started](docs/GETTING_STARTED.md)                        |
| Create, edit, filter, export and embed dashboards          | [User guide](docs/USER_GUIDE.md)                                  |
| Configure HTTPS/origins, persistence, backups and upgrades | [Deployment and operations](docs/DEPLOYMENT.md)                   |
| Resolve connection, validation or iframe problems          | [Troubleshooting](docs/TROUBLESHOOTING.md)                        |
| Inspect exact JSON/CLI behavior                            | [Agent guide](docs/AGENT.md) · [API contract](docs/CONTRACT.md)   |
| Build/install distributable archives                       | [Release workflow](docs/RELEASING.md)                             |
| Contribute or assess verification                          | [Architecture](docs/ARCHITECTURE.md) · [Testing](docs/TESTING.md) |

## Run the service

For the recommended prebuilt installation, follow [install without building source](docs/REGISTRY_INSTALL.md): install the verified CLI archive in your app, run `npx --no-install flashboard deploy analytics-service`, then use Docker Compose in that generated directory. The following commands are the optional source-build path.

For the published preview, first follow [the version-matched download steps](docs/RELEASING.md#download-the-public-preview). For development, clone this repository and enter its directory. For the independent connector deployment, Docker Compose builds the API, studio, iframe renderer and isolated connector runtime together:

```sh
node scripts/setup.mjs
docker compose -f compose.yaml -f compose.connectors.yaml up --build -d
```

Setup needs Node 22+ and creates private `.env` secrets once; it refuses to overwrite an existing configuration. Open **http://localhost:4170**. Keep `.env` private and preserve CONNECTION_KEY with your metadata backups.

The base connector profile includes PostgreSQL, SQLite and DuckDB drivers. To include Trino as well:

```sh
FLASHBOARD_CONNECTOR_PROFILE=trino UPSTREAM_SCHEMAS='["default"]' \
  docker compose -f compose.yaml -f compose.connectors.yaml up --build -d
```

Choose schemas for your actual data source. Database addresses and file paths refer to the service's environment, not the browser. File-based sources need appropriate mounts. Use the same Compose file pair and profile for later operations. See [deployment details](docs/DEPLOYMENT.md#independent-connector-compose).

For Node development or compatibility with existing native adapters:

```sh
npm ci
npm run build
npm run setup
npm start
```

This path needs Node 22+, Python 3 and a C++ build toolchain for the native SQLite dependency. On macOS use Xcode Command Line Tools; Debian/Ubuntu needs python3, make and g++. Plain `docker compose up --build -d` retains the native runtime. The service serves the built frontend directly; a separate Vite process is only needed for frontend development.

## Connect your agent

Use [the public preview bundle](docs/RELEASING.md#download-the-public-preview) without a GitHub login. For newer development commits, obtain a matching bundle from a successful CI run following [the artifact download guide](docs/RELEASING.md#download-a-ci-preview-bundle), or build and verify local package archives from your service source checkout:

```sh
npm ci
npm run pack:release
npm run verify:release
```

For CI downloads, `node scripts/fetch-preview.mjs RUN_ID NEW_DIRECTORY` checks both verification workflows for the same source commit and saves a verified bundle with a source receipt; it requires an authenticated GitHub CLI.

Install the matching schema/client/CLI archives into your application's Node project, using the filenames in `release/manifest.json`. Follow [the exact installation steps](docs/GETTING_STARTED.md#2-install-cli-in-the-users-project). Do not assume an npm registry package has been published.

Supply FLASHBOARD_URL, FLASHBOARD_ADMIN_TOKEN and a read-only FLASHBOARD_CONNECTION_STRING through the agent's execution environment. Do not paste secrets into a prompt. Then:

```sh
npx --no-install flashboard health
npx --no-install flashboard connectors
npx --no-install flashboard init analytics-host
```

Give Claude/Codex this task:

> Read analytics-host/AGENTS.md. Inspect the configured data source's actual catalog. Register the required reporting and authorization fields, verify a bounded query, then create an interactive dashboard for my analysis requirement. Integrate it into my application using my backend's authenticated user/tenant policy. Verify filtering, scoped access and session renewal. Keep credentials and bearer URLs out of output and committed files.

The [user guide](docs/USER_GUIDE.md) walks through every step, with [credential-free example definitions](examples/workflow/). CLI commands accept JSON files or stdin, return JSON stdout, and report structured errors on stderr. Save IDs from responses; names are not unique. On partial connection setup, resume the saved connection instead of repeating creation.

## Embed and maintain

`flashboard init` creates a dependency-free local host with environment configuration, backend session signing, an iframe frontend, automatic session renewal and Agent instructions. Adapt its session handler to your existing authenticated backend; derive row filters from trusted user permissions. The browser receives a short-lived scoped URL, never the database or admin credentials.

For an existing authenticated app, init also supplies a backend-only Request/Response adapter with separate identity, permission and signing callbacks. Follow [authenticated backend integration](packages/cli/templates/README.md#integrate-an-existing-authenticated-backend); your application retains ownership of login and tenant policy.

Keep the iframe mounted during renewal to preserve interaction state. Configure the renderer's PUBLIC_APP_URL separately from the parent application's framing policy. See [embedding and origin configuration](docs/USER_GUIDE.md#embed-in-your-project). Dashboard edits invalidate old sessions; conditional updates protect against concurrent edits.

Current BI features include aggregations, date grouping, bounded registered joins, structured filters, conditional metrics and ratios, table paging, metric/table/bar/line charts, multiple series, responsive layouts, legend interactions and scoped CSV export. Capability support varies by runtime/backend: inspect the running inventory and verify the actual query. There is no arbitrary public SQL endpoint, internal LLM, enterprise billing platform or drag-and-drop layout editor.

A running renderer with synthetic PostgreSQL data, scoped to one tenant. The preview shows grouped series, a monthly line chart, filtering, CSV export and paged records; it is an actual browser capture, not a design mockup.

![Flashboard renderer with grouped revenue bars, monthly trends and a paged records table](docs/dashboard-preview.png)

## Project structure and verification

| Component       | Responsibility                                                    |
| --------------- | ----------------------------------------------------------------- |
| packages/schema | Validated public data/query/dashboard contracts                   |
| packages/client | Typed API operations, errors and export helpers                   |
| packages/cli    | JSON commands and generated host starter                          |
| packages/react  | Interactive dashboard rendering                                   |
| apps/server     | Persistence, authorization, embed sessions and execution boundary |
| apps/connectors | Independent local connector source and driver runtime             |
| apps/playground | Studio, preview and iframe entry point                            |

The Flashboard implementation is independently authored; the connector package includes locally extracted Apache-2.0 engine code with its notices preserved. It does not install or start the originating BI application. [Connector coverage](docs/CONNECTORS.md) and [source reuse boundaries](docs/CONNECTOR_REUSE.md) distinguish installed code from tested support.

Run `npm run build`, `npm run docs:check` and `npm test` for local development. Database, installed-package, container and browser checks use isolated synthetic fixtures; see [testing](docs/TESTING.md). A green unit suite alone is not evidence of a complete deployment. For release artifacts, use the [release checklist](docs/RELEASING.md), preserve licenses/notices, and record unverified workflows honestly.

For contributions, follow [the contributor guide](CONTRIBUTING.md). Use the repository issue templates for reproducible workflow failures and feature requests, and [the security policy](SECURITY.md) for suspected vulnerabilities.
