# Deriv OAuth 2.0 preview migration

## Status and safety boundary

The production site `https://derivbot.geekyacedigitalhub.com/` and its Render **Static Site** `derivbot-pro-x` must stay unchanged. The existing `derivbot-staging-check` Node web service can be repurposed for the isolated OAuth preview; do not create a duplicate Render service or sync a blueprint if that would create another one. Repurposing it stops the existing Google login smoke test there. It does not deploy code to the live static site.

The deployed production site remains unchanged. This branch keeps the explicit demo-only staging client separate and also contains a main-site OAuth client for the separate candidate backend. Neither is deployed or exercised against Deriv. The staging journey starts at `https://derivbot.geekyacedigitalhub.com/?deriv_oauth=staging`, uses Deriv Authorization Code + PKCE at `https://oauth.deriv.com/oauth2/authorize`, and returns automatically to the main-site root after the backend callback. The staging server exchanges the code at `https://oauth.deriv.com/oauth2/token`; browser code never receives the access token. The main-site candidate currently verifies a server session and lists accounts only; it does not connect the trading terminal. See Deriv's [OAuth guide](https://developers.deriv.com/docs/intro/oauth/) and [authentication workflows](https://developers.deriv.com/docs/workflows/).

**The `trade` scope is not read-only.** Deriv requires it for the account list and WebSocket OTP used by this preview. The preview enforces demo-only behavior in its server account adapter and WebSocket boundary: it displays only demo accounts, and order requests are rejected. Those application checks do not change the OAuth permission. Treat the token as trade-capable, use only a demo account for this test, and do not place orders.

## Reuse the existing Render service

Use `derivbot-staging-check` (the Node web service), not the production static service. Its branch is already `main`; keep it there. In **Settings → Build & Deploy**, configure:

- Root Directory: blank (repository root)
- Build Command: `npm ci`
- Start Command: `node server/preview-entry.cjs`
- Health Check Path: `/health` (empty success response; no secrets or service details)
- Node version: 22 or newer

The code must first be merged into `main`. Do not deploy an older commit or the current working branch unless it contains the demo-only fix. Keep the production static service and its domain untouched. The Render blueprint still declares a separate preview service; do not sync it if you are reusing the existing staging service.

In the staging service's **Environment** settings, set:

```text
OAUTH_PREVIEW_ENABLE=1
OAUTH_PREVIEW_ORIGIN=https://oauth-preview.derivbot.geekyacedigitalhub.com
OAUTH_PREVIEW_CLIENT_ID=<Client ID of a dedicated staging-only Deriv OAuth app>
OAUTH_PREVIEW_DERIV_APP_ID=<Deriv App ID for the Deriv-App-ID REST request header>
OAUTH_PREVIEW_UI_ORIGIN=https://derivbot.geekyacedigitalhub.com
OAUTH_PREVIEW_RETURN_URL=https://derivbot.geekyacedigitalhub.com/
OAUTH_PREVIEW_LISTEN=0.0.0.0
```

`OAUTH_PREVIEW_DERIV_APP_ID` supplies the required `Deriv-App-ID` header for account-list and OTP requests. It is configured separately from the OAuth `client_id`; do not assume the values are interchangeable without confirming the Deriv registration contract. Keep both in the service environment, not in source or chat.

Use exact origins, with no trailing slash; the return URL is the exact main-site root. Render supplies `PORT`. `OAUTH_PREVIEW_UI_ORIGIN` and `OAUTH_PREVIEW_RETURN_URL` let the opt-in main-site client start OAuth against this staging backend and return to the root automatically. Keep these values unset until the main-site assets are intentionally deployed for the staging test; no deployment or environment change has been made here. The callback URL is a backend endpoint reached automatically by Deriv; nobody should manually navigate to it. Create a separate Deriv OAuth app for staging and use its distinct Client ID here; do not reuse or edit the production site's Deriv OAuth app. This keeps the staging consent and callback registration separate from production. Never paste any masked value or client credential into chat. Remove the old Google-smoke-test variables only after accepting that the Google test will stop working on this service.

Add `oauth-preview.derivbot.geekyacedigitalhub.com` under this **staging web service's Custom Domains**. Use the DNS target Render displays for that service and do not replace or delete the root-domain records used by the live static site. Wait until Render reports the preview hostname and its HTTPS certificate as active.

## Hosting checks — required before OAuth sign-in

The application does not log OAuth codes or tokens, but the callback necessarily receives a short-lived `code` and `state` in its URL. A hosting proxy or dashboard may log that URL before the request reaches the app. Before any OAuth attempt, check the host's access logs, tracing, exception reporting, and proxy behavior for callback query strings, cookies, Authorization headers, response bodies, and OTP-bearing WebSocket URLs. Also confirm the service's public ingress and access controls are appropriate. These protections cannot be guaranteed by this repository. Render Support said Hobby request logs are not user-visible, while higher plans may expose full request URLs; Support said request/response payloads are not collected, but internal URL retention and query-string redaction remain unconfirmed. The absence of user-visible Hobby logs is not proof of redaction or non-retention. Do not start an OAuth attempt until logging behavior is checked and an authorized staging test is explicitly approved; this code change does not authorize another consent attempt.

The preview keeps sessions in memory; a restart clears them, and multiple instances are unsupported. It is a smoke-test service, not a production authentication deployment.

## Staging Deriv app callback

Use the dedicated staging OAuth app, not the production site's Deriv app. Register this exact callback URL on the staging app only:

`https://oauth-preview.derivbot.geekyacedigitalhub.com/auth/callback`

Do not edit the production app's redirect list or use the root URL or `/index.html` for this backend callback. Do not add a client secret; this flow uses PKCE. The staging app needs the Trade scope for account listing and feed bootstrap, but that scope permits trade-capable access. The application layer restricts the preview to demo accounts and rejects order requests; the scope itself is not read-only.

## Test

The repository tests use a mocked OAuth authorization redirect, mock accounts, and synthetic market ticks; they do not contact Deriv, request consent, create a live session, or send an order. This implementation has not been deployed, and no live OAuth attempt is authorized by these changes.

If a future staging test is explicitly approved after the logging checks above, it must start on the main-site root with the staging opt-in:

`https://derivbot.geekyacedigitalhub.com/?deriv_oauth=staging`

The browser requests OAuth through `derivbot-staging-check`; Deriv returns automatically through the registered backend callback to the main-site root. Do not manually open the preview domain, `/oauth-preview`, or `/auth/callback`. In staging mode, the main site's legacy navigation, terminal views, trade-confirmation dialog, and legacy connection forms are hidden; legacy manual and automated order entry is also blocked. Only the staging test panel is shown, and its market feed uses the staging backend. Use only an authorized demo account. The consent remains trade-capable, the backend must continue filtering to demo accounts and rejecting orders, and real-account use or orders are out of scope for this test.

The live static site and its production OAuth app remain unchanged. This source branch contains a separate production OAuth client, but it is not deployed, has no registered production callback, and does not connect the trading terminal. Keep that candidate separate from the demo preview. Do not deploy or change the staging environment without the separate approval and logging review above.
