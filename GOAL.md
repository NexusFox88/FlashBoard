# Product direction

Flashboard is an independent open-source embedded BI service for user-owned coding agents. Its core workflow is database discovery → explicit dataset → structured query → saved interactive dashboard → scoped embedding in an application.

Keep agent authoring, database execution and rendering loosely coupled. The service does not host a model or autonomous agent runtime. Maintain original implementations and preserve third-party notices. Prefer small documented interfaces, machine-readable errors, portable deployment and tests using isolated synthetic data.

A verified first workflow is a milestone, not completion of the product. Remaining work includes the basic-BI gaps in docs/ARCHITECTURE.md and operational requirements in docs/PRODUCT_READINESS.md. Require evidence for each claimed capability. Do not substitute a happy-path test for a product-wide completion audit.

Stay focused on embedded analytics: no enterprise billing platform, internal agent orchestration, generic generated-app hosting or unrelated collaboration suite. Never send emails on the user's behalf.

Database scope: support the broad range of systems capable of OLAP workloads, not PostgreSQL alone. Reuse mature open-source connectors/drivers with their licenses and notices preserved. Keep backend selection, catalog discovery, dialect compilation, parameter binding and result normalization behind registered adapters. Publish per-backend evidence; do not equate protocol compatibility or a mock test with real integration support.
