# OAuth terminal: live status and handover

## What is deployed

| Piece | Where | Notes |
| --- | --- | --- |
| Static site | `derivbot.geekyacedigitalhub.com` | Render static service built from `main` (`scripts/build-site.sh`) |
| OAuth backend | `oauth.derivbot.geekyacedigitalhub.com` | Render web service `derivbot-main-oauth`, `node server/main-trading-entry.cjs` |
| Database | PostgreSQL (Neon) | `main_oauth` schema, runtime role `derivbot_main_oauth_runtime` |

The backend owns the Deriv session, the one-time socket URL and the order ledger. The browser receives only the verified account metadata. Neither the OAuth token nor the socket URL is ever sent to the page.

## Verified live

Observed on 2026-12-21 with a Deriv **Demo** account:

- OAuth sign-in, `/auth/session` and the account list.
- Terminal connect through `/auth/trading`: the server revalidated the account, received a correlated broker `balance`, and the page adopted the account with the real balance.
- Market discovery over the terminal socket (86 markets) and the server limits panel (`0.00 of 5.00` gross buy exposure used; the daily cap was 5.00 at the time and is 10.00 now).
- The one-time ticket request required `OAUTH_MAIN_DERIV_APP_ID`; the account list works without it. Treat that variable as required.

Observed on 2026-12-22 with the same **Demo** account, one complete order cycle through the server-gated terminal:

- The Auto-Trader asked for an account quote (`DIGITODD R_75 USD 1.00`), received it, and bought it: the log records `contract 24764361879` and the quote's approximate potential profit of USD 0.95 at a 51.3% break-even win rate.
- The contract settled as a win: `+USD 0.95 · Session P/L +USD 0.95 · Next stake USD 1.00` (no recovery escalation).
- The bot kept scanning afterwards and skipped contracts Deriv did not list for a market (`BOOM300N`/`BOOM1000` `DIGITDIFF`) without ordering, which is the intended behaviour.
- The ledger therefore accepted a real purchase, held the account's single blocking slot, and released it on settlement — the first end-to-end evidence for prepare → buy → settle.

What this does **not** yet prove: behaviour under a rejected buy, a lost acknowledgment, or an exhausted daily budget on a live account.

## Reloading the page

A reload closes the terminal socket, but the backend session cookie survives. The last account you connected is remembered **for that tab only** (`sessionStorage`), so after a reload the page reopens that same account automatically and says so ("Reconnected to the Demo account …"). No sign-in and no click are needed.

- Closing the tab, using **Disconnect**, or signing out forgets it, so the next page load stays disconnected. A different tab never opens a connection on its own.
- Only the account identity is stored — no token, no socket URL, no balance.
- Reopening a connection places no order and starts no bot. Manual orders still require their confirmation, and the Auto-Trader still needs its own start.
- If the account is no longer listed, or the session expired while the tab was closed, the page clears the memory and asks you to connect or sign in again rather than retrying in a loop.

## If the connection drops

An established connection that closes without your asking (a network change, the laptop sleeping, a backend deploy) is reopened automatically for the same account: up to three attempts at 2 s, 5 s and 10 s, with each step in the connection log. If all three fail, the page says so and asks you to connect again — or to sign in again if the session expired.

Recovery only reopens the connection. It never restarts a bot session and never places an order, so a dropped Auto-Trader stays stopped until you start it again. Wording to watch for in the log: `Reconnecting to Demo account … automatically — attempt 2 of 3…` and `Reconnected automatically to Demo account …`.

Anything deliberate cancels it: **Disconnect**, switching Demo/Real, signing out, a fresh connect, or leaving the page.

## Not verified

- A **Real** order. A Real account (`ROT92136506`, `USD 5.29`) connected on 2026-12-22 and was left connected; no Real order was placed.
- Failure paths against the live broker: a rejected purchase, a lost acknowledgment (which leaves the order blocking by design), and a refusal at the 10.00 daily cap.
- Multi-instance behaviour, provider log policy and load.

## Deploy checklist (in order)

1. Apply `server/sql/002-main-oauth-trading-orders.sql` to the `main_oauth` database with the migration-owner role. The service refuses to start without it.
2. Host environment: `OAUTH_MAIN_ENABLE=1`, `OAUTH_MAIN_ORIGIN`, `OAUTH_MAIN_UI_ORIGIN`, `OAUTH_MAIN_RETURN_URL`, `OAUTH_MAIN_CLIENT_ID`, `OAUTH_MAIN_DERIV_APP_ID`, `OAUTH_MAIN_DATABASE_URL`, `OAUTH_MAIN_STORAGE_KEY`, `OAUTH_MAIN_STORAGE_KEY_ID`, `OAUTH_MAIN_LISTEN=0.0.0.0`, optional `PORT`. The service refuses to start without `OAUTH_MAIN_DERIV_APP_ID`: the account list works without it, but the one-time ticket call does not, so no terminal could ever connect.
3. Deploy and wait for `Main OAuth service started with durable storage.` in the log.
4. `node scripts/check-main-oauth.cjs` — one anonymous session request plus three handshakes that must be refused with 403.
5. Sign in on the site, connect a Demo account, confirm the broker balance and the limits panel.

## Troubleshooting by log line

The backend reports one fixed stage per accepted socket: `Main OAuth terminal upgrade failed: <stage> (<tag>).`

| Line | Meaning | Action |
| --- | --- | --- |
| `startup failed during …` | The service did not start | Apply the migration, check the runtime role and key configuration |
| `bootstrap (otp)` + `upstream-http 401/403` | Deriv refused the one-time ticket | Set `OAUTH_MAIN_DERIV_APP_ID`; check the OAuth app's trade permission |
| `bootstrap (socket-url)` | The ticket URL did not match the pinned shape | Code change: inspect the returned URL shape |
| `bootstrap (selection)` | The listed account no longer matched the selection | Refresh the account list and retry |
| `upstream (open-failed)` | Deriv's trade socket never opened | Retry; check host egress and the ticket |
| `verify (timeout / unavailable)` | The balance reply was missing, late or named another account | Code change: inspect the balance framing |
| `ledger (unavailable)` | The order table could not be read | Check the database, migration and runtime role |
| `session (expired)` | The OAuth session ended mid-connect | Sign in again |
| `Main OAuth terminal socket closed: <reason>.` | An established socket ended | See the reasons below |

Closed-socket reasons: `session` (the OAuth session ended), `socket` (the browser or Deriv closed the socket — a reload looks like this), `client-rate` (the page exceeded 300 frames/minute, e.g. an aggressive scan), `buy-rate` (more than 20 buys/minute), `ledger` (an order write failed), `upstream-send` (a broker write failed), `client-frame`/`broker-frame`/`broker-protocol` (a malformed or unexpected frame), `clock` (a non-monotonic or invalid clock), `protocol` (a refused command).

## Known limitations

- The terminal reports the **commit the backend was built from** (`RENDER_GIT_COMMIT`, hex only) with every verified account, and the page prints it as `Server build <sha>` under the limits, plus a `Server build:` line in a copied session report. A stale backend deploy is therefore visible on the page instead of guessed at; a backend that reports no tag shows nothing rather than an invented one.
- The cap is **1.00 account-currency per routed order**, on both account modes. There is **no daily gross-buy cap** unless the operator sets `OAUTH_MAIN_DAILY_GROSS_CAP` (for example `10.00`, which restores a 10.00 ceiling per UTC day), in which case that amount is the per-UTC-day ceiling on both modes. Both are for orders routed through this service only. They are not net P/L and cannot see activity placed on Deriv or another device.
- The caps are fixed amounts, so on a small balance they are a large share of the account. Where one routed order is 5% or more of the last received balance, or the daily cap is 50% or more, the limits panel, the manual confirmation and the Auto-Trader start dialog add a `Small-balance warning` stating both percentages (for example, 1.00 and 10.00 against a 5.29 balance are about 18.9% and 189%, the second of which the note describes as more than the balance itself). The caps themselves are unchanged; the warning only makes their size visible.
- A quote below the Auto-Trader's minimum pauses that exact contract for 30 seconds (60 and 120 after repeats, remembered for 10 minutes per session) so the same cheap contract is not requested tick after tick; other contracts and markets stay eligible during the pause.
- The Auto-Trader reads today's remaining budget before it starts and before each quote: it refuses to start when the budget cannot cover the chosen stake, and stops with that explanation when the budget runs out mid-session, instead of ending on a server rejection.
- An ambiguous purchase (e.g. a lost buy acknowledgment) stays blocking. There is no automatic release; `server/README.md` documents the manual, confirmed SQL release. Reconnecting does not clear it.
- One terminal socket per OAuth session; the page disconnects before switching accounts.
- The Render instance is free tier: the first request after idle can take 50 s, which may exceed the client's 30 s connect timeout. Retry once before treating it as a failure.
- Real-account automation risks real funds and remains experimental.

## Order smoke test (Real, still unverified)

1. Connect the Demo account and keep it connected.
2. R-75, DIGITEVEN, stake 1, duration 5 ticks; request the quote.
3. The confirmation states the server limit and today's remaining exposure; confirm.
4. Expect the order to be accepted, `USD 1 of USD 10` gross exposure to be used, settlement to release the blocking order, and the same contract to appear in Deriv's own history.
5. Report the terminal log lines if any phase fails; a `RequestRejected` or `RiskLimitExceeded` frame names the refused phase.

## Where the code lives

- `app.js` — OAuth adapter (`connectDerivOAuth`), risk panel, local limit pre-check, manual/auto order path.
- `main-oauth-client.js` — sign-in, account list, connect/disconnect controls.
- `server/main-trading-entry.cjs` — service composition, HTTP routes, startup checks.
- `server/trading-upgrade.cjs` — `/auth/trading` gate, account verification, failure reporting.
- `server/trading-bridge.cjs` — request allowlist, quote/buy protocol, settlement.
- `server/deriv-order-store.cjs` — durable order ledger and the 1.00 per-order gate, plus the optional `OAUTH_MAIN_DAILY_GROSS_CAP` daily ceiling.
- `server/deriv-accounts.cjs` — account list, one-time ticket, socket URL validation.
- `server/sql/main-oauth-storage.sql`, `server/sql/002-main-oauth-trading-orders.sql` — schema.
- `scripts/check-main-oauth.cjs` — read-only deployment check.
- Tests: `tests/oauth-terminal-client.test.cjs`, `tests/oauth-terminal-protocol.test.cjs`, `tests/trading-upgrade.test.cjs`, `tests/trading-bridge.test.cjs`, `tests/deriv-order-store*.test.cjs`, `tests/main-trading-entry.test.cjs`, `tests/check-main-oauth.test.cjs`, `browser-tests/oauth-main-client.spec.cjs`.
