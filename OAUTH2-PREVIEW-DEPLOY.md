# Deriv OAuth 2.0 preview migration

## Status and safety boundary

The live `derivbot-pro-x` service remains the existing Render **Static Site**. The additional `derivbot-oauth-preview` Render web service is an isolated, read-only test of Deriv's current OAuth 2.0 flow. It serves `/oauth-preview`, not the trading terminal, and does not permit orders. Do not remove or repoint the current static site while testing this preview.

The static app currently uses the legacy implicit-token flow. A Deriv OAuth app created in the current Developer dashboard requires Authorization Code + PKCE: `https://auth.deriv.com/oauth2/auth`, `client_id`, `response_type=code`, a pre-registered redirect URI, a space-separated scope, state, and an S256 PKCE challenge. The callback code is exchanged on the server at `https://auth.deriv.com/oauth2/token`; do not perform that exchange in browser JavaScript or expose the resulting access token. See Deriv's [OAuth guide](https://developers.deriv.com/docs/intro/oauth/) and [authentication workflows](https://developers.deriv.com/docs/workflows/).

This preview requests only `trade` (the documented scope for account listing and an authenticated WebSocket OTP). It holds OAuth tokens in bounded, expiring server memory, uses an HttpOnly session cookie, lists accounts, and supports a read-only stream. It is not the production trading integration. It does not replace the static app's token handling or enable OAuth trading in the main app.

## Render setup

The second service is declared in `render.yaml`; the existing static service definition and its domain are retained. After the blueprint change is merged and synchronized in Render:

1. Create/confirm the new `derivbot-oauth-preview` **Web Service** from the blueprint. It uses `npm ci` and starts with `node server/preview-entry.cjs`.
2. In that new service's Environment settings, set `OAUTH_PREVIEW_CLIENT_ID` to the Client ID shown for the `mybot_pro_x` OAuth app in Deriv Developer → Apps. Do not put a client secret, API token, or OAuth code in Git or chat. PKCE is used; this preview does not require a client secret.
3. Add the custom domain `oauth-preview.derivbot.geekyacedigitalhub.com` to the new Render service if the blueprint does not attach it automatically. Render will show the DNS target. At your DNS provider, add the CNAME record Render specifies for `oauth-preview`; do not replace or delete records for the existing `derivbot.geekyacedigitalhub.com` static site. Wait for Render to report the domain and HTTPS certificate as active.
4. The service requires `OAUTH_PREVIEW_ORIGIN=https://oauth-preview.derivbot.geekyacedigitalhub.com` and listens on `0.0.0.0`; these are declared in the blueprint. It also requires `OAUTH_PREVIEW_ENABLE=1`. The service rejects startup if these values are invalid.

Free Render instances may sleep when idle and restart, which clears their in-memory preview sessions. This is acceptable for the first OAuth smoke test but not a durable production session store.

## Deriv app settings

In the same Deriv Developer app (`mybot_pro_x`):

1. Keep the **Trade** scope enabled. The preview requests `trade` only; it does not request `account_manage`, `application_read`, or `payment`.
2. Add this exact Redirect URL to the app:

   `https://oauth-preview.derivbot.geekyacedigitalhub.com/auth/callback`

3. Save the app. If Deriv asks to verify the new subdomain, follow its TXT-record instructions in DNS and wait until the domain is marked verified. Do not remove the already-working redirect URL for the main site.

## Test

Once Render marks the preview service healthy and HTTPS active, open:

`https://oauth-preview.derivbot.geekyacedigitalhub.com/oauth-preview`

Click its sign-in button. A successful test returns to the preview page, establishes a server-side session, and lists active demo/real accounts. For the first connection test, choose a **demo** account and verify the read-only market feed. The preview must not be used to place an order.

The authorization code appears briefly in the callback query and is consumed server-side; never share a full callback URL, query string, or fragment. The application does not log OAuth codes or access tokens. Before any production use, verify that Render or any ingress/access-log layer also does not retain callback query strings.

## After a successful preview

Only after the live preview callback and read-only demo test work should the OAuth session be integrated into the main terminal. That requires replacing the legacy browser-token path with a server-side authenticated account/socket path and separately reviewing trading safety, session expiry, restart behavior, and order reconciliation. Until that work is completed and tested, the original static trading site remains unchanged and its existing OAuth button is not compatible with this new Deriv OAuth app.
