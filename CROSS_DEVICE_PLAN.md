# Cross-device connection and server-side bot: implementation plan

## Status

This is groundwork, **not a working cross-device login or hosted bot**. The live site remains the existing static app; it stores connection and order state per browser origin/device. Its current OAuth preview is unmounted, read-only, in-memory and not production-ready. No production authentication, shared credential storage, cross-device coordination or server-side purchases have been enabled.

`server/order-state.cjs` introduces a small, unmounted domain model for a future authoritative order ledger. It is not a database, lock, authorization system or broker adapter. It keeps an unknown buy outcome blocking until reconciled and requires matching order, account and contract identifiers for state transitions. Its tests use synthetic data only.

## Required milestones

1. **Identity and deployment:** choose and configure a vetted identity provider and production-capable same-origin HTTPS backend; use independently reviewed session management, CSRF and WebSocket origin checks, secure cookies, rate limits, auditing and per-user authorization. The user signs into the same DerivBot identity on each device. Do not implement custom password handling or share a browser cookie between devices.
2. **Broker authorization:** register and live-test the correct Deriv OAuth application and callback; validate provider-supported scopes, token lifetimes, refresh/revocation and reconnect behavior. Store only necessary credentials in a managed encrypted secret store with a separately managed key, strict access controls, rotation, redacted logs and deletion/revocation flows. One initial Deriv authorization should support subsequent device sign-ins only while the provider authorization remains valid; reauthorization can be required. Never send tokens, OTP URLs, passwords or one-time codes in chat.
3. **Read-only integration first:** bind each verified Deriv account to its owner; retrieve fresh identity, account mode, balance, positions and history on the server. Add device/session management, disconnect and revocation. Test two separate browsers and demonstrate isolation between distinct users, expired or revoked sessions and account changes. The current static token connection remains available during migration.
4. **Durable order coordination:** use an authoritative transactional database with account-scoped unique active order constraints across all devices/workers, a write-ahead buy record committed before sending, strict account ownership and explicit reconciliation of ambiguous sends. Never automatically retry an ambiguous buy. Validate order and contract correlation against Deriv; preserve evidence and audit actions. `order-state.cjs` alone provides none of these guarantees. Browser-direct and older app versions can bypass server coordination; migration must prevent simultaneous buy paths before enabling server trades.
5. **Server-owned bot:** implement a single authoritative worker per account with a fenced lease, durable state, verified market and balance freshness, Real-account confirmation, all current risk and signal checks and fail-closed recovery. Running contracts require settlement monitoring after disconnect or restart. Lease expiry, infrastructure failure, broker delays and gaps still make uninterrupted operation impossible to guarantee. Keep manual trading supported and independent explicit control over Real sessions.
6. **Security and release:** threat model and independent security review, privacy/retention and operational recovery plan, database concurrency and failure-injection tests, controlled read-only live Demo validation, then explicitly authorized Demo trading validation. Deploy separately before any cutover; verify mobile behavior and revoke/reconnect paths. Real trading must not be enabled merely because mock tests pass.

## Decisions and external setup still required

- Identity provider, hosting and durable database/secret-management services, billing and access ownership.
- Deriv developer application registration and tested OAuth authorization/refresh requirements. No credentials should be sent via chat or committed to the repo.
- Independent review, production ingress configuration and operational support. The existing Render static site cannot run a worker or safeguard shared credentials by itself.

## Device safety until migration

The current app does not synchronize devices. Check Deriv directly for outstanding or uncertain orders before switching devices. Do not run trading sessions simultaneously on different devices or origins; local locks and session limits do not coordinate them. A PC power loss can interrupt the current bot; opening the site on a phone does not resume that session.

## Experimental PostgreSQL ledger groundwork

`server/sql/order-ledger.sql` and `server/order-ledger.cjs` add an **unmounted test-only** PostgreSQL schema and parameterized adapter. The partial unique index blocks multiple active ledger rows for the same canonical broker account across owners, and state changes use account/owner/order-bound atomic conditional updates. Sending or uncertain rows continue to block, including after a process restart, if the database commit survived. Broker acceptances and settlements require matching IDs, but the caller must verify those messages and identity: this adapter does not do that. A database error or lost response does not establish whether an operation committed. There is intentionally no automatic retry, reconciliation bypass, broker connection or route.

The PostgreSQL integration test creates and drops an isolated schema in a dedicated test database; never point it at production. CI runs it using a PostgreSQL service; without the test database URL it is skipped locally. It tests competing inserts and updates, not production availability or every crash/failure scenario. Authentication, ownership mapping, privileges preventing direct SQL mutation/deletion, immutable audit, migration management, verified account ID normalization, broker correlation, legacy browser bypass, worker fencing, and independent security review are still required. Do not deploy this schema or adapter for trading.

## Experimental worker lease groundwork

`server/sql/worker-lease.sql` and `server/worker-lease.cjs` implement a test-only PostgreSQL lease primitive: competing workers can acquire one account lease at a time, expired/released leases get a higher per-account generation, and stale generations cannot renew or release the current lease. Expiry uses the database clock and leaves the order ledger untouched. PostgreSQL CI tests contention, renewal, expiry, takeover and an uncertain-order handoff.

This is **not a working worker or sufficient protection for trading**. A lease cannot prevent a paused worker from resuming, nor can it cancel an already sent broker order. The generation is not an authentication secret. A future system must authorize workers and enforce the generation atomically in *every* relevant durable state change, including before preparing and marking a buy, with careful broker-side ambiguity handling and a conservative stop on database failures. No such integration exists here. Clock jumps, request delays, restored/rolled-back databases, invalid account IDs, direct database writes, and legacy direct-browser orders can defeat assumptions; operations must restrict permissions and prevent generation rollback. Expiration or takeover never proves an earlier purchase did not occur. Do not deploy or use this prototype for real trading.

## Experimental identity mapping groundwork

`server/user-identity.cjs` and `server/sql/user-identity.sql` provide an unmounted, test-only mapping of an already-verified identity-provider issuer and subject to a stable random internal user ID. PostgreSQL concurrency tests exercise simultaneous first sign-ins and isolate distinct issuers and case-sensitive subjects. Email is not used for identity. No actual identity provider is configured, no signature or claims are verified here, and there are no login endpoints, cookies, device management, Deriv linking or credential storage. Callers must not supply browser claims directly. Do not deploy or use this as authentication.

The next actual login integration needs a selected, independently vetted OIDC provider and library, full issuer/audience/signature/expiry/nonce validation, secure CSRF-protected sessions, account linking and revocation, privacy/deletion policies and production review. Issuer changes, account recovery or identity-provider migration must not silently link identities; they require an explicit verified workflow. Render provides hosting, not application-user identity by itself.
