# Main-app Google identity — logical hosting architecture proposal

## Status

This is an **unapproved design proposal only**. It does not add an API listener, change DNS, create a service/database/key, register a callback, alter the live static service, or enable the panel. The candidate remains disabled and unmounted; the migration remains unapplied. Google identity and Deriv authorization stay separate.

## Repository facts that constrain the design

- `render.yaml` defines `derivbot-pro-x` as `env: static`, publishes `dist/`, and rewrites every path (`/*`) to `/index.html`. It contains no route to a Node backend. If an OAuth callback reached that service as-is, the static rewrite would serve the app shell; it would not execute `/login/callback`.
- `DEPLOY.md` identifies the current app as the static Render service on `main`. Do not change that service or its production domain as part of this design exercise.
- `derivbot-staging-check` is the separate isolated smoke service. Its registered callback `https://derivbot-staging-check.onrender.com/login/callback` belongs only to that smoke flow; it is not the main app's callback or backend.
- The test router and API factory are not deployable ingress or a production runtime. The shared-account pool is scoped to `dbx_shared`; it must not be reused for the isolated Google identity schema.

## Recommended logical target: same-origin path-routing front door

Keep the browser on the approved main-app HTTPS origin. A separately reviewed front door/edge would route requests by path:

| Public request | Destination | Required behavior |
| --- | --- | --- |
| `/`, `/index.html`, `/app.js`, `/style.css` | Existing static asset origin | Serve the reviewed static build; do not expose the backend directly. |
| `GET /login/prepare` | Fixed, credential-free confirmation page | No-store; strict CSP; `Referrer-Policy: same-origin`; no user-controlled redirect or form destination. |
| `POST /login/start` | Isolated Node identity API | Require exact public `Origin`; set a short-lived `__Host-` Secure, HttpOnly, SameSite=Lax pending cookie; redirect only to the validated Google authorization endpoint. |
| `GET /login/callback` | Isolated Node identity API | Forward the callback query unchanged to the OIDC handler while suppressing it in every log/trace sink; verify state/nonce/PKCE and Google claims; set only the opaque device-session cookie; return a fixed same-origin result. |
| `GET /login/session` | Isolated Node identity API | Same-origin, no-store JSON; expose only the signed-in boolean and, if retained, a non-sensitive session-expiry timestamp—never subject, user ID, email, or provider tokens. |
| `POST /login/logout` | Isolated Node identity API | Require exact public `Origin`; revoke only this device session; clear cookies. |
| `/login/*` not explicitly listed | Front door/API boundary | Return a fixed 404/405; do not pass unknown auth paths to the SPA fallback. |

The gateway must preserve the browser's exact public `Host` and `Origin` for the candidate checks, terminate TLS correctly, and prevent direct unreviewed access to the backend. If it uses forwarded headers, only values from the explicitly trusted proxy chain may be accepted. The browser must use same-origin relative URLs; it must never call a backend hostname, `localhost`, or a cross-origin API.

This is a target contract, not a claim that the current Render static configuration can implement it. The checked-in Blueprint has only a static catch-all rewrite; no suitable path proxy is configured or verified. A platform capability and ownership review is required before choosing any front door. **Do not change Render, DNS, or the static service to test this proposal.**

## Alternative if a path-routing front door is not available

A new, separately approved Node web service could serve the static assets and identity routes from one origin. That would require a non-production proof first and a deliberate future domain/cutover decision; it is not the existing `derivbot-pro-x` static service and must not be treated as a production replacement without explicit approval. A backend on a separate browser origin would violate this candidate's same-origin and `__Host-` design unless the authentication architecture were redesigned and independently reviewed; do not solve routing with permissive CORS.

## Dependencies that remain separate

- A dedicated, pre-created identity database/schema and TLS-verified pool, with separate migration-owner and least-privilege runtime roles. No `dbx_shared` reuse.
- Managed transaction-key and Google client-secret delivery, rotation/recovery, bounded cleanup for expired attempts and sessions, backup/restore, deletion/retention, and distributed rate/connection limits.
- A written log policy plus a non-live synthetic-sentinel test across edge, platform access logs, application/APM, and error sinks. The callback contains sensitive query parameters; application code alone cannot control platform logs.
- A named exact public origin and callback only after the routing design is approved. Do not guess a host, substitute a homepage, or reuse the staging smoke callback.

## Acceptance checks before any controlled main-app-candidate test

1. Confirm the app origin and each listed path reach the intended service over HTTPS; verify the candidate backend is not publicly reachable through an alternate host.
2. Confirm unknown `/login/*` paths do not fall through to `/index.html`, and the existing static service remains unchanged.
3. In a non-live environment, verify origin rejection, pending/session cookie flags, state/nonce/PKCE failure cases, logout isolation, and browser navigation through the same-origin confirmation page.
4. Send a fake callback-query sentinel through the intended ingress and prove it is absent from every access-log, trace, and error sink; document retention and access controls. No real Google callback before this passes.
5. Validate database separation, exact runtime grants, TLS hostname verification, key delivery/rotation, cleanup and restore behavior, rate limits, health/readiness, safe error reporting, rollback, and independent security/operations review.
6. Only after explicit approval, register the exact callback for the approved non-production origin, keep Google OAuth in Testing with only the intended test user, and run a distinct integration test. This is not a repeat of the staging smoke flow and must not connect or authorize Deriv.

## Decision requested before implementation

The lowest-change logical target is the **path-routing front door** above because it preserves the current static app as an asset origin and keeps identity handling separate. Its platform feasibility is unknown and no existing proxy has been established. Before implementation, choose whether to investigate that architecture, investigate a new same-origin Node app in non-production, or keep the host decision open. No service or production change follows from this proposal.
