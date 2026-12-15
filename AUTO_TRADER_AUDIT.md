# Auto-Trader and application audit

## Scope and limits

This is a focused source and automated-test audit of the static application, with emphasis on the unified Auto-Trader, account order flow, broker offerings and the user's demo screenshots. The server-side OAuth and read-only bridge components were reviewed through their documentation and automated tests; they are not integrated with the production static app. This is not an independent security assessment, a complete verification of all UI paths, or a live broker certification. Tests use mocked broker data. No credentials were requested and no live order was sent.

## Findings and changes

1. **Fixed: internal same-family conflicts could be discarded.** Previously, when two strategies in one voting group disagreed, the group was discarded without recording its family. Two other groups could agree and proceed despite that conflicting group. A conflict now blocks its own family, including at the final pre-buy recheck; unrelated families remain unaffected. Mocked unit and browser tests cover both cases. Prior unified demo auto-start consent is invalidated and must be renewed.
2. **Reduced unnecessary quote attempts: unlisted types in mixed expiry listings.** The offerings check previously treated an unfamiliar expiry on any unrelated contract type as ambiguity for the requested type. It can now conservatively skip an absent tick type in a nonempty, matched, structurally valid, unfiltered listing even when an unrelated type uses an unfamiliar expiry. An unfamiliar expiry for the requested type, incomplete/empty data or missing matching request echo remains ambiguous; those cases require the existing exact-term quote fallback. This does not prove why Deriv rejected the user's contracts or guarantee other quotes will succeed.
3. **Improved rejection diagnostics.** Recent broker responses now include a fixed, sanitized description of the preceding offerings check for automated quote requests. It does not expose broker messages or credentials, prove eligibility, or change the buy path. This distinguishes an empty/incomplete listing, a missing tick type, an unclear range, and an explicit range containing the requested duration.

## Remaining material risks and limitations

- **Duration rejection not root-caused.** The user observed `TradingDurationNotAllowed` for several Boom, Crash and Jump digit quotes. The no-buy screenshot for CRASH500 did not list a DIGITDIFF tick range; it does not prove the complete broker-side cause. Empty or ambiguous responses still need a read-only proposal with exact echo before normal safeguards can allow a buy. Deriv may reject it. Duration availability can change; no other duration is substituted automatically.
- **Minimum profit is a filter, not a market offer.** The user's $1 quotes often returned approximately $0.09 potential profit for DIGITDIFF. The USD $0.50 minimum correctly blocks these quotes. It cannot create better quotes, and a $0.50 quoted profit does not guarantee settlement profit. The bot cannot promise a trade or profitability. No stake is raised automatically to meet the minimum.
- **Freshness and account-wide exposure.** The visible balance can become stale; the app requests and checks a recent balance before a buy, but browser receipt time is not proof of broker-side freshness. Local limits and Web Locks do not cover other devices or every browser. Reconciliation and account-wide risk controls are incomplete.
- **Execution ambiguity.** A missing buy response is treated as uncertain and must be checked in Deriv; do not retry blindly. Disconnect, switching accounts, stale signals and incomplete echo checks must continue to fail safely. Stopping cannot cancel an already submitted or open contract.
- **Signals are not independent predictions.** Strategy scores are historical, uncalibrated and often correlated or overlap. Two-group agreement is not proof of an edge, and price movement does not establish future outcomes. More observed data or a large score does not imply a likely profit.
- **Connection/security.** Production uses the legacy static login. OAuth/PKCE and read-only bridge code remains isolated and unmounted; deployment requires a secure backend, broker verification and independent review. Existing local tests are not a penetration test.
- **Coverage.** Successful mock tests and dependency audit do not prove live Deriv behavior, site-wide accessibility, data completeness, security or profitability. Manual real-account trading remains available; no feature was disabled by this audit.

## Verification

Run all `tests/*.test.cjs`, `node --check app.js`, `bash scripts/build-site.sh`, `npm audit`, `git diff --check`, and the Playwright CI suite. Refer to the associated pull-request checks for the final results. The screenshot's running Demo bot was not controlled by this audit. Further broker diagnosis requires a stopped, user-controlled demo session and read-only response details; it does not require sharing credentials or placing a trade.

## Later demo-only minimum change

At the user's request, the USD minimum quoted win-profit setting can be explicitly lowered to $0.09 for a newly confirmed Demo session; the default remains $0.50, and Real automation still requires at least $0.50. All automated contracts retain the USD $1 minimum stake and normal quote, agreement and buy checks. Earlier armed-demo authorizations are rejected; re-arm with the desired setting and review the risk warning. At $0.09 profit per win, recovering a $1 loss requires 12 such wins before adjustments; this is not a guarantee that quotes or settlements will have those values. Changes are mocked-test coverage, not broker verification.
