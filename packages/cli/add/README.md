# Customer analytics

Run `node --test flashboard/access.test.mjs` from the app. After your normal build, Vite projects also run `node flashboard/build.mjs`. For an install with `--demo`, run `flashboard run-app`. Sign in as Ada for $4,000, filter US for $2,600, then switch to Ben for $9,000. Stop the process before `flashboard undo`. Review its digest and repeat with `--apply DIGEST`.

For deployments install the nested dependencies with `npm install --prefix flashboard --ignore-scripts --no-package-lock --workspaces=false`. Never deploy the sample login. Leave FLASHBOARD_SAMPLE unset. Mount POST /api/flashboard on your server (Next mounts it automatically). Implement identity.mjs with a verified host session and fresh membership. Return {tenantId, accessKey} with an opaque unique key per login. Revoke the key through revokeEmbedSessions on logout or access changes. Use server-only APP_ORIGIN, FLASHBOARD_URL, FLASHBOARD_DASHBOARD_ID and FLASHBOARD_ISSUER. Scope the issuer to the authorized dashboard. The orders example expects a tenant_id policy and a total chart returning revenue. Adapt the sample definition to your own registered dataset. Restart the host after changing configuration.

Keep your changes in version control. An edited file is retained by undo.
