# Real-account readiness review

> **Status since this audit (2026-12-22).** The OAuth terminal path now provides server-side enforcement of 1.00 per order and, when the operator sets it, 10.00 gross buy exposure per UTC day for orders routed through it, and a Demo account connection is verified end to end. The funded-account conclusions below are unchanged: the caps are gross exposure for routed orders only, they cannot see activity elsewhere on the account, an unresolved purchase blocks further buys until reconciled, and no Real-account order has been verified. Current state: `AUDIT.md` (audit addendum) and `OAUTH_TERMINAL_HANDOVER.md`.

## Conclusion

**Not certified safe for funded trading.** This review covers the repository's static site, account and order code, Auto-Trader, feed safeguards, storage, deployment configuration and automated tests. It is a risk-focused source review, not a formal security audit, exhaustive review of every possible path, live broker certification, or evidence of strategy profitability. No credentials were accessed and no live trades or account switches were performed during this review.

## Finding fixed

The final account-buy checks previously ran before the synchronous write-ahead tracking write and interface work. If the browser or storage stalled at that point, an old decision could be used after the earlier checks. The buy path now rechecks account/session identity, time, market freshness, signal, risk and balance after the marker is written and immediately before sending. Manual purchases also recheck quote age and the applicable stake/balance settings. A marker is cleared for a pre-send failure only when its ownership still matches; otherwise uncertainty is retained. A buy that was already sent still retains the uncertain-order protection on errors. No check can eliminate a device or network interruption between instructions or establish whether an ambiguous broker-side purchase occurred.

Tests use fake sockets and include delayed storage, a changed marker, an expired manual quote, a changed signal and a successful mocked Real order/settlement. They do not exercise an actual Deriv account.

## Significant remaining risks

1. **Feed gaps are not fixed at their source.** The available evidence showed delayed browser callbacks, but does not identify whether the browser, device, network or another cause is responsible. Real automation stops when a timer delay above ten seconds is detected; detection requires the browser to resume, may be unavailable, and cannot cancel a submitted contract. Keep verifying open or uncertain orders in Deriv.
2. **Loss limits are local to a browser session.** Starting a new session resets local counters. Other devices, direct Deriv trades, other app versions, storage loss and incomplete broker history can be outside the limits. The Real $1 exception can exceed the saved percentage limit after explicit Real-session confirmation; one full loss is about 19% of a $5.29 balance. Stop-loss controls cannot guarantee the maximum actual loss.
3. **Cross-device duplicate prevention and reconciliation are incomplete.** Web Locks coordinate participating same-origin tabs when supported; they do not protect other devices, old app versions or all storage failures. A locally empty list is not proof that there are no positions. Unknown buy outcomes need manual verification in Deriv before acknowledgement.
4. **Broker integration is not exhaustively validated.** VM and browser mocks cannot establish live broker schemas, latency, partial failures, authorization and settlement behavior. One observed Real win confirms only that particular recorded path. No profitable performance or future win rate is demonstrated.
5. **Credential security needs independent review.** The current static site uses browser-held tokens and optional tab storage; scripts or extensions with access to the origin can access browser-held credentials. The separate server OAuth/read-only code is not the deployed trading backend. A comprehensive CSP, deployment/logging review and independent security review remain outstanding.
6. **Numerical and market limitations remain.** JavaScript amounts are floating point, receipt time does not prove complete broker feed delivery, strategy scores are not calibrated probabilities, and cooldowns can miss improved quotes. Quotes and open contracts can change or expire independently of the UI.
7. **Accessibility, mobile behavior and browser/device coverage are not exhaustive.** The Playwright tests cover selected Chromium workflows, not all browsers, devices, assistive technologies or real-world network conditions.

## Verification performed

- Installed dependencies from the lockfile and ran Node syntax checks on the app and server entry points.
- Ran every `tests/*.test.cjs` suite locally, including order, fake Real and Demo bot, feed, recovery, connection, storage, OAuth and cross-tab mock tests.
- Built the static site with `scripts/build-site.sh`; `npm audit` reported zero known vulnerabilities for the installed dependency tree.
- Local browser test discovery found 41 Playwright tests. Chromium execution is performed by the repository CI; mocks do not validate Deriv. See the PR checks for the actual CI result.

## Before any further funded trading

Check Deriv directly for pending or open positions and unresolved purchases, review the currently deployed version and the selected account, and consider whether the stake and potential loss are acceptable. A read-only/demo validation and an independent security review are advisable; do not treat this report as a recommendation to trade or a guarantee against losses.
