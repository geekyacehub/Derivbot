# Deploy to Render

Render serves the three site files from `dist/`, built by `bash scripts/build-site.sh`. The build output excludes repository documentation, tests and scripts; never commit credentials to the repository regardless.

For a Blueprint, connect the repository and apply `render.yaml`. For a manually configured static site, set the branch to `main`, build command to `bash scripts/build-site.sh`, and publish directory to `dist`. Configure auto-deploy in Render; merging to main alone does not confirm deployment. Existing manually configured services may need these settings changed in the Render dashboard.

After deployment, check the deployed revision, page, security headers and account connection on a demo account. Do not place a trade as a deployment check without explicit authorization. Deriv integration is experimental; previously observed demo trades do not validate all paths. No live deployment verification is implied by a successful local build.

The static site has no backend for credentials. Tokens entered in the browser should not be shared in logs or reports. Optional reconnect stores a token in tab session storage, accessible to site scripts. The Deriv OAuth callback is scrubbed from the address/history before external page assets load and the page suppresses referrers, but the initial document request still contains `token1`; verify Render, CDN/edge, WAF and observability access-log redaction and retention with a synthetic sentinel before enabling this flow. Client-side tests cannot verify host logs.

The build adds content hashes to the script and stylesheet URLs. Configure `Cache-Control: no-cache` for the site HTML (and preferably all assets) in Render so browsers revalidate the page on refresh; the Blueprint includes this header, but manually configured services must add it in their dashboard. Already-open tabs continue running their loaded code until stopped or refreshed. Stop the bot and check for open contracts before refreshing; a refresh cannot cancel a submitted or open contract.

## Custom domain: derivbot.geekyacedigitalhub.com

The Blueprint declares `derivbot.geekyacedigitalhub.com`. This only registers the hostname when the existing service is managed by and synced with this Blueprint; it does not configure the domain's DNS or prove that it is live. For a manually managed service, add the same hostname in Render **Static Site → Settings → Custom Domains**. Do not create a second site or change the current service's branch.

1. Stop automation and check Deriv for pending, uncertain or open contracts before changing origins or refreshing. A page refresh or domain switch cannot cancel an already submitted contract.
2. At the DNS provider for `geekyacedigitalhub.com`, add a **CNAME** for host `derivbot` pointing to `derivbot-pro-x.onrender.com` (use the exact target shown in the Render dashboard). Remove conflicting A, AAAA or CNAME records only for this same host if necessary; do not change unrelated DNS, email or the parent website. If using Cloudflare, follow Render's DNS-only verification instructions.
3. In Render, verify the custom domain and wait for the TLS certificate to be issued. DNS and certificate provisioning can take time. Open `https://derivbot.geekyacedigitalhub.com/` and verify the site and current deployed revision. Keep the existing `onrender.com` address available as a fallback until the new domain is independently verified. The Blueprint does not disable it or automatically redirect it.
4. Each domain is a separate browser origin: sessionStorage/localStorage, saved bot settings, session counters, locally tracked contracts and uncertain-order markers **do not migrate**. Before using the new domain, review the authoritative Deriv account history and open positions; do not assume an empty local history means no orders. Do not run bots simultaneously on both origins: cross-tab coordination does not span origins.
5. Connect explicitly on the new domain and confirm the intended account and currency. The site derives its OAuth redirect from the current origin; the Deriv application registration may need its allowed redirect updated to the new HTTPS origin/path. Check this with Deriv without sharing tokens, passwords or OTPs. Test connectivity read-only or with a Demo account first; do not use a purchase as a deployment check.

Render documentation: https://render.com/docs/custom-domains and https://render.com/docs/blueprint-spec. Custom domain availability, charges, DNS ownership and TLS status must be checked in the Render and DNS dashboards.
