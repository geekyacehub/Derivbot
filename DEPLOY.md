# Deploy to Render

Render serves the three site files from `dist/`, built by `bash scripts/build-site.sh`. The build output excludes repository documentation, tests and scripts; never commit credentials to the repository regardless.

For a Blueprint, connect the repository and apply `render.yaml`. For a manually configured static site, set the branch to `main`, build command to `bash scripts/build-site.sh`, and publish directory to `dist`. Configure auto-deploy in Render; merging to main alone does not confirm deployment. Existing manually configured services may need these settings changed in the Render dashboard.

After deployment, check the deployed revision, page, security headers and account connection on a demo account. Do not place a trade as a deployment check without explicit authorization. Deriv integration is experimental; previously observed demo trades do not validate all paths. No live deployment verification is implied by a successful local build.

The static site has no backend for credentials. Tokens entered in the browser should not be shared in logs or reports. Optional reconnect stores a token in tab session storage, accessible to site scripts; OAuth callback parameters may reach hosting or proxy logs.

The build adds content hashes to the script and stylesheet URLs. Configure `Cache-Control: no-cache` for the site HTML (and preferably all assets) in Render so browsers revalidate the page on refresh; the Blueprint includes this header, but manually configured services must add it in their dashboard. Already-open tabs continue running their loaded code until stopped or refreshed. Stop the bot and check for open contracts before refreshing; a refresh cannot cancel a submitted or open contract.
