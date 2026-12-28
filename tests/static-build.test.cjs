'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
execFileSync('bash',['scripts/build-site.sh']);
const html=fs.readFileSync('dist/index.html','utf8');
const hash=path=>crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex').slice(0,16);
assert.ok(html.includes(`src="app.js?v=${hash('dist/app.js')}"`));
assert.ok(html.includes(`src="main-oauth-client.js?v=${hash('dist/main-oauth-client.js')}"`));
assert.ok(html.includes(`src="oauth-main-client.js?v=${hash('dist/oauth-main-client.js')}"`));
assert.ok(html.includes(`src="oauth-return-bootstrap.js?v=${hash('dist/oauth-return-bootstrap.js')}"`));
assert.ok(html.includes(`href="style.css?v=${hash('dist/style.css')}"`));
assert.match(html,/id="googleIdentityPanel" data-enabled="false" hidden/);
assert.match(html,/id="sharedAccountPanel" data-enabled="false" hidden/);
assert.ok(html.indexOf('id="mainOAuthConsent"')<html.indexOf('id="oauthLink"'),'trade-scope consent must appear before the sign-in action');
assert.match(html,/id="mainOAuthRetry"[^>]*hidden/,'an explicit retry control is available for a cold or unavailable backend');
assert.equal((html.match(/src="app\.js\?v=/g)||[]).length,1);
assert.equal((html.match(/src="main-oauth-client\.js\?v=/g)||[]).length,1);
assert.equal((html.match(/src="oauth-main-client\.js\?v=/g)||[]).length,1);
assert.equal((html.match(/src="oauth-return-bootstrap\.js\?v=/g)||[]).length,1);
assert.equal((html.match(/href="style\.css\?v=/g)||[]).length,1);
assert.doesNotMatch(html,/<script(?![^>]*\bsrc=)[^>]*>/i,'production HTML must not contain inline scripts');
assert.doesNotMatch(html,/<[^>]*\son[a-z]+\s*=/i,'production HTML must not contain inline event handlers');
assert.doesNotMatch(html,/<[^>]*\sstyle\s*=/i,'production HTML must not contain inline style attributes');
// One offer button, one trigger. The settings row kept its own copy of "Set the
// settings that can trade here" after the offer moved under the sentence that says
// nothing can trade, so the app shipped two controls for one action: the visible
// copy always showed (and toasted "nothing was changed") while the offer row that
// carries the live countdown stayed hidden (audit 134).
assert.equal((html.match(/data-csp-click="applyTradingSettings\(\)"/g)||[]).length,1,'exactly one control applies the settings');
assert.match(html,/<div class="btn-row space-top-12" id="autoFixRow" hidden><button type="button" class="btn btn-outline btn-sm" id="autoFixSettings" data-csp-click="applyTradingSettings\(\)" hidden>/,'the only one is the offer row, hidden until a plan exists');
assert.doesNotMatch(html,/<div class="btn-row space-top-12"><button[^>]*data-csp-click="applyTradingSettings\(\)"/,'the settings row does not carry a second copy');
// The deployed page names the commit it was built from, the commit's date and how
// many audit items that commit carries, so a live copy can be compared with the
// repository instead of guessed at. The values come from the checkout, not a clock.
const shortSha=(()=>{try{return execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim();}catch(e){return 'unknown';}})();
const commitDate=(()=>{try{return execFileSync('git',['log','-1','--format=%cs'],{encoding:'utf8'}).trim();}catch(e){return 'unknown';}})();
const auditText=fs.readFileSync('AUDIT.md','utf8');
const auditSection=auditText.slice(auditText.indexOf('### Fixed in this pass'),auditText.indexOf('### Cap change'));
const auditItems=(auditSection.match(/^[0-9]+\. \*\*/gm)||[]).length;
assert.ok(auditItems>0,'the stamped audit count has something to count');
assert.ok(html.includes(`name="derivbot-build" content="${shortSha} · ${commitDate} · audit items ${auditItems}"`),`the built page names its commit, its date and the audit count (${shortSha} · ${commitDate} · audit items ${auditItems})`);
assert.equal((html.match(/name="derivbot-build"/g)||[]).length,1,'exactly one build stamp');
const builtApp=fs.readFileSync('dist/app.js','utf8');
assert.ok(builtApp.includes('function pageBuildStamp(){'),'the built app reads the stamp');
assert.ok(builtApp.includes('Page build: ${buildStampText()}'),'the built app puts the stamp in the copied report');
assert.ok(builtApp.includes(`let BUILD_STAMP='${shortSha} · ${commitDate} · audit items ${auditItems}';`),'the built script carries the same stamp as its page');
assert.match(builtApp,/DOMContentLoaded',\(\)=>\{\s*renderPageBuild\(\);/, 'the built app renders the stamp on load');
// The stamp names the commit, not the file: a build from an uncommitted tree
// carries the same stamp as a clean one. The fingerprint names the file itself,
// and the page records which script it was built beside, so a mixed upload shows
// up instead of being trusted.
const fingerprintApp=app=>crypto.createHash('sha256').update(app.replace(/^let BUILD_HASH=.*;$/m,'')).digest('hex').slice(0,16);
const scriptHash=builtApp.match(/^let BUILD_HASH='([a-f0-9]{16})';$/m);
assert.ok(scriptHash,`the built script names its own content: ${builtApp.split('\n').find(line=>line.startsWith('let BUILD_HASH='))}`);
assert.equal(scriptHash[1],fingerprintApp(builtApp),'the fingerprint matches the file it is written into');
assert.equal((html.match(/name="derivbot-script"/g)||[]).length,1,'exactly one script fingerprint on the page');
assert.ok(html.includes(`name="derivbot-script" content="${scriptHash[1]}"`),'the page records the script it was built beside');
assert.ok(!builtApp.includes("let BUILD_HASH='';"),'a built copy never ships without its fingerprint');

assert.doesNotMatch(builtApp,/<[^>]*\sstyle\s*=/i,'generated markup must not create inline style attributes');
assert.doesNotMatch(builtApp,/\.style(?:\.|\s*\[|\s*=)/i,'application code must not mutate inline style declarations');
assert.match(builtApp,/function buyContract\(\)\{\s*if\(window\.__DERIV_OAUTH_STAGING_MODE===true\)/,'the built terminal blocks manual-order requests in staging mode');
assert.match(builtApp,/function submitCoordinatedBuy\(order,ws,quote,ask,quoteReceivedAt\)\{\s*if\(S\.manualOrder!==order \|\| order\.phase!=='locking'\) return;\s*if\(window\.__DERIV_OAUTH_STAGING_MODE===true\)/,'the built order-send boundary blocks staging mode');
const builtStyle=fs.readFileSync('dist/style.css','utf8');
assert.match(builtStyle,/html\.oauth-staging-mode \[data-oauth-legacy\]/,'the built stylesheet hides all marked legacy controls');
assert.match(builtStyle,/html\.oauth-staging-mode \.view:not\(#view-connect\)/,'the built stylesheet hides all non-staging terminal views');
const bootstrapPos=html.indexOf('src="oauth-return-bootstrap.js?v=');
const oauthClientPos=html.indexOf('src="oauth-main-client.js?v=');
const mainOAuthClientPos=html.indexOf('src="main-oauth-client.js?v=');
const appPos=html.indexOf('src="app.js?v=');
const externalAssetsPos=html.indexOf('https://fonts.googleapis.com');
assert.ok(bootstrapPos>0 && bootstrapPos<externalAssetsPos,'callback cleanup script must run before third-party assets');
assert.ok(oauthClientPos>bootstrapPos && oauthClientPos<mainOAuthClientPos,'staging mode must be established before the production main-site client');
assert.ok(mainOAuthClientPos>oauthClientPos && mainOAuthClientPos<appPos,'production OAuth client must be ready before the app handles sign-in clicks');
assert.deepEqual(fs.readdirSync('dist').sort(),['app.js','index.html','main-oauth-client.js','oauth-main-client.js','oauth-return-bootstrap.js','style.css']);
const mainOAuthClient=fs.readFileSync('dist/main-oauth-client.js','utf8');
assert.match(mainOAuthClient,/oauth\.derivbot\.geekyacedigitalhub\.com/,'production client uses the dedicated backend host');
assert.match(mainOAuthClient,/params\.get\('response_type'\)==='code'/,'production client validates the backend Authorization Code response');
assert.match(mainOAuthClient,/credentials:'include'/,'production browser requests include the backend-only session cookie');
assert.match(mainOAuthClient,/window\.__DERIV_OAUTH_STAGING_MODE===true/,'production client stays separate from the demo preview mode');
assert.match(mainOAuthClient,/window\.connectDerivOAuth/,'the production client delegates the verified terminal connection to the app adapter');
assert.match(mainOAuthClient,/no terminal connection or terminal balance is reported until the server verifies the selected account/,'do not claim a connection before server verification');
assert.doesNotMatch(mainOAuthClient,/new WebSocket|buy\s*:/,'the auth-only main client must not open a trading socket or place orders');
const oauthClient=fs.readFileSync('dist/oauth-main-client.js','utf8');
assert.match(oauthClient,/location\.origin!==UI_ORIGIN\|\|location\.pathname!=='\/'/,'staging client must run only on the main-site root');
assert.match(oauthClient,/deriv_oauth.*staging/,'staging client must require an explicit staging opt-in or an OAuth return status');
assert.match(oauthClient,/credentials:'include'/,'cross-subdomain session requests must explicitly include the staging cookie');
assert.match(oauthClient,/params\.get\('scope'\)==='trade'/,'client must not mislabel or silently change the trade-capable scope');
assert.match(oauthClient,/mode:'demo'/,'the browser market feed may select demo accounts only');
assert.doesNotMatch(oauthClient,/buy\s*:/,'the staging browser client must not submit order requests');
assert.match(html,/id="serverOAuthTestPanel"[^>]*hidden/);
assert.match(html,/id="serverOAuthConsent" type="checkbox"/);
assert.doesNotMatch(html,/id="serverOAuthConsent"[^>]*checked/);
assert.match(html,/trade-capable permission[\s\S]*?not read-only/);
assert.match(html,/serverOAuthTestPanel[\s\S]*?rejects orders/);
for(const id of ['btnDemoAcc','btnRealAcc','appIdInput','oauthLink','tokenInput','rememberTab','connectBtn']){
  const element=html.match(new RegExp(`<[^>]+\\bid="${id}"[^>]*>`));
  assert.ok(element && /data-oauth-legacy/.test(element[0]),`${id} is hidden while staging mode is active`);
}
const renderConfig=fs.readFileSync('render.yaml','utf8');
assert.match(renderConfig,/name: Cache-Control\s+value: no-cache/);
assert.match(renderConfig,/name: Referrer-Policy\s+value: no-referrer/);
assert.match(renderConfig,/name: Content-Security-Policy[\s\S]*?value: "default-src 'self';/);
assert.match(renderConfig,/script-src 'self'; script-src-elem 'self'; script-src-attr 'none';/);
assert.doesNotMatch(renderConfig,/script-src(?:-elem)?[^;]*'unsafe-inline'/);
for(const header of ['Strict-Transport-Security','Permissions-Policy']) assert.match(renderConfig,new RegExp(`name: ${header}`));
for(const endpoint of ['wss://oauth-preview.derivbot.geekyacedigitalhub.com','https://oauth-preview.derivbot.geekyacedigitalhub.com','wss://api.derivws.com','wss://ws.derivws.com','wss://blue.derivws.com','wss://frontend.derivws.com','wss://ws.binaryws.com','https://api.derivws.com','https://fonts.googleapis.com','https://fonts.gstatic.com']) assert.ok(renderConfig.includes(endpoint),`CSP permits required endpoint ${endpoint}`);
assert.match(html,/id="heroChart"[^>]*role="img"[^>]*aria-label=/);
assert.match(html,/<p(?=[^>]*\bid="heroChartSummary")(?=[^>]*\bclass="visually-hidden")[^>]*>/);
assert.match(html,/id="equityChart"[^>]*role="img"[^>]*aria-label=/);
assert.match(html,/id="riskEquity"[^>]*role="img"[^>]*aria-label=/);
assert.match(fs.readFileSync('render.yaml','utf8'),/domains:\s*\n\s*- derivbot\.geekyacedigitalhub\.com/);
assert.doesNotMatch(fs.readFileSync('render.yaml','utf8'),/renderSubdomainPolicy:\s*disabled/);
assert.doesNotMatch(html,/https?:\/\/derivbot-pro-x\.onrender\.com/);

console.log('Static build cache-version checks passed');
