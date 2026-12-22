# Embed analytics behind your existing login

This runnable Node host uses OpenID Connect authorization code + PKCE. Your identity provider authenticates the user; this application's private permissions file maps the verified issuer and subject to a tenant. FlashBoard signs a short-lived dashboard session with that row restriction.

## Start with a working dashboard

Run `flashboard demo analytics-demo`, then `flashboard init-oidc analytics-app`.
Copy `analytics-demo/host/.env` to `analytics-app/.env`. This private file already contains the correct service URL, dashboard ID and credentials. Stop the preview host before starting the authenticated host on the same port. Never commit or share `.env`.

Install the example's dependency:

```sh
cd analytics-app
npm install
```

## Connect your identity provider

Register a **confidential web application** with your existing OIDC provider (for example Keycloak, Auth0, Okta or an OIDC-capable company login). Enable authorization code flow with PKCE S256, the `openid` scope and client-secret-post token authentication. Set the exact callback to your `HOST_ORIGIN` followed by `/callback`, for example `http://127.0.0.1:4175/callback`. Use the actual port in your generated `.env`.

Add these private values to `.env`:

```dotenv
OIDC_ISSUER=https://your-provider.example/your-issuer
OIDC_CLIENT_ID=your-client-id
OIDC_CLIENT_SECRET=your-private-client-secret
```

Use the issuer identifier, not its discovery-document URL. The issuer must use HTTPS. The example verifies provider metadata and ID tokens through openid-client; it does not accept browser-supplied identity headers or unsigned JWTs.

## Grant access to a workspace

Find the user's stable OIDC subject (`sub`) in your provider's administration interface. Write `permissions.json` on the application server:

```json
[
  {
    "issuer": "https://your-provider.example/your-issuer",
    "subject": "user-subject-from-provider",
    "tenantId": "acme",
    "permissions": {
      "filters": true,
      "stateControls": ["country"],
      "details": true,
      "exportCsv": true
    }
  },
  {
    "issuer": "https://your-provider.example/your-issuer",
    "subject": "another-user-subject",
    "tenantId": "beta",
    "permissions": {}
  }
]
```

Issuer and subject must exactly match verified claims. Email addresses are not permission keys. The example dashboard must expose `tenant_id` in every chart dataset. The file is private application configuration and is ignored by Git. An empty file grants nobody access. Replace the file lookup with your own database authorization lookup when integrating into your application; preserve the deny-by-default behavior.

```sh
npm start
```

Open `HOST_ORIGIN`, select **Sign in**, complete your provider's normal login and return to your embedded dashboard. Acme sees **4,000**, Beta sees **9,000**. Filtering Acme to `US` shows **2,600**. A signed-in user missing from the permissions file cannot obtain an embed session.

## Verify two logins in one browser

1. Sign in with the Acme account. In **Application filters** enter `US` for **Country** and apply. Confirm revenue changes from 4,000 to 2,600. Refresh the session and check the same selection is still visible.
2. In the server file change the first account's `permissions` to `{}`. Select **Refresh session**. The filter, order table and download buttons should disappear. Revenue returns to 4,000. Deleting the permissions key would restore the dashboard defaults.
3. Sign out and sign in as the Beta user in the same browser. Check 9,000, no order table and no previous tenant label. Your identity provider may need its own switch-account action.

Shared dashboard titles, descriptions and chart labels are visible across logins. Put workspace names in your authenticated application and keep shared metadata tenant-neutral.

## What happens after login

### SQL datasets

```json
{
  "issuer": "https://your-provider.example/your-issuer",
  "subject": "user-subject-from-provider",
  "tenantId": "acme",
  "rowFilters": [],
  "identity": { "your-sql-dataset-id": { "tenant": "acme" } }
}
```

This assumes the dataset declares `tenant` as an identity parameter and its reviewed SQL applies isolation before JOINs, windows and aggregation. `rowFilters: []` adds no outer policy. If omitted, the host retains its `tenant_id` row restriction. Keep `tenantId` as the grant's required membership marker, and keep all tenant values consistent with that membership. The file is reloaded on each issuance; neither policy nor identity comes from browser input. A signed session's contents are readable, so identity must not contain secrets. The local starter's `FLASHBOARD_IDENTITY` is not used to select OIDC user permissions.

### Session lifecycle

- The browser holds only a random HttpOnly, SameSite cookie. HTTPS adds Secure and the `__Host-` cookie prefix.
- Authorization state, nonce and PKCE verifier expire after five minutes and are consumed once. Validated identity gets a new session ID; provider tokens never reach browser storage.
- Application sessions expire after one hour. Permissions are reloaded on **every** embed issuance and renewal.
- The embedded view uses the standard session scheduler and cross-window chart notifications. Filters survive successful renewal.
- Sign out blocks further issuance for this login and revokes its issued iframe sessions, including renewals, before navigating away. Other logins remain active. A failed revocation returns 503 and allows retry; it does not report successful sign-out. It does not sign the user out of their identity provider. Concurrent issuance rechecks login state before delivery; embed expiry never exceeds login expiry.
- Removing a permissions grant revokes this login on its next renewal/issuance, not through background polling. Use your backend revocation endpoint for an immediate administrative removal. Restarting this example loses its in-memory login mapping; previously issued capabilities then retain their bounded TTL unless separately revoked.

## Deploy this example

Run behind an HTTPS reverse proxy that preserves the configured Host header. Keep the Node listener on loopback, set `HOST_ORIGIN` to the public application origin, and update the provider callback. Configure the FlashBoard service's `EMBED_PARENT_ORIGINS` to that application origin and `PUBLIC_APP_URL` / `FLASHBOARD_IFRAME_ORIGIN` to the HTTPS renderer origin.

This example intentionally uses bounded in-memory sessions (1,000 active logins and 1,000 pending login transactions). Restarting logs users out. For multiple replicas or durable sessions, use a shared session store with expiry and atomic transaction consumption, and apply login rate limits at the proxy. Do not put provider tokens, admin credentials or row-policy choices in frontend code.

See https://flashboard.mintlify.site/embedding for the integration contract and https://flashboard.mintlify.site/react-embedding for direct React embedding.

With matching 0.4.0 builds, the generated host signs a stable opaque tenant quota key derived from host origin, verified issuer and trusted tenant membership. Session renewal retains that tenant allowance. This is independent of row filters/SQL identity and does not replace authorization.

### Limit what a login can do

Add `"permissions": {"filters": true}` to an individual entry in the private permissions file to allow filtering summaries only. Use `{}` for fixed summaries. Omission preserves the dashboard defaults. The handler reads the grant on every renewal. More grants include `comparison`, `drill`, `details`, `explain` and `exportCsv`. Keep the tenant restriction in all cases.
