> **Current production policy:** The interface does not generate mock ticks or simulated orders. Connect Deriv for market data and account quotes. Backtesting, the trading journal, copy trading and the placeholders are unavailable in the interface. The simulator and replay code remain test-only. Market indicators and predictions are calculations, not verified forecasts; charts group ticks, not time candles. Manual account orders and the Auto-Trader's verified Demo/Real account paths are experimental and have not been independently validated against Deriv. Auto-Trader requires explicit confirmation; real-account orders risk actual funds, and local limits are not account-wide. The existing manual-token connection remains browser-direct. The separate main-site OAuth backend at `oauth.derivbot.geekyacedigitalhub.com` signs in with Deriv, lists the authorized accounts, and connects the selected Demo or Real account to this terminal while keeping the Deriv session and the one-time socket URL server-side. Routed orders are capped at 1.00 account-currency units each. There is no daily gross-buy cap unless the operator sets `OAUTH_MAIN_DAILY_GROSS_CAP` to an amount (10.00 restores the old per-UTC-day limit); the ledger still records every order before it is sent. Sign-in and a live Demo terminal connection are verified, and on 2026-12-22 one Demo order completed the full cycle through the server-gated terminal — quote, purchase (`contract 24764361879`), a +USD 0.95 settlement win and the matching session P/L. A Real account, the live failure paths (a rejected purchase, a lost acknowledgment, a refusal at the daily cap) and reconciliation against account-wide activity are not.

# DerivBot Pro X — experimental Deriv trading terminal

> **Safety review:** Experimental Auto-Trader execution is available on verified Deriv Demo and Real account connections after explicit confirmation; real-account automation risks actual funds. Manual account orders also require quote confirmation. Neither path has been independently validated against Deriv, and local bot limits only cover this browser session, not the whole account. The static manual-token connection remains browser-direct. On the OAuth path the browser never holds a Deriv token: the backend keeps the session and the one-time socket URL, and adopts the account only after a correlated broker balance response names it. Its caps are gross stake and gross buy price for orders routed through the service, so they do not limit account activity placed elsewhere, and ambiguous purchases stay blocking until reconciled. Credential sync links and follower-token entry remain disabled. See [AUDIT.md](./AUDIT.md). Revoke tokens exposed through old sync links.

## Current production scope

- The frontend is a static page served from `derivbot.geekyacedigitalhub.com`; a separate Node backend at `oauth.derivbot.geekyacedigitalhub.com` provides OAuth sign-in, the account list and the terminal socket for Demo and Real accounts. The backend enforces its limits through a durable PostgreSQL order ledger and refuses to start if that schema is missing or the runtime role's privileges differ. A reload closes the socket but keeps the session, so the same account is reopened once for that tab and no click is needed; an unexpected drop is retried up to three times for the same account without restarting any bot; **Disconnect**, signing out, or closing the tab forgets it, and a different tab never connects on its own.
- The static page runs same-origin scripts only, disallows executable inline handlers, and delegates UI actions from data attributes. Static and generated markup use stylesheet-backed classes rather than inline style attributes or direct DOM `.style` mutations. The CSP blocks style attributes with `style-src-attr 'none'` and permits only same-origin CSS plus Google Fonts; this is not a complete CSP or XSS audit.
- Market charts, digit frequencies, and prediction scores are local calculations from browser-observed data; they are not forecasts or evidence of an edge. Charts group ticks rather than displaying Deriv time candles.
- Manual account orders require a correlated Deriv quote and per-order confirmation. The experimental Auto-Trader can place subsequent Demo or Real orders automatically after explicit session confirmation; Real use can lose actual funds.
- Risk settings, order tracking, and participating-tab coordination are browser-local and incomplete. They do not enforce account-wide limits or cover other devices, origins, older clients, or direct account activity; only the OAuth backend's own 1.00 per-order cap (plus any daily cap the operator configures with OAUTH_MAIN_DAILY_GROSS_CAP) is enforced outside the browser, and only for orders it routes.
- The six core sections are Dashboard, Market Monitor, Manual Trade, Auto-Trader, Risk Manager and Connect Deriv; the analysis screens (Signals, Digit Analysis, Digit Workspace, Bot Workspace, Bot Library, Bot Builder) sit behind one **Advanced** group. Copy trading, the backtester, the trading journal, Academy and the separate AI Prediction page were removed from the client rather than hidden; simulator/replay code is test-only.

See [AUDIT.md](./AUDIT.md) for known limitations, [DEPLOY.md](./DEPLOY.md) for deployment checks, and [OAUTH_TERMINAL_HANDOVER.md](./OAUTH_TERMINAL_HANDOVER.md) for the OAuth terminal's live status, deploy checklist and troubleshooting by log line. No live Deriv or production deployment verification is implied.

> ⚠️ Trading involves risk of loss. This is a third-party tool, not affiliated with Deriv Ltd. Past performance and displayed scores do not guarantee future results. Never trade money you cannot afford to lose.

---


## Run it

The browser client has no npm runtime dependencies. For local inspection, any static server can serve the repository root:

```bash
# Python (included on most systems)
python3 -m http.server 8000
# then open http://localhost:8000

# or Node
npx serve .
```

Serving the files locally only opens the interface; it does **not** generate mock ticks, simulated quotes, or simulated orders. Connect to Deriv to receive market data and request account quotes. Without a connection, live-data and account features remain unavailable. The simulator/replay implementation is test-only and is not a production demo mode.

## Connect your Deriv account

1. Log in at [app.deriv.com](https://app.deriv.com)
2. Go to **API Token** and create a token (tick *Trade* + *Accounts read*)
3. Open the app → **Connect Deriv** → paste your App ID (default `1089`) and token → **Connect & Authorize**

Your token is kept in page memory by default. To reconnect after a refresh or unexpected disconnect, opt into “Reconnect after refresh or connection loss in this tab”; an authorized token is stored in browser session storage until disconnect or the browser ends the tab session. Browser session restore or tab duplication may preserve or copy session storage. Scripts and extensions with access to the origin can read it. Disconnect clears the token where storage is available. The app may send it to Deriv's account REST API or to its WebSocket authorization endpoint. Browser extensions and scripts running in the page can still access in-memory credentials. Previously saved `dbx_token` values are removed on initialization where browser storage is available.

The main-site **Sign in with Deriv** button targets the separate backend using Authorization Code + PKCE. The browser sends no OAuth token to Deriv APIs; after callback it verifies the backend session and lists accounts. The existing terminal adapter is not connected to this OAuth session, and the live provider flow is still being verified. The old implicit browser-token callback is scrubbed but no longer accepted. The manual API-token option remains separate and browser-direct.

## Available interface areas

- **Dashboard and Market Monitor** — observed market data and tick-grouped charts when connected to Deriv.
- **Digit Analysis and Signals** — descriptive frequencies and comparisons from observed ticks; not win rates, forecasts, or trade signals.
- **Manual Trade** — quote preview, per-order confirmation, and local tracking for supported account contracts. Verify account activity in Deriv.
- **Bot Library and Builder** — experimental strategies and configuration; some presets share logic, and unsupported modes are rejected.
- **Auto-Trader** — verified Demo and Real account sessions with explicit session confirmation. Orders after start can be automatic; a Real session risks funds.
- **Model score** — the Overview's *Model score* readout is uncalibrated Markov output over observed ticks with a browser-local evaluation log, not a verified probability. It has no dedicated page.
- **Risk Manager** — local settings; limits are not account-wide or broker-enforced.
- **Connect Deriv** — a separate browser-held manual-token path plus a server-side OAuth sign-in/account-list client. The OAuth session does not yet connect to the trading terminal; trading remains disabled on the candidate backend.

Copy trading, backtesting, the trading journal, Academy and the AI Prediction page are no longer part of the client: their views, renderers and browser specs were deleted. A few historical names remain in the data model for compatibility; they do not imply a supported product feature.

## Files

```
index.html                 — app shell, views and declarative data-csp-* UI actions
oauth-return-bootstrap.js — synchronous same-origin cleanup for legacy callback credentials
main-oauth-client.js      — main-site server OAuth start, callback/session check, and account list
oauth-main-client.js      — isolated, explicit demo-only staging OAuth test client
app.js                    — delegated UI actions, browser-side manual-token Deriv client, indicators,
                            experimental account Auto-Trader, prediction and local risk controls
style.css                 — dark trading-terminal theme
scripts/build-site.sh     — produces the versioned static files in dist/
```

## Deploy

**Render:** See [DEPLOY.md](./DEPLOY.md). The Blueprint (`render.yaml`) builds the static site with `bash scripts/build-site.sh`; check the Render dashboard for current plan, domain, TLS, revision, and response-header status.

Alternatives: GitHub Pages (Settings → Pages → deploy from branch), Netlify, Vercel, or Cloudflare Pages. Build with `bash scripts/build-site.sh` and publish all six files from `dist/`, including the versioned OAuth clients.

## Deriv API notes

- Endpoint: `wss://ws.derivws.com/websockets/v3?app_id=1089`
- Public app_id `1089` works for the live feed; create your own app at [api.deriv.com](https://api.deriv.com) for production.
- Supported calls: `ticks` (subscribe), `active_symbols`, `authorize`, `proposal`, `buy`, `portfolio`.

## Tests

Run all local Node suites with `for f in tests/*.test.cjs; do node "$f" || exit 1; done`. Strict-CSP regression checks cover the external callback bootstrap, absence of executable inline handlers and style attributes, delegated action allowlisting, stylesheet-backed dynamic presentation, the static build and the deployed-header validator. These suites are mostly mocked; PostgreSQL integration tests require a dedicated test database and self-skip without one. Browser specs are in `browser-tests/` and require an installed Playwright browser. No local suite connects to Deriv or certifies browser UI behavior, live response headers, account trading or account-wide risk controls.

## Strategy and replay notes

The algorithms below are experimental. Simulator/replay code and results are not exposed as a production backtester and do not validate the account Auto-Trader's predictive value.

MACD crossover, Bollinger squeeze, cold-digit Differs, Over 1/Under 8 and parity-streak reversal use distinct experimental decision rules. The builder applies its RSI, Martingale and three-loss-stop blocks in simulation and replay. Presets that share a scan are labeled; unfinished strategies cannot silently execute another strategy. Scores and simulated payouts are not evidence of profitability. The browser app also supports experimental Auto-Trader sessions on verified Deriv Demo and Real connections after explicit confirmation; a Real session can place funded orders. Neither account flow has been independently validated against Deriv, and browser-local limits are not account-wide protection.

Fibonacci, Oscar-style cycle and three-win Paroli sizing are available in the simulator and replay. Each uses the frequency-scan entry signal; the sizing policies do not guarantee recovery. Replay shows the first 30 simulated trades and why it stopped. An optional chronological comparison independently replays each half with its own 100-tick warm-up and fresh balance; it does not tune parameters or prove an edge.

The experimental Digit Transition Ensemble blends recent digit parity with transitions and uses RSI as a filter. One-Tick Momentum uses one-tick simulated contracts and defaults to the Volatility 100 (1s) symbol. Replay respects each strategy’s duration. The local mock feed is not a real-time 1-second feed, model scores are not calibrated probabilities, and neither strategy has been validated for trading.

## Prediction evaluation

The experimental digit model logs at most one prediction per observed symbol tick and resolves it on the next accepted tick for that symbol. Pending predictions expire across feed changes or reloads. The evaluation view separates simulated and Deriv data and reports hit rate and multiclass Brier score for up to 200 recent log entries. Scores are uncalibrated model outputs, not guarantees; live tick ordering has not been integration-tested.

The experimental multi-market scanner compares observed Over 1 and Under 8 frequencies across the simulator’s markets. Replay requires aligned mock buffers and does not support multi-market live-feed history. Frequency rankings do not account for contract prices and are not evidence of an edge.

The Half-Kelly Simulator uses half of the Kelly fraction from an uncalibrated historical strategy score and the simulator’s fixed hypothetical payout. The base stake is a cap and other simulation guards still apply. It is not based on Deriv quotes, does not establish a positive expected return, and is not suitable for account trading.

## Experimental Deriv Auto-Trader

Connect a verified Deriv Demo or Real account, select a supported strategy and explicitly confirm the session. The browser then requests fresh Deriv quotes and can submit buys automatically; the manual per-order confirmation is not repeated for each bot trade. Real sessions can lose actual funds. The bot waits for locally tracked contracts to settle before considering another order, but Stop cannot cancel a submitted or open contract. Session limits and same-origin tab coordination are browser-local; they do not cover other devices, direct Deriv activity or account-wide exposure. This Render Static Site has no server-side order lock or risk enforcement. Multi-market and half-Kelly modes are simulator-only. Mocked tests cover the client-side lifecycle, but neither Demo nor Real execution has been independently validated against Deriv. Check the official account history.

Bot settings can be exported and imported as JSON on the Connect page. The export deliberately excludes token and order fields; review configuration names and contents before sharing. Old credential-bearing sync links should be treated as compromised.

### Public Deriv connectivity smoke test

With Node.js 22 or later and network access to Deriv, run `node scripts/check-deriv-public.cjs`. Set `DERIV_APP_ID` and optionally `DERIV_SYMBOL` as environment variables if needed. The test subscribes to one public tick, reports its quote and precision metadata, and sends no credentials or orders. It does **not** test authorization, buying, settlement, or the app's full integration. The sandbox used for development could not connect to Deriv, so a successful live run remains outstanding.

When connected, the app requests Deriv’s active-symbol list and lists supported symbol codes returned by the service and subscribes to additional markets when selected. Charts group observed live ticks and are not Deriv time-based candle charts. Signals are local calculations, not official Deriv signals. A failed discovery blocks account quotes and can be retried by reconnecting. Subscription failures remove the affected market for that session; reconnect to retry. API behavior still requires live verification.

The next-digit model uses a smoothed recent-frequency prior and past observed transitions. Its score is an uncalibrated model estimate, not a Deriv quote or reliable probability. The evaluation separates model versions and compares Brier score with a uniform baseline; small samples are unreliable and past results do not establish future performance.

Manual Trade offers a **Preview quote without buying** action. It sends a read-only Deriv proposal for the selected contract, shows its returned pricing and conditional economics, and expires the display after 15 seconds or a context change. It never sends a buy or authorizes a later purchase; the normal trade button obtains a separate quote and requires confirmation. The preview is blocked during automation, monitoring, armed auto-start or pending/uncertain orders; it does not check account-wide exposure or guarantee the later price. Mocked tests only; live behavior is unverified.

Manual Trade also keeps the last 10 validated read-only previews as timestamped, in-memory quote snapshots for comparison. They are separate requests at different times, are not current or tradable quotes, and are cleared on disconnect or account/currency changes. Conditional net is not actual P/L; no proposal IDs, credentials or buy authorizations are saved.

Manual quote review shows the returned ask and payout, approximate net at that payout, full-loss amount and the approximate break-even win rate (ask divided by payout). The rate assumes a full loss or the quoted payout and excludes refunds, early sales and adjustments. It is not a prediction, actual settlement or guarantee, and the quote can expire.

Manual account orders recheck the current local balance, stake cap, account, account mode and market after quote confirmation; quotes held longer than 30 seconds or affected by a backward clock change require a new request. Duplicate quote responses cannot create a second confirmation for the same order. These browser-side checks do not account for activity on other devices and cannot guarantee loss protection.

The manual trade page can request a read-only snapshot of Deriv open positions. It is not a live subscription, complete account history or settlement reconciliation; refresh it and verify in Deriv. An empty snapshot never clears an uncertain-buy warning.

Auto-Trader session statistics use settlements received in the tab and may be incomplete. Win rate includes zero-P/L settlements, which are counted separately; implied return sums stake plus reported profit, floored at zero per contract, not authoritative broker-reported payouts. Profit factor uses reported positive and negative P/L. A minimum quoted win profit can reject small-payout quotes; it does not establish an edge or cap losses. Some presets share strategies; the simulator-only Kelly and multi-market presets cannot run in real-data mode. Bot execution and profitability remain unverified against Deriv.

Bot strategy fixtures test preset wiring and deterministic signal behavior; they do not establish profitability. Direction scores include flat observed ticks and are not five-tick win-rate estimates. Builder flows require exactly one buy action.

The trade screen can request read-only pages of up to 100 account transactions each and show matches to locally tracked contract IDs. It does not reconcile settlements or clear uncertain orders; check full history in Deriv. Auto-Trader session statistics include average win, loss and result per locally tracked settlement, not a future-return prediction.

Statement pages share an end-time cutoff, but offsets may still shift as account history changes. Corrupted local order or contract records raise a warning and block new orders until verified and acknowledged.

Demo Over/Under Sniper has an opt-in quote search for a user-set positive minimum potential profit. It checks up to 18 candidates meeting the strategy score filter, in observed-frequency order and may buy the first quote meeting the minimum; it stops if none qualifies. Observed scores are not forecasts, and this does not establish that expected returns or win rates improve. A six-candidate search was tried on a demo account; the expanded search has not been verified live. Searches may stop on errors, stale data or after 10 seconds. Demo quote and search ages are checked again before a buy, including after cross-tab coordination; missing or backwards browser timestamps are rejected.

An opt-in automatic demo start can arm the current settings for one session in the current tab, for up to eight hours. It waits for the matching demo account and verified live ticks; consent is consumed before starting. It does not automatically start a second session after a stop or disconnect. Tab duplication/session restoration can copy sessionStorage, so avoid duplicating an armed tab. The tab must remain open, controls are local and broker integration remains experimental.

The Auto-Trader session timer stops automation when an observed browser clock value moves backwards or is invalid, or when the configured timer expires. It cannot detect a clock change that reverses between checks, and browser suspension may delay checks. Stopping cannot cancel an already submitted or open contract.

Duplicate start requests are rejected while a session is running, preserving its counters and limits. Stop or cancel invalidates a pending start/arm confirmation in this tab; account, market and risk conditions are checked again after confirmation. These are browser-local safeguards and cannot control other tabs or devices.

Auto-Trader lists locally tracked contracts for the most recent account session in this tab and can export them as CSV. It requires the same connected Demo or Real account and currency, includes contract IDs (sensitive when sharing), and shows P/L only after a valid received settlement update. Records can be incomplete, pruned or uncertain and are not a broker statement; reset counters may differ. The current-session view cannot recover its session ID after a reload. **Previous local sessions** can explicitly list up to 20 groups of records loaded in this tab for the connected account and currency, ordered by latest local purchase time; selection and export are read-only, may omit deleted or pruned records, and do not restore automation or send orders. If statement pages are explicitly loaded in Manual Trade, the selected group also compares its contract IDs and local amounts with up to five contiguous loaded pages; it sends no request and never changes records or clears warnings. Missing entries and matches do not prove completeness or settlement, pages can shift, and missing sell references cannot prove linkage. The selected group summarizes positive, negative and zero locally reported settlement P/L and an approximate sum; it excludes open records, is not complete account P/L and is not a forecast. Verify account history in Deriv.

Expanded quote-search behavior invalidates any previously armed demo auto-start consent; arm again after reviewing the new limit.

The Auto-Trader page also offers a read-only monitor for Over/Under Sniper and Even/Odd Hunter. It requests actual quotes without buying, then records the fifth browser-observed tick and whether that digit met the selected contract condition. These are not actual contract settlements, P/L or evidence of profitability. Only quotes passing the chosen minimum are recorded, so results are selected rather than a complete market sample. Over/Under quote search must be off when monitoring Even/Odd. The CSV outcome column is named Condition met (not settlement), replacing the earlier Barrier condition met (not settlement). Keep the tab open; export its at-most-100 observations before refresh. Monitor and trading are mutually exclusive in the same tab, not across other tabs or devices. Live monitor operation remains unverified.

On reconnect, the app checks up to 25 locally tracked open contracts with correlated Deriv status requests; the trade screen can retry. A valid sold response can update that local record, but this is not complete history reconciliation and does not clear uncertain orders. Errors, timeouts, or missing data require verification in Deriv. Live reconnect recovery remains unverified.

Recent transaction pages include a read-only comparison of complete, unique buy/sell pairs with locally tracked stake and P/L. Differences and missing pairs require checking Deriv; the comparison cannot reconcile transactions across pages or account-wide activity, and never clears uncertain orders.

Statement cross-checks flag duplicate local contract records and reject conflicting or invalid sell references when supplied; an absent reference alone does not establish that a pair is linked. This remains a limited, read-only comparison.

A broker error received after a buy was sent is treated as an uncertain purchase, even if it may be a rejection. Verify the authoritative Deriv history and open positions before acknowledging the warning; a delayed buy response is not used to clear it. No buy is sent for proposal errors. Portfolio and statement failures now show a safe request number and, for a short allowlist, a broker error code; raw broker messages are not displayed there. This diagnostic has only mocked coverage, not live verification.

Direct Auto-Trader starts for verified Demo or Real accounts, and armed Demo starts, validate a maximum of 100 trades. A direct start confirms the account mode, strategy, trade settings and risk settings, then freezes the trading controls and drawdown-guard choice for that session; later edits to those controls apply to a new session. Saved Risk Manager limits can still change while the bot is running. These are browser-local controls, not account-wide safeguards. Mocked tests cover settings changes during confirmation; live behavior remains unverified.

Account quote confirmations, balances, statement amounts, local contract P/L and read-only quote displays no longer round every amount to two decimals; small parsed amounts remain visible. Calculated bot aggregates are labeled approximate. Minimum-profit and statement comparisons use a scale-aware floating-point allowance instead of fixed absolute currency thresholds, while account stake caps use strict comparisons. JavaScript number precision and broker amount schemas still require review; verify authoritative amounts in Deriv. Tests use mocked responses, not live cryptocurrency trades.

With reconnect enabled, the app makes up to three retry cycles after an unexpected disconnect, with increasing delays, and binds the retry to the same account, currency and demo/real mode. A reconnect does not restart the bot or monitor, replay a purchase, or clear an uncertain order; a pending automatic demo start is cancelled. Explicit disconnect, disabling the option or changing account mode cancels retries. Browser suspension, network failures or storage failure can prevent recovery; check Deriv. Mocked tests pass, but live reconnect behavior remains unverified.

On browsers supporting Web Locks, participating tabs on the same origin coordinate account buy submission: a tab holds an exclusive lock until the buy response or failure, and checks shared local tracking before buying. An in-flight buy warning cannot be acknowledged in the same tab, and another participating tab cannot acknowledge it while the lock is held. If Web Locks is unavailable, account trading remains available with a warning. The app re-reads local tracking before buying or acknowledging a warning, but this is not atomic and simultaneous tabs can still race; avoid other tabs. Coordination cannot cover other devices, older app versions, other origins, all storage races or activity directly in Deriv. It is not account-wide reconciliation. Mocked tests cover competing tabs; actual browser and broker behavior remain unverified.

On browsers with Web Locks, participating tabs now also serialize tracked settlement writes with buy submissions and merge the latest stored contract list, rather than replacing it with a stale tab snapshot. If coordination times out, the account changes, stored records conflict, or storage fails, verify the contract in Deriv and retry the tracked-contract check. This remains partial same-origin coordination; browsers without Web Locks, older app versions, storage resets and other devices remain outside it. Mocked tests do not establish live integration.

The Portfolio panel offers a read-only **Refresh balance** request and shows when the browser last received a valid account balance. Missing or malformed amounts are not interpreted as zero; account/currency mismatches and late refresh replies are ignored. A balance update received after a refresh request is not overwritten by that request's later reply. Missing account currency is no longer assumed to be USD. The timestamp is browser receipt time, not proof of broker freshness; trading limits still use the last known balance and are not account-wide. Mocked tests cover both connection paths; live refresh/schema behavior remains unverified.

Before submitting an account buy, the app requires a valid balance received in this browser within 30 seconds. If older, it requests a read-only balance and waits; errors, timeouts, account changes, a lower balance or an expired quote prevent the buy. The same check runs again after cross-tab lock acquisition. Bot stops cancel a pending balance check. The time is based on browser receipt and is not proof of an atomic broker balance or account-wide exposure; other devices can change it immediately. Mocked tests pass; current broker behavior is unverified.

Market freshness uses the browser's tick receipt time: after 10 seconds without a tick (or a backwards clock change), the scanner excludes that symbol, pending predictions expire, and the account Auto-Trader and read-only monitor stop for that market. On the next tick, retained tick and chart buffers for that symbol are restarted rather than joined across the gap. Historical values are labelled stale; browser timers can be delayed in background tabs. Receipt time does not establish that broker data is current, and open contracts remain open when automation stops. Live integration of these checks has not been verified.

The manual trade form supports requests for the listed tick-based digit and Rise/Fall types, subject to Deriv's market availability and quote validation. Multiplier options are marked unsupported: this form does not implement their contract-specific configuration or lifecycle. Other account trading remains available. No live multiplier testing has been performed.

The Render Blueprint builds a minimal `dist/` website using `bash scripts/build-site.sh`; manually configured Render services must use that build command and output directory. CI runs the Node mocked suites and checks the static build, not live trading or browser accessibility. When storage is blocked, the app can still initialize, but damaged or unavailable order tracking remains a safety warning and account-order safeguards must not be treated as resolved. Dashboard balance freshness describes browser receipt, not an authoritative account-wide snapshot.

The Auto-Trader shows persistent start errors and its latest running or stopped status. Armed Demo auto-start identifies common blockers such as missing precision, insufficient ticks, account mismatch or an open local contract. A direct start or Demo arm is explicit consent; it does not guarantee an order, a qualifying quote, uninterrupted data or profit. A stopped session never automatically restarts, and browser receipt time cannot prove feed completeness. Status messages are browser-local and do not replace Deriv's account history.

Two independent pages are available from the workspace navigation. Digit Workspace displays recent browser-observed digit frequencies over three configurable, overlapping windows of 25–500 ticks, a frequency field, transition counts and tie-aware agreement; it clears on stale/disconnected data and never places trades. Bot Workspace prepares supported strategies or a shared visual builder flow for review in Auto-Trader; preparation sends no order and does not start automation. Custom flows require a direct, explicitly confirmed Auto-Trader start; armed Demo auto-start does not support them. These are original tools inspired by other sites, not connections or integrations with them. The tools use Deriv data received by this browser, which may be incomplete; observed frequencies are not forecasts and trading may lose money.

Bot Workspace includes a read-only preparation check showing the current Auto-Trader limits, recovery and guard that will carry over, and common blockers such as stale balance, missing ticks or locally tracked contracts. Preparing a strategy turns quote search off; review all controls in Auto-Trader before starting. This check does not obtain a quote, prove that an order can be placed, verify account-wide exposure, or establish profitability. Checks and status may change before confirmation.

Bot Library’s read-only saved-flow review shows each draft’s market, base stake, ordered blocks and static flow warnings; it does not request quotes or assess performance. Market availability is checked only when a current market list is available.

Bot Library and Bot Builder prepare configurations for review in Auto-Trader; they do not start trading. Preparation is blocked while a bot is running or demo auto-start is armed, and replacing a different builder flow requires confirmation. Custom flows need exactly one action and a valid stake and market. Quote search is turned off during preparation; review the remaining session settings before starting.

The original visual builder uses the same validation and storage checks as Bot Workspace when saving a flow. Saving incomplete flows is allowed for later editing; the flow checks are not a trading guarantee.

If another tab changes saved bots, use **Refresh saved bots** in Bot Library to reload supported settings without reloading the page. Refresh reads only local bot settings and does not replace the current visual flow, modify saved data, disconnect the account or start/stop automation. It cannot repair unreadable data; restore a backup through the import control instead.

Named custom flows can be saved locally to Bot Library and reopened with **Edit flow**, or deleted after confirmation. Saving creates a new copy rather than overwriting a flow; market, stake and blocks are saved, but Auto-Trader limits are not. Export bot settings to back up drafts. Loading replaces the shared builder flow only after confirmation and does not start a bot or place an order. Storage is browser-local. Where Web Locks are available, participating tabs serialize bot sces, extensions and older app versions do not participate. Avoid editing settings in multiple tabs and export backups.

Bot Workspace also counts how many recent browser-observed ticks match the flow’s simple digit conditions, using a selectable 25–500 tick window and reporting partial windows. It requires a fresh Deriv feed and verified precision. RSI and streak filters, action timing, quotes and settlement are not evaluated; counts are not signals, win rates or predictions.

The Bot Workspace flow check lists digits satisfying the simple digit conditions, flags contradictory conditions and missing/multiple actions, and warns about unconditional entries and Martingale. RSI and streak remain additional runtime conditions; the check does not simulate execution, validate quotes or measure profitability. The same visual flow is shared with Bot Builder.

Digit Workspace can export a CSV snapshot of frequency counts for all three windows and transition counts for window 3. Each row identifies the requested and observed sample sizes, snapshot time and last tick's browser receipt time. The windows overlap; the file is not raw tick history, broker settlement, trade P/L or evidence of an edge. Export requires a recent Deriv tick and verified digit precision and contains no account or token fields.

Bot Workspace includes a read-only Over/Under pair quote check. It requests two independent Deriv proposals and displays approximate conditional net amounts using their returned asks and payouts, assuming both legs settle on the same digit. It never buys either leg. Different entry/expiry ticks, quote expiry, refunds, adjustments or failed execution can change actual outcomes; both legs may lose. Quotes are invalidated after 10 seconds or on a context/feed change. Broker pricing and live behavior have not been verified for this feature.

Digit Workspace has an opt-in, read-only recorder for up to 1,000 accepted ticks on the selected market. It records browser receipt time, supplied broker epoch when present, parsed JavaScript-number quote, the verified pip size and the derived digit. Stop and export before refresh; data exists only in this tab's memory and must be cleared before starting another recording. Recording stops on a feed gap, clock reversal, precision change, disconnect or cap. It is not a complete broker feed, a decimal-exact archive, contract history, settlement or P/L: epochs may be absent or duplicated, ticks can be missed, and browser timers can be delayed. It does not request quotes or place orders. Live integration remains unverified.

Manual Trade compares the latest available open-position snapshot against local open contract IDs. It identifies IDs present in both, only the snapshot or only local tracking; missing/duplicate/unsafe IDs, damaged local tracking and account/currency inconsistencies make the comparison incomplete. The browser receipt time is displayed and the snapshot can become outdated. Missing broker currency is flagged. This read-only comparison never changes contracts, resolves an unknown purchase, proves settlement, or establishes complete account exposure; verify in Deriv. Mocked tests do not validate the live response format.

Recent account statement comparison can include up to five adjacent pages explicitly loaded with the Newer/Older controls. Manual Trade also offers an all-history scan: it sequentially requests read-only statement pages, shows and exports buy/sell transactions, supports stop/resume, and stores results only in the current tab. The scan is bounded to 1,000 pages / 100,000 statement records; it stops if page transaction IDs repeat, and the UI reports partial results when it cannot reach the available end. A scan reaching a short/empty page only means Deriv returned no next page for that snapshot; broker retention and lifetime completeness are not verified. Account invalidation clears the scan. These pages can shift between requests, and matching local contract IDs do not prove complete history, transaction linkage or settlement. Nothing in the statement view changes the local ledger or resolves an unknown purchase; live Deriv compatibility remains unverified.

The read-only quote monitor shows the fraction of recorded fifth-tick conditions met and the range of individual quoted break-even rates (ask divided by payout), assuming full stake loss or the quoted payout and excluding refunds or adjustments. Different quotes do not share a single pooled break-even threshold. Skipped quotes are excluded; browser ticks are not contract settlements, realized P/L, or proof of profitability. The CSV appends the individual calculated threshold. Observation deadlines and backwards-clock changes are checked even when browser timers are delayed; live integration remains unverified.

After a tick recording stops, Digit Workspace can compare its first and second chronological halves when at least 40 accepted ticks were recorded. It shows counts, percentages, tied leaders and total-variation distance (half the sum of absolute differences in digit frequencies). The halves are not assumed independent; this describes only the retained browser observations, not contract settlement, an out-of-sample trading strategy test or expected profitability.

In real-data mode, simulator-only bot presets and the simulator-only multi-market strategy are not offered in the trading controls. Other bot strategies are experimental and their scores are not validated probabilities. Markets discovered by Deriv that have not yet been subscribed can be selected in Market Monitor to request ticks; an available market is not necessarily available for every contract type.

Market-card, header and ticker percentage changes compare the latest accepted browser tick with the tick ten observations earlier (eleven prices), not a daily or time-based return. They remain unavailable until enough prices arrive; displayed percentages are rounded, and interrupted feeds can leave incomplete observations.

For digit-based views and account Auto-Trading, incoming tick quotes are checked against the supplied (or previously verified) precision and safe numeric scaling. An invalid or unrepresentable tick clears the affected observation buffer and stops the local account bot, monitor and recorder for that market; an already submitted contract may still settle. The check cannot recover decimal information lost before or during JavaScript JSON parsing and does not prove feed completeness or broker settlement.

Real-data tick messages must match an active subscription request; later updates can also use a previously bound subscription ID. Conflicting request IDs, symbols, echoed requests or subscription IDs are ignored. A connection warning is logged when a tick cannot be correlated. This is a conservative client check, not proof of stream completeness; compatibility with all live Deriv response variants remains to be verified.

Connect Deriv shows in-memory tick diagnostic counts for the current connection. The counts categorize ignored messages without displaying account, request or subscription IDs or tokens; they reset on disconnect and do not establish feed completeness.

Market indicators are approximate in-browser calculations on observed ticks; RSI uses simple-window averages, while ATR and stochastic use tick-grouped candles rather than time candles. They are not broker-published indicators or forecasts. Values remain historical when the selected tick feed is stale.

The observed-frequency scanner selects the highest historical condition for each market; comparisons across contract types can use different denominators. Rise/fall cards show non-flat movements and the number of unchanged moves excluded. They are not win probabilities. Digit transition rows show their own sample counts and display a dash when no transition was observed.

Saved custom flows retain a syntactically valid market code even before that market is discovered. Handoffs require the market to be available; invalid stakes or unsupported block lists are not replaced with runnable defaults. Damaged flows may need to be recreated. A market that was already overwritten by an older version cannot be recovered automatically; review saved flows and backups before running them.

The original Bot Builder's pseudocode is a draft summary: conditions are combined, custom Over/Under actions use barrier 5, and custom account proposals use five ticks. Evaluation occurs only when the bot's eligibility, score and risk checks allow it, not on every tick. The builder checks describe the flow; they do not start trading or establish an edge.

Loading a saved flow after a confirmation rechecks the in-tab draft, saved flow, account, selected market and relevant handoff controls. If they change while the confirmation is open, the handoff is cancelled. This does not lock settings in other tabs or devices; review the final Auto-Trader settings before starting.

If a buy acknowledgement lacks a safely representable contract ID or reuses an ID already tracked for the account, the app preserves the prior record and retains the uncertain-order warning. Check the authoritative account history and open positions in Deriv before clearing that warning; the app cannot determine from the acknowledgement whether the purchase executed.

If an accepted market stream supplies a broker timestamp older than the preceding timestamp for that market, the app discards that observation, clears the affected local tick window and stops the account Auto-Trader, monitor and recorder. Existing contracts can still settle. Equal or absent timestamps are not deduplicated: they may represent distinct ticks, so feed completeness and uniqueness are not guaranteed. Live Deriv compatibility remains to be verified.

For a locally tracked contract, optional currency, contract type and underlying symbol in a Deriv contract update must agree with the local record before the app records settlement. A mismatch leaves the local record open for verification in Deriv. Missing optional fields are not proof of a match; this is not complete account reconciliation.

Armed demo auto-start consent now includes the session risk settings shown in its confirmation. If those settings differ when the session is ready to start (including after a reload), consent is cancelled. Older armed consents did not include those settings and will not start; review the settings and arm again if desired. Stop a running bot and cancel armed auto-start before saving different risk settings. This is local to the tab and does not enforce account-wide limits; already submitted contracts can still settle.

In custom flows, the streak filter means the same final digit on at least three consecutive browser-observed ticks; it is not a trade win/loss streak. The RSI filter uses a simple 14-price-change average and passes strictly below 30 or above 70; either extreme allows the selected action. The flow check does not evaluate those filters or prove a profitable strategy.

Quote responses are correlated to their request. When a response includes echoed request fields, conflicting contract terms cause the quote to be rejected before display, monitoring or purchase. For compatibility, a response with no echo is still accepted if the other checks pass; correlation and matching echoes do not independently prove the broker's contract terms. Live response variants still need verification.

Balance subscription updates are accepted only when correlated to this connection's subscription request or its bound subscription ID; unrelated or conflicting updates are ignored. The explicit balance refresh uses its own request ID. If a Deriv endpoint sends incompatible subscription messages, the displayed balance may become stale: use Refresh balance and check Deriv. Actual live response variants remain unverified.

The discovered market list excludes entries explicitly marked closed or suspended, invalid status flags, and conflicting duplicate or symbol fields. Older response variants that omit status flags are still accepted; being listed does not guarantee a market is open or that a particular contract can be quoted. Market status can change between discovery and an order. Live compatibility with Deriv response variants remains unverified.

When discovery or a subscription error removes a selected market, trading and builder selectors no longer substitute the first listed market. Choose a new available market explicitly before preparing or starting a bot; manual quote requests remain blocked until the global selection is available. Existing saved flows are not changed. A market listing still does not guarantee a contract quote.

Connection, order and monitor diagnostics do not display raw broker error messages or WebSocket close reasons, which could contain sensitive values. A small set of recognized error codes may be shown; other codes are reported as unclassified. Check Deriv for details and never share tokens or authorization URLs when reporting a problem.

The manual connection form accepts bounded alphanumeric Deriv App IDs for REST requests; legacy WebSocket IDs have stricter numeric rules. This is separate from the OAuth client ID. The main-site OAuth client uses Authorization Code + PKCE with the `trade` scope at `https://auth.deriv.com/oauth2/auth`, and exchanges the code server-side at `https://auth.deriv.com/oauth2/token`. Register the exact backend callback `https://oauth.derivbot.geekyacedigitalhub.com/auth/callback` in the Deriv OAuth app. The server keeps OAuth credentials and gives the browser only an HttpOnly session cookie and account list. The live provider flow is still being verified, and the OAuth session does not connect to the trading terminal. Do not enable the candidate trading WebSocket until its risk controls and order recovery are complete. The old browser-token OAuth return is scrubbed but never used to authorize the app. See [AUDIT.md](./AUDIT.md) and the [Deriv OAuth documentation](https://developers.deriv.com/docs/intro/oauth/).

If market discovery fails, returns no usable markets or times out after 15 seconds, account quote requests remain blocked. The Connect Deriv page can retry the unavailable market list without disconnecting the account; stop automation and monitoring, cancel armed auto-start and finish pending orders first. Late responses and timers from an earlier attempt are ignored. A successfully loaded list is not refreshed by this button; reconnect to request a fresh list. Live Deriv behavior remains unverified.

If a tick includes a malformed broker epoch, the affected observation history is reset and the dependent account Auto-Trader, monitor and recorder stop. An absent epoch remains accepted for compatibility; equal timestamps can represent separate ticks. Browser receipt-time freshness and broker timestamps cannot establish feed completeness or prove that a tick is current at the broker.

Observed Frequencies can prepare a read-only one-tick quote from a displayed condition. The app rechecks the current condition and market freshness before copying the market and contract to Manual Trade, retains the entered stake, and requests a preview. Conditions, prices and terms can change immediately; the past frequency is not a contract win rate, and rise/fall counts exclude unchanged ticks. The preview does not buy or lock a quote: a separate fresh quote and explicit confirmation are required. Availability and live behavior depend on Deriv and have not been verified here.

Manual trade confirmation shows the last browser-received market tick updating while the dialog is open (or labels it stale/unavailable), separately from the quoted contract cost and payout. Confirming does not automatically cancel just because the displayed market price changes. A separate broker quote is subject to expiry and rechecked account/risk safeguards; the broker may reject it. Browser ticks may be delayed or incomplete, and the eventual entry or execution price is not guaranteed. Where the live dialog is unsupported, a standard confirmation warns that live price updates are unavailable. No purchase is sent without confirmation.

When a matching one-tick contract is prepared from Observed Frequencies, manual confirmation also displays the prepared condition beside the currently observed condition, its sample and frequency. Changes or unavailable observations are labelled; the chosen contract is not silently changed and a changing condition does not automatically cancel the purchase. This is a description of recent browser observations, not a prediction or guarantee of a winning trade.
 the purchase. This is a description of recent browser observations, not a prediction or guarantee of a winning trade.
