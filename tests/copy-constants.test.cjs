'use strict';
// Interface copy quotes numbers that the code owns: the 50-tick window, the
// 1,000-page statement cap, the reconnect budget. A literal in a sentence cannot
// notice when the constant moves, so this recomputes each claim from the source
// and fails when a sentence and the code disagree.
const assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync('index.html','utf8');
const src=fs.readFileSync('app.js','utf8');

function constant(name){
  const match=src.match(new RegExp(`\\b${name}=(\\d[\\d_]*)`));
  assert.ok(match,`${name} must be declared as a plain number`);
  return Number(match[1].replace(/_/g,''));
}
function claim(text,pattern,label){
  assert.ok(text.includes(pattern),`the copy must state ${label}`);
}

// 1. The auto-scan window: one constant, four sentences.
const ticks=constant('AUTO_SCAN_TICKS');
assert.equal(ticks,50,'the auto-scan window is the 50-tick window the copy quotes');
claim(html,`Up / flat / down · last ${ticks} ticks`,'the movement window');
claim(html,`collecting the ${ticks} ticks needed for strategy checks`,'the collection minimum');
assert.ok(src.includes('slice(-AUTO_SCAN_TICKS)'),'the snapshot reads the same constant');
assert.ok(src.includes('data.n>=AUTO_SCAN_TICKS'),'the per-market status reads it');
assert.ok(src.includes('selected.n<AUTO_SCAN_TICKS'),'the collection note reads it');
for(const stale of ['slice(-50)','/50 ticks','data.n>=50','selected.n<50']){
  assert.equal(src.includes(stale),false,`the auto-scan path must not hard-code ${stale}`);
}

// 2. The statement scan: pages times records per page.
const pages=constant('TRADE_HISTORY_MAX_PAGES'),perPage=constant('DERIV_STATEMENT_LIMIT');
assert.equal(pages,1000);
assert.equal(perPage,100);
claim(html,`up to ${pages.toLocaleString('en-US')} pages / ${(pages*perPage).toLocaleString('en-US')} statement records`,'the scan bounds');
assert.ok(src.includes('${TRADE_HISTORY_MAX_PAGES.toLocaleString()}-page local safety cap'),'the stop message derives from the same constant');

// 3. The reconnect budget, stated as a word.
const delays=(src.match(/const OAUTH_RECONNECT_DELAYS=\[([^\]]*)\]/)||[])[1];
assert.ok(delays,'OAUTH_RECONNECT_DELAYS must be a literal list');
const attempts=delays.split(',').filter(part=>part.trim()).length;
const words={1:'once',2:'twice',3:'three times',4:'four times'};
claim(html,`Retries up to ${words[attempts]} after a disconnect`,`${attempts} reconnect attempts`);

// 4. Balance freshness, quoted in seconds from a millisecond constant.
const balance=constant('BALANCE_MAX_AGE_MS');
claim(html,`over ${balance/1000} seconds old`,'the balance age');
claim(src,`over \${BALANCE_MAX_AGE_MS/1000} seconds old`,'the same age on the routed path');
assert.ok(src.includes('age<=BALANCE_MAX_AGE_MS'),'the balance check reads the same constant');

// 5. The market scope, quoted as a count.
const markets=constant('AUTO_SCAN_MARKET_LIMIT');
claim(html,`Up to ${markets} subscribed markets`,'the scan scope');
assert.ok(src.includes('AUTO_SCAN_MARKET_LIMIT'),'the limit is applied in code');

// 6. The local contract store, quoted as settled records plus the open ones.
const settled=constant('LOCAL_SETTLED_CONTRACT_LIMIT');
claim(html,`up to ${settled} settled plus open contracts`,'the local record cap');
assert.ok(src.includes('.filter(c=>c.status!==\'OPEN\').slice(0,LOCAL_SETTLED_CONTRACT_LIMIT)'),'the trim reads the constant');
assert.equal(src.includes(".slice(0,200)]"),false,'the settled trim hard-codes no number');

// 7. The read-only quote previews kept in this tab.
const previews=constant('PREVIEW_HISTORY_LIMIT');
claim(html,`Up to ${previews} past previews in this tab`,'the preview history cap');
assert.ok(src.includes('h.quotes=h.quotes.slice(0,PREVIEW_HISTORY_LIMIT)'),'the preview trim reads the constant');

console.log('Interface copy matches the constants it quotes.');

// The shared-account panel pages the same statement as the trade-history scan;
// it reads the shared limits instead of re-typing them, so one change cannot leave
// its Older/Newer gates disagreeing with the request it sends.
const sharedPanel=src.slice(src.indexOf('function initSharedAccountPanel()'),src.indexOf('function initSharedAccountPanel()')+60000);
assert.equal(/limit:100\b/.test(sharedPanel),false,'the shared statement request does not hard-code its page size');
assert.equal(/offset>1000000|offset>=1000000|offset<1000000/.test(sharedPanel),false,'the shared paging gates do not hard-code the offset cap');
assert.equal(/transactions\.length[=<>]=?100\b/.test(sharedPanel),false,'the full-page check does not hard-code the page size');
assert.ok(sharedPanel.includes('limit:DERIV_STATEMENT_LIMIT'),'the request reads DERIV_STATEMENT_LIMIT');
assert.ok(sharedPanel.includes('offset>=DERIV_STATEMENT_MAX_OFFSET'),'the Older gate reads DERIV_STATEMENT_MAX_OFFSET');

// The Connect page prints the OAuth callback a user must register in Deriv. The
// printed value is a second copy of a constant the app also returns, so pin the
// two together and keep the terminal endpoints on one origin.
const origin=(src.match(/const OAUTH_TERMINAL_ORIGIN='([^']+)'/)||[])[1];
assert.ok(origin,'OAUTH_TERMINAL_ORIGIN must be a literal origin');
assert.ok(src.includes("return OAUTH_TERMINAL_ORIGIN+'/auth/callback'"),'the callback is derived from the origin, not typed again');
const redirect=origin+'/auth/callback';
const printed=(html.match(/<code id="derivOAuthRedirectUri">([^<]+)<\/code>/)||[])[1];
assert.equal(printed,redirect,'the callback printed on Connect is the one the app returns');

const socket=(src.match(/const OAUTH_TERMINAL_SOCKET='([^']+)'/)||[])[1];
assert.equal(new URL(socket).host,new URL(origin).host,'the terminal socket shares the terminal host');
const deploy=fs.readFileSync('DEPLOY.md','utf8');
assert.ok(deploy.includes(redirect),'the deployment notes quote the same callback');
assert.equal((src.match(/geekyacedigitalhub/g)||[]).length,3,'the deployment host is written once per endpoint, never re-typed');
