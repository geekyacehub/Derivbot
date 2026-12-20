# Google sign-in setup (preparation only)

## Current status

Google was selected as the DerivBot identity provider. The code in `server/google-login.cjs` is an **unmounted test prototype**. A Google Web application client has been created in the DerivBot Test project; its redirect URI has not been configured yet. The user’s Deriv developer dashboard shows an existing OAuth app with the Trade scope. Its full redirect URL and suitability for the new backend are not yet verified; do not record its credentials here. The user created a Free Render staging Web Service at https://derivbot-staging-check.onrender.com with auto-deploy off; screenshot shows placeholder commit 6c19a6d live. This service is only the credential-free placeholder, not a login backend. No public shared-account backend, Render database, managed encryption key, live Deriv connection or hosted bot has been created or validated. Do not enter actual credentials into a preview or deploy the prototype for real accounts. The existing static site and its manual account trading are unchanged.

## Google Cloud preparation

1. Sign in to the Google Cloud Console with the account that will own the app, and select or create a project.
2. Open **Google Auth Platform** (or **APIs & Services → OAuth consent screen**, depending on the console layout). Configure the branding and the appropriate audience. For an external app in testing, add only the intended test Google accounts as test users. Google may require domain verification and app review before public use.
3. The **Web application** OAuth client has already been created. Do not create a duplicate or share its client secret.
4. A separate staging hostname exists, but its placeholder does not handle OAuth. Do not register or test a callback against it yet. Once a reviewed staging backend is ready and deployed, its proposed Google callback is `https://derivbot-staging-check.onrender.com/login/callback`; verify the actual deployment and exact path before configuring it. The current `derivbot.geekyacedigitalhub.com` site is static and does not serve this callback yet.
5. Keep the client secret private. When a reviewed staging deployment is ready, configure the client ID and secret directly in the hosting dashboard's protected environment settings. **Never paste a client secret, password, access token or verification code into chat or a repository.** No configuration variable names or deployment commands are specified yet because a production entry point and key-management design have not been finalized.

The current prototype requests `openid email` because Google's OIDC documentation requires `openid` plus `email` or `profile`. It maps the verified Google issuer and stable subject to an internal ID; it does not use or store the email in its identity table. The app's eventual consent screen, privacy policy, retention and deletion procedures require review. A Google login does **not** itself authorize Deriv: a separate, explicit Deriv OAuth consent is required. Google and Deriv OAuth clients and callback paths are separate.

## Remaining work before any live account

- Finish same-origin HTTPS backend, shared transaction/session persistence, device and credential revocation, access controls, rate limiting and callback log redaction.
- Configure a durable database and independently managed encryption keys; review backups, rotation and recovery. Render resources may incur charges and have not been created here.
- Integrate a reviewed UI without breaking existing manual account trading, configure the existing Google client and evaluate the existing Deriv OAuth app for their exact callbacks once the backend address is finalized; verify the Deriv app settings privately before reuse.
- Obtain an independent security review and test with a mocked provider, then a controlled read-only Demo connection. Real-account trading must not be enabled solely because these tests pass.
- Deriv OAuth access expires and Deriv documents no refresh tokens; the user must reauthorize after expiry or revocation. A running bot cannot be assumed uninterrupted.

References: https://developers.google.com/identity/openid-connect/openid-connect and https://developers.deriv.com/docs/intro/oauth/.

## Expiry behavior under test

The unmounted shared-link prototype requests renewed Deriv authorization when access has expired, including if it expires while an account lookup is completing. This is covered with a synthetic provider and simulated time; no real Google or Deriv account has been tested. Local-clock checks do not establish trusted time, eliminate every response race, or prove production security.

## Simulated connection screen

The unmounted test runtime serves `/account-test`, a clearly labeled simulated-only page for checking, connecting and disconnecting a synthetic shared Deriv link. Browser tests exercise independent device contexts, mock provider navigation, sign-out, unlink and unavailability. It is not part of the static site or a production login and must not be used with real credentials. Live provider compatibility, production frontend integration, session races, infrastructure and independent security review are still required.

## Shared read-only connection experiment

`server/shared-readonly-bootstrap.cjs` is an unmounted experiment for using the stored synthetic Deriv authorization to check a selected account and obtain a one-use connection URL for trusted server-only code. It checks the initiating device and stored link before and after mocked requests, and provides an explicit check/close handle. Mock tests cover account mismatch, revocation, relinking and cleanup. The handle has **no automatic monitoring**; the caller would need to implement and test that. A check is not transactional, cannot recall an already-sent request, and the injected callback is trusted. This is not a WebSocket proxy, production service, trade path or live integration; do not use real credentials. Broker compatibility, lifecycle enforcement, secure ingress, frontend integration, operations and independent review remain necessary.

## Shared read-only bridge experiment

`server/shared-readonly-bridge.cjs` is an unmounted read-only bridge experiment for already-open sockets and the shared bootstrap check/close handle. It performs asynchronous binding checks before forwarding, schedules periodic checks, limits messages and queues, redacts broker errors and rejects buy, sell and authorization messages. Mock tests compose it with the shared bootstrap using simulated PC and phone sessions, and cover revocation, unlink, outages and limits. It is not exposed to the browser or connected to Deriv, and it does not support trading. Async checks cannot recall in-flight data, prevent all revocation races, verify caller-supplied sockets or replace a reviewed secure upgrade/ingress, operational limits and live broker compatibility testing. Never use real credentials or production accounts with the experiment.

## Local shared read-only socket boundary

`server/shared-readonly-upgrade.cjs` combines the experimental shared session, account bootstrap and read-only bridge behind an unmounted WebSocket upgrade boundary. Local loopback tests cover two synthetic devices, mock account selection, tick requests, rejected buy attempts, wrong origins, logout, unlink and an interrupted account connection. The upstream connector is supplied by the test; no real broker is contacted. The boundary is not wired to the app, has only process-local capacity limits, cannot fence in-flight data or orders, and does not implement trades. A live service requires secure ingress and deployment controls, account and broker compatibility, session/connection lifecycle review, cross-device coordination and independent security review. Do not use real credentials with this prototype.

## Simulated phone read-only flow

The isolated shared-account test runtime can optionally receive a loopback mock socket connector. Its test-only account page lets a simulated user explicitly choose an account and view a fabricated test tick. The browser integration test uses separate simulated PC and phone contexts, PostgreSQL, local HTTPS and a loopback mock broker, and checks that the synthetic token and one-use URL are not sent as browser messages. It cannot trade and is not available on the live site. Real broker compatibility, secure hosting, reviewed integration and a separately designed trading path remain incomplete.

## Same-address routing experiment

`server/same-origin-test-router.cjs` is an unmounted routing experiment for keeping the existing website and future sign-in endpoints on one HTTPS origin. It serves only explicitly supplied static asset buffers, dispatches known API paths to an injected handler, gives test-only callback results no-store responses, and rejects unknown or normalized paths instead of rewriting them to the app. Local tests use the existing website files with a mock API and check that the legacy browser callback remains reachable. This does not mount the shared login, integrate its UI, enable a trade connection, start a listener or change the live domain. The original browser login can put a token in the callback URL before the browser removes it, so ingress and access-log redaction must be verified; this router cannot control host logs. Production routing, security review, privacy, provider compatibility and deployment remain outstanding.

## Optional staging-host placeholder

`server/staging-placeholder.cjs` is a separate public placeholder for establishing a staging hostname; it has no OAuth, database, broker, accounts, login or trading. It requires `ENABLE_STAGING_PLACEHOLDER=1` and a valid `PORT`, returns only fixed text on `/` and `/health`, and rejects other routes. It must never receive credentials or be registered as a provider callback. This is not a deployable shared-login backend. The user has deployed it on a separate Free Render Web Service from the current working branch, with Node runtime, build command `true`, start command `ENABLE_STAGING_PLACEHOLDER=1 node server/staging-placeholder.cjs`, health path `/health`, no secrets and auto-deploy off. Do not alter the existing static service or custom domain. A Free instance is subject to plan availability, usage limits, possible usage overages and sleep; check the current Render billing and workspace settings before creating anything. Do not provision paid resources without user approval. Any eventual real backend requires its own review, safe deployment procedure and a deliberate provider callback change.

## Isolated account database initialization experiment

`server/test-account-schema.cjs` initializes only a pre-created, strictly named disposable test schema with the six existing shared-account SQL scripts, in one transaction and under a per-schema database lock. It refuses an occupied schema and checks script checksums on repeat calls. Tests use synthetic data and cover repeated/concurrent initialization, rollback and manifest mismatch. A matching manifest does not prove that database objects, roles, encryption, backups, restore behavior or operational security are correct. This module has no CLI or deployment wiring and is **not a production migration**. No database has been created in Render and no real credentials should be stored with it. Production database migrations and independent review remain required.

## Simulated account isolation and reconnect

The isolated browser integration test also checks that a second simulated Google identity cannot view the first user’s synthetic Deriv accounts. It forces a synthetic authorization to expire, reconnects through the simulated Deriv consent on the phone, and checks the resulting synthetic link from both devices. This does not use Google, Deriv, real credentials or the deployed placeholder, and does not prove security or production-provider compatibility. Real Deriv authorization can expire and may require a fresh consent; no refresh-token behavior is assumed.

## Google redirect boundary

The unmounted shared-login routes now accept authorization redirects only to the expected Google endpoint, with a separate exact loopback-only override for simulated browser tests. Mock tests reject lookalike hosts, alternate paths, credentials in URLs and unexpected ports. The Google provider metadata, real redirect compatibility, deployed routing, other login races and the overall security posture still require live-provider testing and independent review; this change alone does not make the service production-ready.

## Interrupted test sign-in

In the unmounted prototype, a callback with a missing or ambiguous pending cookie fails without completing login or replacing an existing session. The abandoned attempt cannot be identified from that callback; database expiry prevents a later claim or session issuance, and the isolated cleanup prototype can remove old attempts after its grace period. Cleanup is not scheduled or deployed. These checks do not resolve lost-cookie races, already-issued sessions, ambiguous commits, clock failures or recovery after database restoration.

## Main-app account panel (disabled)

The Connect view now contains a hidden, disabled-by-default shared-account panel. Its controller can display session and linked Demo/Real account status and initiate separate sign-in/link actions, but deliberately never attaches the terminal socket or enables trading. The static build makes no shared-account requests. Do not enable the panel for real credentials: there is no deployed backend, callback return integration or production review. In particular, the current static page and test router use `Referrer-Policy: no-referrer`; prior browser tests showed that this can produce `Origin: null` for POSTs, which the backend rejects. A deployment must resolve and verify that behavior without exposing callback query strings, and test session races, unlink/sign-out, browser navigation and provider compatibility before use. The panel is not shared trading or a hosted bot.

The test router now provides fixed, credential-free confirmation pages for Google and Deriv. They use `same-origin` referrer policy only on those pages; the main page remains `no-referrer`. Shared-account fetches specify an origin-only referrer to avoid sending a legacy callback URL. This adds a confirmation click. It is only wired in the unmounted test router; production routing, host logging, CSRF and real provider redirects are not verified and the panel remains disabled.

## Backend configuration groundwork

`server/shared-account-config.cjs` validates an explicitly supplied configuration for a future shared backend. It requires separate 32-byte transaction and authorization keys, rejects insecure database connection-string options, and requires TLS certificate validation in the returned PostgreSQL settings. It does not read the environment itself, create a database, load or rotate keys, start a service, wire the app, or make the prototype production-ready. Its redaction helpers do not replace host or application log controls. Do not enter real credentials yet; deployment, key custody, TLS and runtime behavior require review and verification.

`server/shared-account-assembly.cjs` now combines configuration validation, the shared API, same-origin test router and request boundary. It does not create or verify the database pool, listen on a port, enable the panel, or support trading. The database passed to it is trusted; parsing TLS options does not prove that pool uses them. Its loopback test uses synthetic provider responses. Do not deploy it or supply real credentials before the outstanding operational and security work is completed.

## Database pool wiring

The candidate `server/shared-account-database.cjs` constructs a bounded PostgreSQL pool using the validated configuration, requests certificate verification, and checks the first connection reports TLS. It redacts startup failures and closes on an idle-pool error. `server/shared-account-managed.cjs` connects this pool to the candidate assembly and supports shutdown, but does not listen or enable the panel. Tests use a synthetic pool, not Render PostgreSQL or a real TLS handshake. Actual CA/hostname verification, pool monitoring and process shutdown, migrations, privileges, backups, rotations, ingress and security review are still outstanding. Do not deploy or enter real credentials yet.

## Candidate account-table baseline

The candidate baseline migration is `server/migrations/001-shared-accounts.sql`, with an explicit administrative function in `server/shared-account-migration.cjs`. It targets only a pre-created, empty `dbx_shared` schema, serializes concurrent initializers and uses one transaction plus a version/checksum record. It is not run at startup and has no CLI. The candidate pool now uses a fixed search path and checks the expected table names and manifest before returning. These checks do not establish table integrity, constraints, privileges or restored data; nor do they prevent later changes. Migrations, restricted database roles, backup and recovery, key management, production access controls and independent review remain necessary. Do not apply the candidate to a real account database.

## Candidate restricted database role

`server/shared-account-runtime-grants.cjs` can grant a narrow set of permissions to an already-created `dbx_shared_runtime` role, after checking the candidate schema, role attributes and certain pre-existing grants. It does not create the role or run automatically, and deliberately refuses to replace existing grants. The candidate pool checks this role's identity and selected broad capabilities at startup. The disposable PostgreSQL test exercises synthetic sign-in and unlink operations and checks that the role cannot delete identities or Deriv authorization tombstones. These measures do not verify all privilege drift, database-wide or function privileges, alternate write paths, restoration hazards or administration practices; independent security and operations review remains required. Nothing has been applied to a real database.

The candidate identity mapper now uses an insert-or-read approach instead of updating an existing issuer/subject row. The candidate runtime grant consequently no longer includes identity updates. This relies on the uniqueness constraint, normal database isolation, restricted roles and no unauthorized administrative changes; it does not solve backup/restore or alternate-write risks. Existing grants would require a separately reviewed migration; this code does not change any deployed database.

The candidate pool also checks selected effective schema, table and column privileges and rejects PUBLIC access when it starts. This detects some privilege drift only at startup; it does not prove that privileges remain unchanged, or audit database-wide privileges, functions, triggers, row security, administrators or restored data. Do not deploy or use real credentials based on these checks.

## Candidate service startup

`server/shared-account-entry.cjs` provides opt-in startup wiring for the candidate service. The shared panel stays disabled unless an additional explicit candidate-test switch changes only the served copy of the page; the source static site remains disabled. That panel now contains an optional market-data-only socket UI; it does not touch the existing terminal, account selection, bot or order path. It shows the Deriv-returned account balance snapshots with a browser-local receipt time, and shows the R_75 index quote without incorrectly labeling it in the account's currency. The tick stream includes browser-local receipt time and closes if no fresh tick arrives for ten seconds. The candidate entry point does not supply an upstream socket connector, so its default service rejects WebSocket upgrades. Only isolated API/browser tests inject a `loopback-mock` connector; there is no live shared stream. Startup defaults to loopback binding and does not run migrations or enable trades. `/health` uses a bounded database query with a short cache and also checks the local pool state; it still requires the configured Host and does not verify Google, Deriv, schema drift or trading readiness. Loopback tests use synthetic database/provider responses. This is not an approved deployment: do not configure real credentials or expose it publicly until database provisioning, role controls, hosting ingress and health behavior, access-log redaction, distributed abuse controls, callback behavior, key operations, live Demo compatibility and independent security review are complete. The real shared trading connection and PC-off worker do not exist.
