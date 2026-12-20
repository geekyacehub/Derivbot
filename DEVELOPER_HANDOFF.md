# DerivBot shared sign-in: developer handoff

## Goal and current state

Enable the owner to sign into DerivBot on phone and PC using the same Google identity, then separately authorize the same Deriv account without repeatedly entering an API token. Demo and Real must remain explicitly selectable. Preserve existing manual trading and Real-account confirmations; never place a trade merely to test connectivity. Background bot operation with the PC off is a separate, later requirement.

**This is not implemented or deployed.** The public site is a static browser trading app. The shared-account code in this branch is experimental and unmounted; it has not been tested with real Google or Deriv credentials. The read-only bridge explicitly rejects trades. Passing mock tests does not establish production security or provider compatibility. No live shared login, shared trade connection or hosted bot should be claimed.

Working branch: `arena/896fdf8e-derivbot`; open PR: https://github.com/geekyacehub/Derivbot/pull/188. At handoff preparation the branch head was `2928994` (check the current head for subsequent changes). The live static site at https://derivbot.geekyacedigitalhub.com/ must not be disrupted.

## Accounts and infrastructure already created

- Google Cloud project **DerivBot Test**: External/testing audience; the owner is a test user. A Web application OAuth client exists; its redirect URI is not configured. Never request its secret in chat or commit it. Set client credentials only in reviewed hosting secret settings once the real backend exists.
- Deriv dashboard shows an existing OAuth app `mybot_pro_x` with Trade scope. Its full redirect URL and suitability are unverified. Inspect its settings privately before deciding whether to reuse or create another app; do not alter it without checking its existing use. A Google login does not authorize Deriv.
- Separate Render Free Web Service https://derivbot-staging-check.onrender.com/ runs the credential-free `server/staging-placeholder.cjs` (screenshot showed commit `6c19a6d`). Auto-deploy is off; it has no backend, OAuth, database, trading or secrets. **Do not register it as a provider callback or enter credentials while it remains a placeholder.**
- `render.yaml` describes the existing static site, not a shared backend. Do not replace the live service as a shortcut. No paid resource may be provisioned without the owner's explicit approval. Render Free services can sleep; free database lifetime and current pricing must be verified before choosing storage.

## Shortest useful delivery sequence

1. **Choose and review the deployment architecture.** Provide durable PostgreSQL, independently managed encryption keys, private configuration, backup/recovery, HTTPS ingress, abuse limits and callback/cookie/authorization log redaction. Define safe migration and rollback, database privileges, key rotation and failure handling. Resolve the documented session, response-ordering, expired/lost-cookie and ambiguous-commit races. Existing test schema initialization is not a production migration.
2. **Build and deploy a reviewed staging backend**, without affecting the live static site. Compose login, session and account endpoints with a production entry point and a real UI. Establish exact staging origin and callback paths only after the deployment works; independently verify provider and ingress requirements. Then configure the existing Google OAuth client in Google Cloud and inject its client ID/secret via protected host settings. Verify login, logout, session expiry and separate devices with an authorized test Google account.
3. **Connect Deriv separately.** Verify the current Deriv OAuth documentation, existing app's full redirect and actual scopes; register the exact callback only after the backend is ready. Link a Demo account with explicit consent; validate account discovery, expiry, revocation and reauthorization across devices. Deriv documentation indicates third-party apps do not receive refresh tokens, so silent indefinite reconnection cannot be promised. Treat Trade-scope credentials as sensitive even for read-only tests.
4. **Integrate the actual terminal.** The current browser terminal sends WebSocket commands directly to Deriv (`app.js`), including `buy`. The experimental shared bridge is read-only and rejects buy/sell. A secure, separately designed account-bound trading path is required; do not merely allow arbitrary WebSocket passthrough. Preserve account/mode binding, explicit Real confirmation, current manual controls and safeguards, quote validation, uncertain-order handling and no blind buy retries. Address cross-device concurrency and duplicate orders; local risk limits are not account-wide. Test failures and races with mocks and obtain independent review before any authorized live use. Do not place a trade as a connection test.
5. **Separate later milestone:** a durable hosted bot needs a worker, broker reconciliation, account-wide coordination and controls that work without a browser. Existing worker and ledger experiments do not fence stale workers or establish safe execution. Do not imply the PC-off bot is delivered by shared login.

The owner also wants Demo/Real history separated, including manual and automated trades where determinable. Branch history UI combines local records and broker transactions but cannot reliably identify complete cross-device app-only history. Do not label unknown activity as manual or automated without evidence.

## Code map and verification

- `app.js`, `index.html`, `style.css`: existing browser app, live manual and automated trading paths.
- `server/shared-account-api.cjs`, `server/shared-account-server.cjs`: unmounted experimental composition/network boundary; no production entry point, distributed limits or deployment.
- `server/google-login.cjs`, `server/shared-oidc-login.cjs`, `server/shared-device-login-routes.cjs`, `server/oidc-transaction-store.cjs`, `server/login-attempt.cjs`: simulated Google/session flow and transaction lifecycle.
- `server/shared-deriv-oauth*.cjs`, `server/atomic-deriv-binding.cjs`, `server/persistent-deriv-link.cjs`: simulated Deriv authorization and account binding.
- `server/shared-readonly-{bootstrap,bridge,upgrade}.cjs`: unmounted read-only experiment, not a trade proxy. `server/same-origin-test-router.cjs` is a routing experiment, not production ingress.
- `server/test-account-schema.cjs` and `server/sql/`: isolated tests only; not production migrations. `server/login-attempt-cleanup.cjs` has no deployed scheduler.
- `GOOGLE_SIGN_IN_SETUP.md`, `CROSS_DEVICE_PLAN.md`, `server/README.md`, `REAL_ACCOUNT_AUDIT.md`: expanded design, limitations and known risks.
- `.github/workflows/checks.yml`: Node, disposable PostgreSQL and Chromium checks. Run `for f in tests/*.test.cjs; do node "$f"; done` and `bash scripts/build-site.sh`; DB-dependent tests skip unless their dedicated test database is configured. CI run `50566821505` passed at `2928994`, including PostgreSQL and browser checks. These are mock/integration checks, not a security review or live-provider verification.

No passwords, OAuth secrets, API tokens, session cookies or authorization codes belong in this handoff, chat, repository or logs.

## Read-only shared market-stream experiment (2026-11-26)

The static app still has `sharedAccountPanel` disabled. Its hidden test UI now has a Demo/Real account selector and a separate read-only tick-stream control, with status text stating that no orders are sent. It displays the Deriv account-list balance snapshot and its local receipt time, separate from the selected tick stream. The stream never assigns the existing terminal's `S.ws`, `S.token`, or `S.connected`, and it requests only `R_75` ticks. It displays the raw index quote without appending the account's currency, records browser-local receipt time, and closes the stream with an explicit stale-data warning after ten seconds without a fresh tick. It does not start the bot, share local trading state, or make orders.

The opt-in `readOnlyTestStream` composition on `createSharedAccountApi` requires an explicit `mode: 'loopback-mock'` connector. The normal candidate entry point does not pass one; the service therefore denies WebSocket upgrades by default. The Playwright and PostgreSQL test paths use synthetic OAuth/accounts and a loopback mock broker. They test token/OTP secrecy, session/link checks, read-only request filtering, stream teardown, and that a `buy` message is rejected before it reaches the mock broker. This is not an operational Deriv stream and must not be enabled with real credentials. The existing bridge's checks cannot recall already-forwarded data/requests or fence broker activity; it is not suitable as a trade proxy.

Verification for this update: local shared-account panel/API/server/read-only bridge and upgrade tests passed; the new full API-to-loopback-WebSocket test runs in the dedicated PostgreSQL CI job; the main-app browser flow runs in the Chromium + PostgreSQL CI job. Passing those synthetic tests does not establish production deployment, real provider behavior, or security. No services, callbacks, secrets, migrations or live site were changed.
