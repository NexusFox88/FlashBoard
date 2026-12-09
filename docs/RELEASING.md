# Developer-preview package artifacts

From a clean checkout with Node 22+ and npm, run `npm ci`, then `npm run pack:release`. This builds the packages and UI before packing. The four public workspace packages (schema, client, React and CLI) must have the same version as the root package. Every internal @flashboard dependency must pin exactly that version. Update the lockfile along with version changes. External peer ranges such as React remain independent.

Packing creates these files in `release/`:

- Four `flashboard-NAME-VERSION.tgz` packages.
- `manifest.json`: format version 1, release version, ordered package names, filenames, byte sizes and SHA-256 digests.
- `SHA256SUMS`: the same hashes in standard checksum-file format.
- `verify-release.mjs` and `release-manifest.mjs`: zero-dependency Node verification tools.
- `README.md`: standalone recipient installation instructions, copied from PACKAGE_INSTALL.md.

The packer stages all packages and checks their identities before replacing output files, writes the manifest last, and removes its staging directory on success or failure. It suppresses npm lifecycle hooks during packing; the preceding build is mandatory. Existing unrelated or older-version files are not deleted. Consumers must use the manifest's exact four entries instead of installing every tarball matched by a wildcard. Do not run multiple packers against the same output directory. Replacement of the entire set is not atomic; interrupted replacement can leave a mismatched set that verification rejects. Run packing again before using it.

Run `npm run verify:release`, or `node scripts/verify-release.mjs PATH_TO_RELEASE`, before consuming or distributing the artifacts. The verifier requires all four canonical filenames, rejects symlinks and missing/modified files, checks byte sizes and SHA-256, and checks the checksum list against the manifest. Success is JSON on stdout; failures are a redacted RELEASE_INVALID JSON error on stderr with exit code 1. On a system with sha256sum, `(cd release && sha256sum --check SHA256SUMS)` additionally checks the listed bytes; it does not replace manifest validation.

`TEST_DATABASE_URL=... npm run test:distribution` verifies the manifest before installing the exact named artifacts in a fresh directory, then runs the real agent authoring and embed workflow. It uses an isolated database initialized from tests/fixture.sql, never a production source. Installed package filenames are derived from the verified release version rather than a hard-coded version. Existing CI runs this path for its main and StarRocks jobs.

Hashes detect corruption and mismatched artifacts, not publisher identity. Someone able to replace both the package and manifest can recompute the hashes. This is not signed provenance, a software bill of materials or proof of reproducible builds across machines. Keep the manifest and checksum file with the four archives and obtain them through a trusted distribution channel. The server/container remains a source-built deployment and is not one of these four npm packages.

No npm registry publication, public container publication or GitHub release is performed by these commands. Versioned public publishing, provenance and release automation remain pending; do not present locally generated archives as a published release. Preserve the MIT license and all third-party notices in shipped artifacts.

Distribute the complete directory so recipients can run `node verify-release.mjs .` from it without a source checkout or npm installation. The companion scripts and README are not covered by the package manifest checksums; obtain the entire bundle from a trusted source. Verification never executes package contents or installs dependencies. See [recipient instructions](PACKAGE_INSTALL.md).
