# Flashboard iframe starter

Requires Node 22+. No npm dependencies. Copy `.env.example` to `.env` and fill in your own Flashboard URL, admin token, dashboard ID, iframe origin, and row policy. Run `npm start`, then visit HOST_ORIGIN. No fixture files or project-relative secret paths are used.

The backend signs a short-lived dashboard session. Only its scoped URL reaches the browser. Every refresh replaces the iframe element: changing just the URL fragment would keep the old token in memory. The iframe origin must match the Flashboard server's PUBLIC_APP_URL.

This starter listens on loopback and uses a fixed policy for local integration. To embed in an existing application, move the `/api/session` handler into its authenticated backend, derive rowFilters from trusted user permissions, and mount the returned URL in your frontend. Never accept user-supplied row restrictions as authorization. Never bundle the admin credential into frontend code. Preserve credential rotation and TLS policies of your application.

The server must reach the database. Origin validation covers the iframe's request origin; it does not restrict which parent site can frame the renderer. Tokens default to 15 minutes (SESSION_TTL_SECONDS accepts 10–3600). The host renews before expiry, deduplicates overlapping requests, retries transient errors at 1/2/4 seconds, and offers manual retry after repeated failure. Returning to a backgrounded tab checks expiry. Renewal replaces the iframe and resets its transient filters/expanded panels; seamless state preservation is not implemented. Click refresh to renew manually; reloading the host also creates a new session.
