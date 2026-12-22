# Run Flashboard from a published image

This directory contains only deployment configuration. Docker Engine with Compose is required; no source checkout or build toolchain is needed. Keep .env private: it contains independent admin/signing/encryption keys. Generation never overwrites an existing directory or starts a container.

```sh
docker compose pull
docker compose up -d
docker compose ps
```

The pinned image tag is recorded in compose.yaml. Open http://localhost:4170. The default port binds only to loopback; use an HTTPS reverse proxy for remote access and set PUBLIC_APP_URL and EMBED_PARENT_ORIGINS to your actual renderer and application origins. The service runs as a non-root user with a read-only root filesystem and a persistent metadata volume.

The default image includes the independent connector runtime with PostgreSQL, SQLite and DuckDB drivers. The service, not your browser or agent, must reach the data source. Container localhost is not your laptop. Use a network-reachable database host or host.docker.internal where supported. Mount SQLite/DuckDB files explicitly. Other profiles and native compatibility adapters are documented in the repository connector guide; an installed connector name is not a guarantee of tested engine support.

Provide FLASHBOARD_URL and FLASHBOARD_ADMIN_TOKEN to your coding agent through its execution environment. Obtain the admin value privately from .env; do not paste it into prompts or commit it. Also supply FLASHBOARD_CONNECTION_STRING with a dedicated read-only database identity. Run flashboard doctor, inspect connectors/catalog, author a dashboard, then use flashboard init in your application project. The generated iframe host is a local preview: adapt its authenticated-session backend to your login and trusted tenant policy before multi-user use.

## Preserve and upgrade the instance

Keep this directory and .env. Use the same Compose project directory on later runs so the named metadata volume is retained. docker compose down stops/removes containers but retains the volume; never add -v unless you intend to erase the instance. Back up metadata together with CONNECTION_KEY using the matching deployment guide before changing image versions. Update the pinned image and installed CLI/client packages together. Do not generate new keys for an existing data volume.

The image tag is versioned, but a digest is the stronger pin. After pulling, record the repository digest from docker image inspect and use it in compose.yaml for immutable deployments. Do not infer stable-production readiness from registry availability: the service currently has a shared administration token and single-writer metadata.

## Private Git previews

Use the [test-tenant setup](https://flashboard.mintlify.site/releases#preview-and-promote-a-git-change). With a restricted developer credential and test connection, put `FLASHBOARD_PROJECT_PREVIEW` in the private `.env` as a single-quoted, one-line JSON array. Run `docker compose up -d --no-build` to reload it. Leave it unset to disable project previews. Keep publisher credentials outside this file.
