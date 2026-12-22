'use strict';
// Every frame the page sends over a verified OAuth terminal socket must pass the
// server's allowlist; otherwise the gate would answer the UI with a rejection
// during normal use. Shapes below mirror the app.js call sites named inline.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {validRequest}=require('../server/trading-bridge.cjs');
const src=fs.readFileSync('app.js','utf8');
const now=1_700_000_000_000, currency='USD';
const quotes=new Map([
 ['quote-1',{askPrice:0.75,createdAt:now-1_000,expiresAt:now+30_000}],
 ['quote-2',{askPrice:0.75,createdAt:now-1_000,expiresAt:now+30_000}]
]);
const accepted=message=>validRequest(message,{currency,quotes,now});
const digitNoBarrier=(amount=0.35)=>({proposal:1,amount,basis:'stake',contract_type:'DIGITEVEN',currency,duration:5,duration_unit:'t',underlying_symbol:'R_75',req_id:20});
const digitWithBarrier=amount=>({proposal:1,amount,basis:'stake',contract_type:'DIGITOVER',currency,duration:5,duration_unit:'t',underlying_symbol:'R_75',barrier:'5',req_id:21});

// The page's statement paging must stay inside the server's bound.
const statementLimit=Number(/DERIV_STATEMENT_LIMIT=(\d+)/.exec(src)?.[1]);
assert.ok(Number.isSafeInteger(statementLimit)&&statementLimit>=1&&statementLimit<=100,`app.js statement limit ${statementLimit} must be within the server's 1..100 bound`);

const pageFrames=[
 ['tick subscription from the market feed (subscribeTicks)',{ticks:'R_75',subscribe:1},'ticks R_75 subscribe 1'],
 ['market discovery (requestMarketDiscovery)',{active_symbols:'brief',req_id:1}],
 ['per-market tick request (requestSymbolTicks)',{ticks:'R_75',subscribe:1,req_id:2}],
 ['broker clock probe (requestBrokerClock)',{time:1,req_id:3}],
 ['balance subscription (startBalanceUpdates)',{balance:1,subscribe:1,req_id:4}],
 ['one-off balance refresh (refreshAccountBalance)',{balance:1,req_id:5}],
 ['portfolio comparison (requestPortfolio)',{portfolio:1,req_id:6}],
 ['statement page (requestStatementPage)',{statement:1,limit:statementLimit,offset:0,date_to:1_700_000_000,req_id:7}],
 ['contract durations (requestContractOfferings)',{contracts_for:'R_75',req_id:8}],
 ['manual quote without barrier (buyContract)',digitNoBarrier()],
 ['bot quote with barrier (autoTraderProposal)',digitWithBarrier(1)],
 ['open-contract subscription (trackContract)',{proposal_open_contract:1,contract_id:12345,subscribe:1}],
 ['open-contract refresh (refreshAccountContracts)',{proposal_open_contract:1,contract_id:12345,req_id:9}],
 ['subscription cleanup (forgetSubscription)',{forget:'subscription-1'}],
 ['keepalive (connection heartbeat interval)',{ping:1}],
 ['purchase (submitCoordinatedBuy)',{buy:'quote-1',price:0.75,req_id:10}]
];
for(const [label,message] of pageFrames)assert.equal(accepted(message),true,`the server allowlist must accept ${label}`);

// Shapes the page never sends, plus request-level mistakes, stay rejected.
const rejected=[
 ['sell',{sell:12345,price:1,req_id:1}],
 ['authorize',{authorize:'private-oauth-token',req_id:1}],
 ['transaction',{transaction:1,subscribe:1,req_id:1}],
 ['profit table',{profit_table:1,req_id:1}],
 ['candles',{candles:'R_75',count:100,req_id:1}],
 ['full symbol list',{active_symbols:'full',req_id:1}],
 ['tick subscription without subscribe',{ticks:'R_75',req_id:1}],
 ['balance with unknown subscribe flag',{balance:1,subscribe:2,req_id:1}],
 ['statement above the server limit',{statement:1,limit:101,offset:0,date_to:1_700_000_000,req_id:1}],
 ['statement missing date_to',{statement:1,limit:1,offset:0,req_id:1}],
 ['extra field on ping',{ping:1,extra:true}],
 ['proposal for another currency',{...digitNoBarrier(),currency:'EUR'}],
 ['proposal with a stake above the per-order request bound',{...digitNoBarrier(1_000_001)}],
 ['proposal with a fractional duration',{...digitNoBarrier(),duration:1.5}],
 ['buy against an unknown quote',{buy:'quote-unknown',price:0.75,req_id:1}],
 ['buy with a mismatched price',{buy:'quote-2',price:0.5,req_id:1}],
 ['buy without a req_id',{buy:'quote-1',price:0.75}],
 ['contracts_for without a symbol',{contracts_for:1,req_id:1}]
];
for(const [label,message] of rejected)assert.equal(accepted(message),false,`${label} must stay rejected`);

// The allowlist is the only shape gate: a quote may be spent once, and a price
// mismatch does not consume it.
assert.equal(accepted({buy:'quote-1',price:0.75,req_id:11}),false,'a spent quote cannot be reused');
assert.equal(accepted({buy:'quote-2',price:0.75,req_id:12}),true,'the mismatched price never consumed its quote');
// Keep the list above honest: a new send site in app.js must be considered here.
const allowlisted=new Set(['ticks','active_symbols','time','balance','portfolio','statement','proposal','contracts_for','proposal_open_contract','forget','buy','ping']);
// The account/mode selection frame is consumed by the upgrade handler, and
// `authorize` belongs to the legacy browser-token path the bridge must reject.
const otherRoutes=new Set(['accountId','authorize']);
const scanned=new Set([...src.matchAll(/\.send\(JSON\.stringify\(\{\s*([A-Za-z_]+)/g)].map(match=>match[1]));
for(const key of scanned)assert.ok(allowlisted.has(key)||otherRoutes.has(key),`app.js sends "${key}", which is neither allowlisted nor a known non-terminal frame`);
for(const key of allowlisted)assert.ok(scanned.has(key),`the allowlist covers "${key}" but app.js has no send site for it`);
console.log('OAuth terminal page-to-server frame conformance checks passed (no sockets)');
