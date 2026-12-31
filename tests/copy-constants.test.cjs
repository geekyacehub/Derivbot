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

// The per-order and daily caps belong to the server's ledger. The interface prints
// them before any risk snapshot has arrived, and two documents quote them, so each
// is a copy of a number the browser cannot import. Recompute them from the server
// constant instead of trusting the copy: raising a cap now fails this until the
// fallback, the README and the handover all follow.
const {MAX_ORDER_STAKE,DAILY_LOSS_CAP}=require('../server/deriv-order-store.cjs');
const capAmount=(value,label)=>{
  const number=Number(value);
  assert.ok(Number.isFinite(number)&&number>0,`${label} must be a positive amount`);
  return number.toFixed(2);
};
const perOrderCap=capAmount(MAX_ORDER_STAKE,'MAX_ORDER_STAKE'),dailyCap=capAmount(DAILY_LOSS_CAP,'DAILY_LOSS_CAP');
assert.equal(perOrderCap,'1.00','the per-order cap quoted here is the one the ledger enforces');
assert.equal(dailyCap,'10.00','the daily cap quoted here is the one the ledger enforces');

// The fallback the confirmation copy uses before a session has reported a risk
// snapshot must state the same numbers the server will enforce — and must not
// invent a daily cap the operator has not set (audit 149: the daily ceiling is
// an opt-in setting, off by default, so pre-snapshot there is no day total to
// print and the page claims none).
const capCopy=src.slice(src.indexOf('function oauthCapCopy()'));
const capCopyBody=capCopy.slice(0,capCopy.indexOf('\n}'));
assert.ok(capCopyBody.includes(`'${perOrderCap}'`),'the pre-session fallback states the server per-order cap');
assert.equal(capCopyBody.includes(`'${dailyCap}'`),false,'the pre-session fallback invents no daily cap');
assert.ok(capCopyBody.includes(`dailyLimit:risk?oauthDailyCapEnforced():false`),'the pre-session fallback claims no daily cap it has not seen');

// Both documents quote the caps as fixed amounts, and both quote the same pair.
const readme=fs.readFileSync('README.md','utf8');
claim(readme,`capped at ${perOrderCap} account-currency units each`,'the README caps');
claim(readme,`no daily gross-buy cap unless the operator sets \`OAUTH_MAIN_DAILY_GROSS_CAP\` to an amount (${dailyCap} restores the old per-UTC-day limit)`,'the README daily-cap policy');
claim(readme,`only the OAuth backend's own ${perOrderCap} per-order cap (plus any daily cap the operator configures with OAUTH_MAIN_DAILY_GROSS_CAP) is enforced outside the browser`,'the README limitation caps');
const handover=fs.readFileSync('OAUTH_TERMINAL_HANDOVER.md','utf8');
claim(handover,`The cap is **${perOrderCap} account-currency per routed order**, on both account modes`,'the handover caps');
claim(handover,`no daily gross-buy cap** unless the operator sets \`OAUTH_MAIN_DAILY_GROSS_CAP\` (for example \`${dailyCap}\`, which restores a ${dailyCap} ceiling per UTC day)`,'the handover daily-cap policy');
claim(handover,`the ${perOrderCap} per-order gate, plus the optional \`OAUTH_MAIN_DAILY_GROSS_CAP\` daily ceiling`,'the handover gate summary');

// The small-balance example is arithmetic over those caps, not an estimate, and
// the thresholds that decide when it appears are stated in both places.
const example=handover.match(/for example, ([\d.]+) and ([\d.]+) against a ([\d.]+) balance are about ([\d.]+)% and ([\d.]+)%/);
assert.ok(example,'the handover carries the small-balance example');
assert.equal(example[1],perOrderCap,'the example uses the per-order cap');
assert.equal(example[2],dailyCap,'the example uses the daily cap');
const exampleBalance=Number(example[3]);
assert.equal(Number(example[4]),Math.round(Number(perOrderCap)/exampleBalance*1000)/10,'the per-order share is the cap over the balance');
assert.equal(Number(example[5]),Math.round(Number(dailyCap)/exampleBalance*100),'the daily share is the cap over the balance');
assert.ok(src.includes('orderShare<5 && dayShare<50'),'the warning appears at the same thresholds the handover states');
claim(handover,'Where one routed order is 5% or more of the last received balance, or the daily cap is 50% or more','the handover thresholds');

// Every document that states the caps states them the same way; a sweep keeps a
// future sentence from quoting a stale cap, and a minimum count keeps the sweep
// from passing because a rewrite removed all the sentences it looks for.
const capDocs=['README.md','DEPLOY.md','OAUTH_TERMINAL_HANDOVER.md','server/README.md','AUTO_TRADER_AUDIT.md','FULL_APP_AUDIT.md','REAL_ACCOUNT_AUDIT.md'];
let orderSentences=0,daySentences=0;
for(const name of capDocs){
  const text=fs.readFileSync(name,'utf8');
  for(const match of text.matchAll(/(\d+\.\d{2})[^.\n]{0,60}per (?:routed )?order/g)){
    orderSentences++;
    assert.equal(match[1],perOrderCap,`${name} quotes ${match[1]} before "per order"`);
  }
  for(const match of text.matchAll(/(\d+\.\d{2})[^.\n]{0,60}per UTC day/g)){
    daySentences++;
    assert.equal(match[1],dailyCap,`${name} quotes ${match[1]} before "per UTC day"`);
  }
}
assert.ok(orderSentences>=4,`at least four sentences state the per-order cap (found ${orderSentences})`);
assert.ok(daySentences>=6,`at least six sentences state the daily cap (found ${daySentences})`);

const serverReadme=fs.readFileSync('server/README.md','utf8');
claim(serverReadme,`the server caps each routed order at ${perOrderCap} account-currency units, and an operator can add a daily ceiling of ${dailyCap} gross buy exposure per UTC day with OAUTH_MAIN_DAILY_GROSS_CAP`,'the server README caps');
claim(serverReadme,`the conservative ${perOrderCap} per-order budget, plus a ${dailyCap} per UTC day gross-exposure ceiling when the operator sets one`,'the server README budget');
claim(serverReadme,`applies the ${perOrderCap}-per-order cap, applies the ${dailyCap}-per-UTC-day gross buy-exposure cap only when OAUTH_MAIN_DAILY_GROSS_CAP names an amount`,'the server README gate summary');
claim(handover,`and is ${dailyCap} now`,'the handover records the current daily cap');
// The ledger's own header states the numbers it enforces, so it drifts with them.
const ledger=fs.readFileSync('server/deriv-order-store.cjs','utf8');
claim(ledger,`$${perOrderCap} account-currency units maximum per order, and an optional $${dailyCap} total per`,'the ledger header');

// 9. The bot settings panel offers no trade cap, and says what does end a
// session instead (audit 156). A removed control that leaves its label behind,
// or a note that names a limit which no longer exists, both fail here.
assert.equal(html.includes('autoMaxTrades'),false,'the Max Trades field is gone from the panel');
assert.equal(/Max Trades/.test(html),false,'no label promises a trade cap');
assert.equal(src.includes('autoMaxTrades'),false,'no code reads a field the panel no longer has');
claim(html,'No trade cap: a session keeps trading until your take profit','the panel states that a session keeps trading');
claim(html,'two settled losses in a row','and names the streak that does stop it');
const lossLimit=constant('AUTO_MAX_CONSECUTIVE_LOSSES');
assert.equal(lossLimit,2,'the streak the copy quotes is the one the code uses');
claim(html,`Max Consecutive Losses`,'the panel names the Risk Manager field that can make the streak stricter');
claim(html,`never looser`,'and says it cannot make the streak looser');
assert.ok(src.includes('Math.min(AUTO_MAX_CONSECUTIVE_LOSSES,risk)'),'and the code takes the stricter of the two, in one place');

// 10. The recovery arithmetic the panel quotes is the arithmetic the code runs
// (audit 161): if the demo recovery minimum moves, the sentence must move with it.
const recovery=(src.match(/\bDEMO_RECOVERY_WIN_PROFIT=(0?\.\d+)/)||[])[1];
assert.ok(recovery,'DEMO_RECOVERY_WIN_PROFIT must be a plain number so the copy can be recomputed');
const recoveryWins=Math.round(1/Number(recovery));
assert.equal(recoveryWins,4,'a quarter of the stake is recovered in four wins');
claim(html,`at $0.25 a win, four wins recover one $1.00 loss`,'the panel states the recovery arithmetic');
claim(html,`at $0.09, twelve do`,'and the model it replaces, priced');
claim(html,`the smallest demo minimum that recovers a loss in four wins`,'and says which number the session will pick');
assert.ok(src.includes('demoFloorStartFix'),'the demo correction still exists');
assert.ok(src.includes('minimum:DEMO_RECOVERY_WIN_PROFIT'),'and proposes the recovery minimum, not the floor');
assert.equal(/minimum:DEMO_MIN_USD_WIN_PROFIT/.test(src),false,'the absolute floor is never what the page picks for you');
