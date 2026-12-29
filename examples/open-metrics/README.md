# Open Metrics collector

Run `node collect.mjs` with Node 22 or later. Each invocation prints one JSON snapshot using the public [GitHub repository](https://api.github.com/repos/NexusFox88/FlashBoard), separate [Relay counters](https://api.github.com/repos/NexusFox88/relay-ai-usage-dashboard) under `relay`, release assets and [npm daily download series](https://api.npmjs.org/downloads/range/last-month/@flash_board/cli). No token required. Send stdout to a private store outside the checkout. Run once a day to build history.

Stars, forks and release asset downloads are point-in-time counters. GitHub source archives are excluded. For npm keep the latest observation for each package and UTC date. Adjacent snapshots overlap. Downloads include automation, repeated installs and CI. Missing package series stay null. Network errors and incomplete series fail the collection.
