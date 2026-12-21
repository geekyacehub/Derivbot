# Deriv OAuth 2.0 preview migration

## Status and safety boundary

The existing Render **Static Site** `derivbot-pro-x` must stay unchanged. The existing `derivbot-staging-check` Node web service can be repurposed for the isolated OAuth preview; do not create a duplicate service or sync a blueprint if that would create another one. Repurposing it stops the existing Google login smoke test there. It does not change the live static site.

The main site still uses the legacy implicit-token browser flow. The new preview uses Deriv Authorization Code + PKCE: `https://auth.deriv.com/oauth2/auth`, `client_id`, `response_type=code`, state, an S256 PKCE challenge, and the exact pre-registered callback. The server exchanges the code at `https://auth.deriv.com/oauth2/token`; browser code never receives the access token. See Deriv's [OAuth guide](https://developers.deriv.com/docs/intro/oauth/) and [authentication workflows](https://developers.deriv.com/docs/workflows/).

**The `trade` scope is not read-only.** Deriv requires it for the account list and WebSocket OTP used by this preview. The preview enforces the demo-only restriction in its server account adapter and WebSocket boundary, displays only demo accounts, and rejects order messages. Treat the OAuth token as trade-capable regardless; do not use a real account or place an order as a test.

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
OAUTH_PREVIEW_CLIENT_ID=<the Client ID for the Deriv OAuth app>
OAUTH_PREVIEW_LISTEN=0.0.0.0
```

Use the exact origin, with no trailing slash. Render supplies `PORT`. Remove the old Google-smoke-test variables only after accepting that the Google test will stop working on this service. Never reveal or paste their masked values.

Add `oauth-preview.derivbot.geekyacedigitalhub.com` under this **staging web service's Custom Domains**. Use the DNS target Render displays for that service and do not replace or delete the root-domain records used by the live static site. Wait until Render reports the preview hostname and its HTTPS certificate as active.

## Hosting checks — required before OAuth sign-in

The application does not log OAuth codes or tokens, but the callback necessarily receives a short-lived `code` and `state` in its URL. A hosting proxy or dashboard may log that URL before the request reaches the app. Before signing in, confirm that the host's access logs, tracing, exception reporting, and proxy do **not** retain callback query strings, cookies, Authorization headers, response bodies, or OTP-bearing WebSocket URLs. Also confirm the service's public ingress and access controls are appropriate. These protections cannot be guaranteed by this repository. If the hosting setup cannot confirm them, do not use a real Deriv login on this service.

The preview keeps sessions in memory; a restart clears them, and multiple instances are unsupported. It is a smoke-test service, not a production authentication deployment.

## Deriv app callback

In the Deriv OAuth app, keep the existing working redirect and add this exact callback URL:

`https://oauth-preview.derivbot.geekyacedigitalhub.com/auth/callback`

Do not use the root URL or `/index.html` for this backend callback. Do not add a client secret; this flow uses PKCE. Keep the Trade scope enabled for account listing and the feed bootstrap. The application layer, not the scope, enforces the preview's demo-only/no-order behavior.

## Test

Only after the fixed code is on `main`, the staging service is deployed, the custom domain and HTTPS are active, the exact callback is registered, and the hosting checks above pass, open:

`https://oauth-preview.derivbot.geekyacedigitalhub.com/oauth-preview`

Sign in and confirm that **only demo accounts** are shown. Connect a demo account to complete the read-only demo test of the market feed. Do not select a real account or place an order. If a real account appears, stop and report it before connecting.

The preview is separate from the live terminal; it does not migrate or repair the static site's existing OAuth button. Keep the static site intact until the new flow is independently tested and a separate migration plan is approved.
