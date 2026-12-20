# Main-app Google identity — logical hosting architecture proposal

## Status

This is an **unapproved design proposal only**. It does not add an API listener, change DNS, create a service/database/key, register a callback, alter the live static service, or enable the panel. The candidate remains disabled and unmounted; the migration remains unapplied. Google identity and Deriv authorization stay separate.

## Repository facts that constrain the design

- `render.yaml` defines `derivbot-pro-x` as `env: static`, publishes `dist/`, and rewrites every path (`/*`) to `/index.html`. It contains no route to a Node backend. If an OAuth callback reached that service as-is, the static rewrite would serve the app shell; it would not execute `/login/callback`.
- `DEPLOY.md` identifies the current app as the static Render service on `main`. Do not change that service or its production domain as part of this design exercise.
- `DEPLOY.md` mentions Cloudflare only conditionally for DNS verification (“If using Cloudflare”). This is not evidence that Cloudflare fronts the app hostname or is the user-reported edge; no provider-specific edge configuration is checked into this repository.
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

## Request flow and trust boundaries

```text
                         +--> / and static assets --> current static origin
Browser --> one HTTPS edge |
                         +--> exact /login/* -----> isolated Node identity API
                                                        |              |
                                                        v              v
                                               identity PostgreSQL   Google OIDC
                                                                   (outbound only)
```

The edge owns the one approved public app origin. The browser sees that same host for both the app and identity endpoints; the Node service does not appear in browser URLs. The gateway forwards only the documented routes, does not follow or rewrite provider redirects, and must preserve the public `Host`, `Origin`, cookies, and `Set-Cookie` behavior expected by the API. Configure the backend so it cannot be reached around the gateway; the candidate's `Host`/`Origin` checks are not a substitute for network or edge-to-origin access control. Do not trust arbitrary `X-Forwarded-*` headers.

Path matching must happen **before** any SPA fallback. Match only the canonical literal pathnames and listed method/path pairs; unknown `/login/*` paths return a fixed 404/405, never `/index.html`. Reject ambiguous aliases—such as case variants, percent-encoded route characters or separators, and dot-segment forms—that could normalize to a `/login/*` route at any layer. They must reach neither the API nor the static fallback. Keep query parsing separate from path matching. The callback query is passed unchanged to the OIDC handler but omitted from access logs, traces, analytics and error records. Do not log request headers, cookie values, authorization codes, state, provider tokens, secrets, or transaction keys. Apply rate/connection limits at the trusted edge and at the backend; do not derive a client IP from untrusted forwarding headers.

For app assets, preserve the static build's content-hashed query strings (for example, `?v=...`) while keeping those values out of security-sensitive route matching. For identity routes, reject unexpected methods and query parameters except the provider callback query and the fixed allowlisted `status` on the result route. Keep the browser's API URLs relative; no CORS exception or direct backend hostname is needed.

The identity API factory currently handles only its four JSON/OIDC routes. A future production composition must add the fixed `/login/prepare` and `/login/result` responses or route them to an equally reviewed same-origin responder. Those pages are currently available only from the test handler. Enabling the UI in a reviewed release is a separate approval gate; it must remain disabled during gateway feasibility work.

## Non-production feasibility sequence (no changes to the live service)

1. **Identify the edge and operator, read-only.** The user reports an edge/gateway exists, but its provider and control-plane configuration are unknown. Confirm who controls the app hostname and whether that exact edge routes to a static origin plus a separately isolated Node origin. Verify TLS, private origin access, headers, redirects, access logs and rollback. The repository does not answer these questions; do not infer them from the existing static service.
2. **Keep the existing static service as an unchanged upstream.** A future edge could fetch its built assets as a static origin, but that path must be proven in a non-production copy. The current Blueprint's `/* -> /index.html` rule is not itself an API proxy and will swallow unknown paths if traffic reaches it directly.
3. **Use synthetic upstreams first.** Before a provider callback, test a gateway with a mock static origin and mock identity origin under an approved non-production host. Verify exact path/method mapping, preserved public `Host` and `Origin`, cookie pass-through, status/redirect handling, unknown-path 404s, request-size/time limits, and that direct requests cannot bypass the gateway. Do not deploy the candidate API or configure Google as part of this routing-only proof.
4. **Prove log hygiene.** Send a unique fake query sentinel through the mocked callback route and inspect edge, platform, application, trace, and error sinks. Check retention/access policies. Do not use a real callback, authorization code, secret, or user identity.
5. **Write down cost, owner, and rollback.** A front door could require DNS or TLS ownership and a future public-domain cutover. Record the responsible operator, recurring cost, incident access, old-origin behavior, and exact rollback path before asking for any change approval.

### Provider-specific review worksheet (read-only)

Do not score a capability as supported from the provider name or a marketing page alone. For each row, record **confirmed**, **not supported**, or **unknown**, with a source and the applicable product tier/region. Unknown remains a blocker; do not fill gaps by assumption.

| Capability to verify | Read-only evidence and pass condition |
| --- | --- |
| Product and ownership | Identify the edge product/tier, its operator, who controls the app hostname and TLS, and who can approve or roll back a route. No credential or secret is needed for this first identification. |
| Route order and exact matching | Provider documentation plus sanitized current rule/config view show explicit method-and-path rules are evaluated before the static `/* -> /index.html` fallback. Only canonical listed `/login/*` pairs reach the API; unknown paths and encoded/case/dot-segment aliases fail closed before either origin. |
| Two-origin model and bypass prevention | Confirm the edge can use the unchanged static asset origin and a separate isolated Node origin on the same public host, and that direct public access to the API origin can be blocked or otherwise restricted to the reviewed edge. |
| Request and response fidelity | Confirm the edge preserves public `Host` and browser `Origin`, forwards cookies and multiple `Set-Cookie` headers, passes the callback query unchanged to the OIDC handler, preserves methods/statuses/allowlisted headers, and does not follow or rewrite the provider redirect. |
| TLS and proxy trust | Confirm public TLS termination, origin TLS/SNI and certificate validation where applicable, and a defined trusted-proxy chain. The API must not trust arbitrary `X-Forwarded-*` values. |
| Log and trace hygiene | Identify every applicable edge/access, WAF, platform, application, APM/trace, and error sink. Confirm query redaction can be configured at each layer and later proved with a synthetic callback sentinel; inspect retention and access controls. |
| Limits and failure behavior | Confirm controls for body/header size, request and origin timeouts, connections/rates, health/failure responses, and safe behavior during an origin outage. Client IP handling must rely only on a verified proxy source. |
| Cost and rollback | Record operator, recurring cost/limits, change approval, monitoring/incident access, existing-origin behavior, and a precise rollback that does not depend on an untested production cutover. |

For a first pass, the edge provider/product name is sufficient; no credentials, tokens, secret-bearing exports, or live callback are required. Any later configuration review should be read-only and sanitized. If the provider cannot establish a capability or the applicable logs cannot be inspected, leave it **unknown** and stop before any provider callback or hosting change.

`tests/google-identity-edge-routing.test.cjs` is a repository-local mock of this route contract: it checks static/API dispatch, exact method/path matching, fail-closed behavior for encoded/case/dot-segment aliases, preserved public Host/Origin and cookies, callback-query forwarding, and a path-only in-memory log. It uses loopback HTTP and synthetic responses, not TLS, a real edge, Google, or platform log sinks. It is not evidence that real callback queries are redacted.

No non-production hostname, DNS record, proxy, Render service, database, callback registration, or secret is created by this plan.

## Alternative if a path-routing front door is not available

A new, separately approved Node web service could serve the static assets and identity routes from one origin. That would require a non-production proof first and a deliberate future domain/cutover decision; it is not the existing `derivbot-pro-x` static service and must not be treated as a production replacement without explicit approval. A backend on a separate browser origin would violate this candidate's same-origin and `__Host-` design unless the authentication architecture were redesigned and independently reviewed; do not solve routing with permissive CORS.

## Dependencies that remain separate

- A dedicated, pre-created identity database/schema and TLS-verified pool, with separate migration-owner and least-privilege runtime roles. No `dbx_shared` reuse.
- Managed transaction-key and Google client-secret delivery, rotation/recovery, bounded cleanup for expired attempts and sessions, backup/restore, deletion/retention, and distributed rate/connection limits.
- A written log policy plus a non-live synthetic-sentinel test across edge, platform access logs, application/APM, and error sinks. The callback contains sensitive query parameters; application code alone cannot control platform logs.
- A named exact public origin and callback only after the routing design is approved. Do not guess a host, substitute a homepage, or reuse the staging smoke callback.

## Acceptance checks before any controlled main-app-candidate test

1. Confirm the app origin and each listed path reach the intended service over HTTPS; verify the candidate backend is not publicly reachable through an alternate host.
2. Confirm unknown `/login/*` paths and ambiguous encoded/case/dot-segment aliases fail closed without reaching `/index.html` or either origin, and the existing static service remains unchanged.
3. In a non-live environment, verify origin rejection, pending/session cookie flags, state/nonce/PKCE failure cases, logout isolation, and browser navigation through the same-origin confirmation page.
4. Send a fake callback-query sentinel through the intended ingress and prove it is absent from every access-log, trace, and error sink; document retention and access controls. No real Google callback before this passes.
5. Validate database separation, exact runtime grants, TLS hostname verification, key delivery/rotation, cleanup and restore behavior, rate limits, health/readiness, safe error reporting, rollback, and independent security/operations review.
6. Only after explicit approval, register the exact callback for the approved non-production origin, keep Google OAuth in Testing with only the intended test user, and run a distinct integration test. This is not a repeat of the staging smoke flow and must not connect or authorize Deriv.

## Decision and next gate

The user selected the **path-routing front door** for further design and indicated that an edge/gateway already exists in front of the app hostname. This is not approval to implement, deploy, register a callback, or change DNS/Render. The pattern remains the lowest-change logical target because it can preserve the current static service as a read-only asset origin while keeping identity handling separate.

The provider name and control-plane configuration have not been supplied or inspected, so path-routing support, hostname ownership, private origin access, query-log redaction, cost, and rollback remain unverified. The next gate is a read-only, provider-specific feasibility review. A provider name alone is enough to start; do not send credentials or configuration secrets. No service or production change follows from this selection.
