# Main-app Google identity candidate — pre-deployment review

## Decision and scope

**No-go for live deployment or activation.** This is a repository-level static review and deployment-readiness checklist, not an independent security audit. The review is limited to the identity-only candidate on branch `arena/896fdf8e-derivbot` at `a242bd7`. No live provider, secret, Render configuration, production service, or database was accessed or changed.

GitHub Actions run [50642586875](https://github.com/geekyacehub/Derivbot/actions/runs/50642586875) passed `test`, `browser-preview`, and `ledger-postgres`. Those results cover automated tests with a mocked Google provider and isolated PostgreSQL; they do **not** establish host, provider, ingress, key-management, or production readiness.

The checked-in Google panel remains disabled, `server/google-identity-api.cjs` remains an unmounted factory, and `server/migrations/001-google-identity-only.sql` remains unapplied. The live `derivbot-pro-x` service is static; `derivbot-staging-check` is a separate smoke service, not the main app's OAuth backend. Do not reuse the smoke callback or route the candidate there as a substitute for a designed main-app deployment. Google identity remains separate from Deriv authorization.

## Candidate protections observed

- `server/google-login.cjs` pins the Google issuer and validates discovery endpoints; OIDC uses PKCE/S256 and the provider library validates the callback and ID-token claims before mapping `iss` plus `sub`.
- `server/user-identity.cjs` stores a stable internal UUID and the issuer/subject pair; it does not store email or provider tokens.
- `server/oidc-transaction-store.cjs` encrypts state, nonce, and PKCE verifier with AES-256-GCM; `server/device-session.cjs` stores only a digest of the random session bearer token.
- The route candidate requires same-origin POSTs for login start/logout and uses host-only `__Host-` Secure, HttpOnly, SameSite=Lax cookies. The browser test now exercises the same-origin confirmation page and protected POST in CI.
- The candidate API has no Deriv OAuth, broker-token, account-link, socket, or order routes. The static app and test-only routing keep the shared-account panel disabled.

These controls are useful foundations, not a substitute for the missing deployment boundary and operational controls below.

## Blocking findings before any live test

1. **No reviewed same-origin runtime or route plan.** The candidate factory does not listen, serve production assets, provide an identity-specific database pool, run migrations, or establish trusted proxy behavior. The existing static site cannot process `/login/callback`. The test handler is deliberately test-only. A future design must specify which component serves the main app and which component handles `/login/prepare`, `POST /login/start`, `GET /login/callback`, `GET /login/session`, `POST /login/logout`, and `/login/result` on the exact same HTTPS origin. Do not enable the panel or make service changes while this is undecided.

2. **Callback query logging is unverified.** The callback reaches the app as a URL containing OAuth parameters such as `code` and `state`. The candidate code does not intentionally log `req.url`, but that says nothing about access logs, proxy/CDN/WAF logs, APM/traces, error reporting, or platform logs. `Referrer-Policy` cannot redact the inbound request from those systems. Before any live callback, prove that every applicable sink records only a redacted/path-only callback and cannot retain the query string. Use a synthetic sentinel in a non-live test environment and inspect the resulting logs and retention; do not use a real authorization code for this check.

3. **Identity database and least-privilege role are not provisioned or specified.** The SQL assumes a separately pre-created `dbx_google_identity` schema and unqualified table names. No identity-specific TLS-verified pool or migration/role wiring exists. The existing shared-account pool is configured for `dbx_shared` and is **not** interchangeable. A design must define an owner/migration role separately from a runtime role, fixed search path or schema-qualified statements, exact table privileges, TLS certificate/hostname verification, bounded pool/timeouts, migration locking/rollback, backup/restore, and readiness checks. Do not apply the migration to an existing shared or production schema.

4. **Retention and recovery lifecycle is incomplete.** `server/login-attempt-cleanup.cjs` is a callable prototype, not a scheduled job. It removes old attempts only; expired rows in `app_device_session` have no cleanup path and can accumulate. There is no reviewed user-data deletion procedure. Define bounded cleanup, retention, monitoring, identity deletion/recovery, and a restore policy that cannot silently resurrect revoked sessions. Treat issuer/subject as persistent identity data even though email is not stored.

5. **Transaction-key custody and rotation are absent.** The API accepts a 32-byte transaction key and key ID from its caller; no secret manager, provisioning, rotation, recovery, or zero-downtime key-ring policy is wired. The current store accepts only its configured key ID, so rotation must account for outstanding five-minute transactions. Specify generation, independent storage from the Google client secret, access controls, rotation/overlap, recovery, and procedures for a lost or suspected-compromised key. Never log either secret or place it in source control/chat.

6. **Distributed abuse and network controls are not wired.** `server/request-limiter.cjs` is an in-memory utility and is not used by the identity API; it is not a distributed limiter and its peer key is only trustworthy if supplied by a deliberately trusted edge. Specify edge/global limits for starts and callbacks, concurrency/connection limits, body/header/time limits, safe client-IP derivation, monitoring and alerting. Do not trust arbitrary forwarding headers. Rejected non-empty bodies and connection handling must be covered by the chosen listener/proxy configuration.

7. **Scope and session-failure policy need explicit decisions.** The Google adapter requests `openid email`, although the mapper only needs `sub` and does not store email. Before consent or deployment, decide whether the email scope is necessary and minimize it if it is not. The session lifetime is eight hours and logout revokes the current device; there is no session-renewal or account-deletion flow. Define the user-facing expiry, recovery and revocation behavior. Also test lost-response/ambiguous-commit cases: a database-issued session can outlive a callback response that the browser never receives, and the prototype has no reconciliation workflow.

## Ordered readiness gates

1. **Keep production unchanged.** Leave `derivbot-pro-x` and the Google client configuration untouched; keep Google OAuth in Testing with only the intended test user. Do not repeat the isolated smoke test or claim the main app has Google sign-in.
2. **Approve an architecture on paper.** Choose a reviewed way to serve the static app and the identity routes from one HTTPS origin. The proposed route map and hosting alternatives are in [GOOGLE_SIGN_IN_ARCHITECTURE.md](GOOGLE_SIGN_IN_ARCHITECTURE.md). Record exact origin, callback, route ownership, proxy trust, failure behavior, cost/ownership, and rollback. The staging smoke service is not the main app backend.
3. **Close data and operations design.** Specify the dedicated identity database/schema and roles, TLS pool, migrations, backup/restore, cleanup/deletion, transaction-key lifecycle, rate limits, monitoring, and safe session revocation.
4. **Verify log redaction without a live login.** In an isolated non-live environment, send a synthetic callback-query sentinel through the intended ingress and inspect every access-log/APM/error sink and retention path. Do not perform a real provider callback until this passes.
5. **Obtain independent security and operations review.** Review the route implementation, cookie/CSRF behavior behind the actual proxy, OIDC provider handling, database privileges, key lifecycle, privacy/consent, incident recovery, and observability. Passing CI is not this review.
6. **Only after explicit approval, run a separate controlled preproduction integration test.** Deploy the reviewed code/configuration to the approved non-production architecture, register only its exact callback, keep Google Testing restricted, and use only the intended test identity. This would be a new main-app-candidate test, not a rerun of the already-successful smoke service. Do not enable the live static-site panel or connect Deriv as part of the identity test.

Until these gates are closed, the safe next engineering work is to refine the architecture and operational design—not to mount the API, apply the migration, enable the panel, or change/deploy Render or production.
