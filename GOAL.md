# Product direction

Flashboard is an independent open-source embedded BI service for user-owned coding agents. Its core workflow is database discovery → explicit dataset → structured query → saved interactive dashboard → scoped embedding in an application.

Keep agent authoring, database execution and rendering loosely coupled. The service does not host a model or autonomous agent runtime. Maintain original implementations and preserve third-party notices. Prefer small documented interfaces, machine-readable errors, portable deployment and tests using isolated synthetic data.

A verified first workflow is a milestone, not completion of the product. Remaining work includes the basic-BI gaps in docs/ARCHITECTURE.md and operational requirements in docs/PRODUCT_READINESS.md. Require evidence for each claimed capability. Do not substitute a happy-path test for a product-wide completion audit.

Stay focused on embedded analytics: no enterprise billing platform, internal agent orchestration, generic generated-app hosting or unrelated collaboration suite. Never send emails on the user's behalf.

Database scope: support the broad range of systems capable of OLAP workloads, not PostgreSQL alone. Reuse mature open-source connectors/drivers with their licenses and notices preserved. Keep backend selection, catalog discovery, dialect compilation, parameter binding and result normalization behind registered adapters. Publish per-backend evidence; do not equate protocol compatibility or a mock test with real integration support.

Connector coverage is open-ended, not capped at the currently verified engines. Prefer reusing maintained open-source drivers or query gateways over rebuilding database protocols. Keep engine-specific behavior behind adapters and publish machine-readable capabilities so coding agents can select supported operations. New shared BI features must preserve existing multi-engine behavior; never implement them solely around PostgreSQL assumptions. A listed roadmap engine or working wire connection is not a claim of tested support.

User correction: do not expand database coverage by writing one Flashboard-native connector per engine. Reuse mature open-source BI connector implementations in bulk, preserving upstream source, licenses and update provenance. Flashboard should own the common integration boundary, not a second independently maintained collection of database-specific behavior. Prefer an isolated upstream connector runtime when its framework dependencies cannot be cleanly separated. Keep existing verified adapters working during migration; their retention is compatibility, not the roadmap template. Publish which upstream connectors are available separately from those actually integration-tested. No new engine-specific adapter work until the reusable upstream bridge has been implemented and assessed.
