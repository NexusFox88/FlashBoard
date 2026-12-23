# One embedded chart, two Codex implementations

[Read the engineering comparison](https://nexusfox88.github.io/FlashBoard/build-vs-embed/) · [Watch the run](https://nexusfox88.github.io/FlashBoard/build-vs-embed/#watch)

We maintain FlashBoard. For this fixed bar chart the direct SQL implementation was shorter and faster to generate. You can audit both implementations and change the workload.

## Replay the measured code

Use an isolated directory with Git, Node 22.20+, npm and Docker Compose. Start Docker and allow downloads from npm, Playwright and GHCR.

```sh
npm ci
npx playwright install chromium
npm test
```

For a visible desktop run use `node replay.mjs --watch`. Add `--capture` to save synthetic page screenshots locally. The default replay needs no model or access to a production database. On Linux you may need `npx playwright install --with-deps chromium`.

The runner starts two local test logins and a fresh SQLite file for every trial. Direct SQL uses Node's read-only SQLite API. FlashBoard registers the same data through a read-only mount on the public 0.4.0 native image pinned in `replay.mjs`. Docker setup uses the published CLI's demo bootstrap, including its unused default sample. The FlashBoard test registers its own connection, dataset and saved chart. Both render the same custom iframe and download a CSV. Neither needs an existing deployment.

Expect six records with eleven passing groups each. Check Acme gross $4,000, US $2,600, net $3,700, US net $2,300 and restored $4,000. Beta’s separate US order goes from $9,000 to $8,500 and back. Its GB download has a header and no data. After logout, both tickets must fail on both routes while Beta keeps working. Each record lists the passed groups. A failure exits nonzero and identifies the first failing group. The repeated gross run uses fresh state. It cannot demonstrate persistence, rotation, high availability or an in-place rollback.

The buttons select synthetic identities. The in-memory host is only for this experiment. Do not deploy it or put real credentials into it. Browser captures must stay local when adapting this to private data. On normal exit the runner removes each temporary service and volume.

## Repeat the authoring experiment

Review [the protocol](protocol.md), [shared brief](brief.txt), [direct notes](direct.txt), [service notes](flashboard.txt), [data](orders.sql) and [timings](results.json). This is a single paired observation. A new model call will vary and can incur charges. Codex CLI 0.162.1 used gpt-6.1-terra with medium effort, fresh sessions and no tool calls requested. Reproduction requires access to that model. If unavailable, record a separate run with the same replacement model for both arms.

In a **fresh copy**, run the following in a POSIX shell. Keep the originals and never run unreviewed generated code. Use only public synthetic files as model inputs.

```sh
mkdir original
mv direct-gross.mjs direct-net.mjs flashboard-gross.mjs flashboard-net.mjs original/
node author.mjs direct gross
node author.mjs flashboard gross
# Inspect both modules before execution
node replay.mjs --gross-only
node author.mjs flashboard net flashboard-gross.mjs
node author.mjs direct net direct-gross.mjs
# Review both maintenance diffs before execution
npx --yes prettier@3.6.2 --write direct-*.mjs flashboard-*.mjs
node measure.mjs
node replay.mjs
```

The author refuses to overwrite an output file. If a check fails, supply the existing candidate and the public failure code once, e.g. `node author.mjs direct gross direct-gross.mjs CSV`. Keep the failed file before replacing it with the reviewed retry. Do not supply logs, credentials or private code. The normal `npm test` checks the original published line counts before running. Use the last two commands above to evaluate new outputs.

Generation time covers the Codex CLI invocation. It excludes brief preparation, reusable host and test authoring, manual inspection, downloads, environment setup and browser checks. Setup measures the temporary environment through host startup. Registration measures adapter initialization. Checks cover browser and HTTP assertions. Browser launch, teardown and owner labor are excluded. Clock precision is milliseconds, so a zero means less than half a millisecond. No figure is a production benchmark.
