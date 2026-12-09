---
name: Bug report
about: Report a reproducible deployment, authoring or embedding failure
title: ""
labels: ""
assignees: ""
---

## What failed

Expected behavior and observed behavior. Identify the stage: installation, startup, connection, catalog discovery, dataset/query authoring, dashboard editing, session creation, iframe framing, interaction/renewal, export or maintenance.

## Environment

- Flashboard source commit / service image tag:
- Installed CLI/client/React versions (if used):
- Deployment: Node, native Compose, or independent connector Compose; driver profile:
- Operating system, Node version and browser (where relevant):
- Database type/version and selected connector implementation (no connection URI):

## Minimal reproduction

Numbered steps and the command name or API operation. Include minimal credential-free JSON and synthetic data when needed. For an agent-generated integration, show the failing operation rather than an entire agent transcript. State whether the same bounded query works outside the iframe.

## Evidence

Fixed error code, HTTP status and redacted validation paths; expected and actual synthetic results. For embeds, describe API/renderer/parent origin relationships using placeholder domains. Include whether health, connection test, preflight and real query succeeded. Describe what you have tried and whether any writes had an uncertain outcome.

Do not attach .env, database URIs, administrator/session tokens, bearer embed URLs, metadata backups, real customer records or unreviewed logs. For a suspected vulnerability, use SECURITY.md's private-reporting guidance instead of public reproduction details.
