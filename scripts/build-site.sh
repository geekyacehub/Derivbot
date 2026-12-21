#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist
# Clear only the dedicated output directory, never the source tree.
find dist -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
cp index.html app.js main-oauth-client.js oauth-main-client.js oauth-return-bootstrap.js style.css dist/
# Tie executable assets to their content so a freshly loaded page cannot reuse
# an old script or stylesheet after a release. The index itself must revalidate.
app_hash=$(sha256sum dist/app.js | cut -c1-16)
main_oauth_hash=$(sha256sum dist/main-oauth-client.js | cut -c1-16)
bootstrap_hash=$(sha256sum dist/oauth-return-bootstrap.js | cut -c1-16)
oauth_hash=$(sha256sum dist/oauth-main-client.js | cut -c1-16)
style_hash=$(sha256sum dist/style.css | cut -c1-16)
[ "$(grep -o 'src="app.js"' dist/index.html | wc -l)" -eq 1 ]
[ "$(grep -o 'src="main-oauth-client.js"' dist/index.html | wc -l)" -eq 1 ]
[ "$(grep -o 'src="oauth-main-client.js"' dist/index.html | wc -l)" -eq 1 ]
[ "$(grep -o 'src="oauth-return-bootstrap.js"' dist/index.html | wc -l)" -eq 1 ]
[ "$(grep -o 'href="style.css"' dist/index.html | wc -l)" -eq 1 ]
sed -i "s|src=\"app.js\"|src=\"app.js?v=$app_hash\"|; s|src=\"main-oauth-client.js\"|src=\"main-oauth-client.js?v=$main_oauth_hash\"|; s|src=\"oauth-main-client.js\"|src=\"oauth-main-client.js?v=$oauth_hash\"|; s|src=\"oauth-return-bootstrap.js\"|src=\"oauth-return-bootstrap.js?v=$bootstrap_hash\"|; s|href=\"style.css\"|href=\"style.css?v=$style_hash\"|" dist/index.html
