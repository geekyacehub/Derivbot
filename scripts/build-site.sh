#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist
# Clear only the dedicated output directory, never the source tree.
find dist -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
cp index.html app.js main-oauth-client.js oauth-main-client.js oauth-return-bootstrap.js style.css dist/
[ "$(grep -o 'src="app.js"' dist/index.html | wc -l)" -eq 1 ]
[ "$(grep -o 'src="main-oauth-client.js"' dist/index.html | wc -l)" -eq 1 ]
[ "$(grep -o 'src="oauth-main-client.js"' dist/index.html | wc -l)" -eq 1 ]
[ "$(grep -o 'src="oauth-return-bootstrap.js"' dist/index.html | wc -l)" -eq 1 ]
[ "$(grep -o 'href="style.css"' dist/index.html | wc -l)" -eq 1 ]
# The deployed page names the commit it was built from and how many audit items
# that commit carries, so a live copy can be compared with the repository instead
# of guessed at. Both values come from this checkout, not from the clock.
build_sha=$(git rev-parse --short HEAD 2>/dev/null || echo unknown)
build_date=$(git log -1 --format=%cs 2>/dev/null || echo unknown)
# Count only the numbered entries between the pass heading and the cap-change
# note, the same range tests/audit-snapshot.test.cjs counts, so the stamp cannot
# claim more items than the audit contains.
audit_items=$(awk '/^### Fixed in this pass/{f=1;next} /^### Cap change/{f=0} f && /^[0-9]+\. \*\*/{n++} END{print n+0}' AUDIT.md)
build_stamp="${build_sha} · ${build_date} · audit items ${audit_items}"
sed -i "s|name=\"derivbot-build\" content=\"[^\"]*\"|name=\"derivbot-build\" content=\"${build_stamp}\"|" dist/index.html
# The script carries the same stamp as the page. A host that serves a new
# index.html beside an old app.js then says so on the page instead of leaving the
# reader to guess which one ran.
sed -i "s|^let BUILD_STAMP=.*;|let BUILD_STAMP='${build_stamp}';|" dist/app.js
grep -q "^let BUILD_STAMP='${build_stamp}';$" dist/app.js
# A commit stamp names the tree a build came from, not the file it produced: a
# build from an uncommitted tree carries the same stamp as a clean one. So the
# script also names itself. The hash is taken with the hash line blanked out, so
# writing it in cannot change it.
script_hash=$(sed "s|^let BUILD_HASH=.*;||" dist/app.js | sha256sum | cut -c1-16)
sed -i "s|^let BUILD_HASH=.*;|let BUILD_HASH='${script_hash}';|" dist/app.js
grep -q "^let BUILD_HASH='${script_hash}';$" dist/app.js
[ "$(sed "s|^let BUILD_HASH=.*;||" dist/app.js | sha256sum | cut -c1-16)" = "$script_hash" ]
# The page records the script it was built beside, so a page served with another
# build's script can say so instead of leaving the reader to trust the stamp.
if grep -q 'name="derivbot-script"' dist/index.html; then
  sed -i "s|name=\"derivbot-script\" content=\"[^\"]*\"|name=\"derivbot-script\" content=\"${script_hash}\"|" dist/index.html
else
  sed -i "s|name=\"derivbot-build\"|name=\"derivbot-script\" content=\"${script_hash}\"><meta name=\"derivbot-build\"|" dist/index.html
fi
grep -q "name=\"derivbot-script\" content=\"${script_hash}\"" dist/index.html
grep -q "name=\"derivbot-build\" content=\"${build_stamp}\"" dist/index.html
# Tie executable assets to their content so a freshly loaded page cannot reuse
# an old script or stylesheet after a release. The index itself must revalidate.
app_hash=$(sha256sum dist/app.js | cut -c1-16)
main_oauth_hash=$(sha256sum dist/main-oauth-client.js | cut -c1-16)
bootstrap_hash=$(sha256sum dist/oauth-return-bootstrap.js | cut -c1-16)
oauth_hash=$(sha256sum dist/oauth-main-client.js | cut -c1-16)
style_hash=$(sha256sum dist/style.css | cut -c1-16)
sed -i "s|src=\"app.js\"|src=\"app.js?v=$app_hash\"|; s|src=\"main-oauth-client.js\"|src=\"main-oauth-client.js?v=$main_oauth_hash\"|; s|src=\"oauth-main-client.js\"|src=\"oauth-main-client.js?v=$oauth_hash\"|; s|src=\"oauth-return-bootstrap.js\"|src=\"oauth-return-bootstrap.js?v=$bootstrap_hash\"|; s|href=\"style.css\"|href=\"style.css?v=$style_hash\"|" dist/index.html
