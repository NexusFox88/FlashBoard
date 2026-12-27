# Embed one dashboard under your own login

These are small host adapters, not separate SDKs. Start with a saved dashboard whose datasets all have a text `tenant` column. The [Next.js sample](../next-postgres) includes the login, database and a working issuer. For an end-to-end server check run `node run.mjs --http` there.

## Mount a server handler

Use a same-origin POST route at `/reports/session`. Keep your normal login and CSRF protection. On every call look up current membership for the signed-in account. Attach the authorized tenant to the **server request object** as shown below. Never copy it from a header, query parameter, client cookie value or form. Leave it absent when access is denied.

| Host    | Install in your project                                                                                                         | Trusted membership value                                                     |
| ------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| FastAPI | Copy both `frames.py` and `fastapi_route.py`, then call `app.include_router(router)`                                            | `request.state.report_tenant`                                                |
| Django  | Copy `frames.py` and `django_view.py`, add `path("reports/session", report_session)`                                            | `request.user` and `request.report_tenant`                                   |
| Nuxt    | Copy `session.post.mjs` to `server/routes/reports/`                                                                             | `event.context.reportTenant`                                                 |
| Rails   | Add `reports_controller.rb` and route `post "/reports/session", to: "reports#session_url"`                                      | `request.env["app.report_tenant"]`                                           |
| Laravel | Add a controller namespace to `ReportSession.php` and register the invokable class with `Route::post` under your web middleware | `$request->user()` and `$request->attributes->set('report_tenant', $tenant)` |

Set `APP_ORIGIN` to the exact application origin, `BI_URL` to the renderer and API origin without a trailing slash, `DASHBOARD` to a server-selected dashboard ID and `ISSUER` to a server-only credential with embeds:write. Laravel reads those four values from services.reports.origin, url, dashboard and issuer, respectively. Allow the application origin in the service's EMBED_PARENT_ORIGINS. Exclude grants, renderer URLs and cookies from logs.

Run the [PostgreSQL example](../next-postgres/README.md) first if you need a working service and two known totals. These routes use that example’s tenant field. Change the field and membership lookup together for your own database. The adapters demonstrate the request boundary only. Authentication middleware, the session store and CSRF integration come from your project.

## Mount the iframe

Use [plain HTML](report.html), [Vue](Report.vue) or [SvelteKit](Report.svelte) alongside [viewer.js](viewer.js). Set data-renderer or the renderer prop to the trusted BI origin. Add your application's CSRF headers to the POST where required. Mount the component only for the active account and key it by the login. A missing membership should produce 401, an unexpected origin 403, and an authorized request only a short-lived frame URL. Verify two distinct tenants against source totals.

These fixed-summary examples issue grants for 120 seconds. Unmounting removes the display but does not invalidate a copied URL. For immediate revocation retain the returned sessionId server-side or use an opaque accessKey per login and [revoke on logout and membership changes](https://flashboard.mintlify.app/revoke-embed-session). Check access again before renewal.
