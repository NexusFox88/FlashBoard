# Security scope

FlashBoard uses a single metadata writer. Keep the administrator credential private and issue scoped service credentials for routine work. Your application authenticates users, verifies tenant membership and supplies the access policy for each embedded session.

Use a narrowly granted read-only identity on every reporting data source. Database grants remain required even when an executor requests read-only transactions. Keep administrator and encryption keys on trusted backends. Derive embed row filters from authenticated application identity. The generated loopback host is an integration example, not a substitute for application login. Origin checks constrain the API-calling document, not which parent website frames it.

Report vulnerabilities through the repository's private reporting facility if enabled, or ask the maintainers for a private channel. Do not place credentials, exploit data from real users or sensitive database records in public issues. Ordinary bugs and non-sensitive reproductions can be reported in repository issues.

Dependency audit results are time-specific, not proof that a release has no vulnerabilities. Review docs/DEPLOYMENT.md and docs/PRODUCT_READINESS.md before deployment. Only the current release is maintained. no long-term support policy has been established.
