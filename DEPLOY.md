# Deploy to Render

Render serves the three site files from `dist/`, built by `bash scripts/build-site.sh`. The build output excludes repository documentation, tests and scripts; never commit credentials to the repository regardless.

For a Blueprint, connect the repository and apply `render.yaml`. For a manually configured static site, set the branch to `main`, build command to `bash scripts/build-site.sh`, and publish directory to `dist`. Configure auto-deploy in Render; merging to main alone does not confirm deployment. Existing manually configured services may need these settings changed in the Render dashboard.

After deployment, check the deployed revision, page, security headers and account connection on a demo account. Do not place a trade as a deployment check without explicit authorization. Deriv integration is experimental; previously observed demo trades do not validate all paths. No live deployment verification is implied by a successful local build.

The static site has no backend for credentials. Tokens entered in the browser should not be shared in logs or reports. Optional reconnect stores a token in tab session storage, accessible to site scripts; OAuth callback parameters may reach hosting or proxy logs.
