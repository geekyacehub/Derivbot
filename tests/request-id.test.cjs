'use strict';
// Deriv has echoed request IDs as JSON numbers and as decimal strings. The rule
// that decides whether a reply answers our request used to live only in the
// trading path, while the public smoke test compared with !== and would have
// ignored its own reply on a provider that echoes a string. It now lives in one
// module; this pins the rule and the fact that both callers use it.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {sameRequestId}=require('../server/request-id.cjs');

for(const reqId of [1,101,42,999999,2**48-1]){
  assert.equal(sameRequestId(reqId,reqId),true,`the number ${reqId} is itself`);
  assert.equal(sameRequestId(String(reqId),reqId),true,`the decimal string "${reqId}" is the same request`);
}
for(const [label,value,reqId] of [
  ['another number',102,101],
  ['another string','102',101],
  ['a leading zero','0101',101],
  ['a trailing newline','101\n',101],
  ['surrounding space',' 101',101],
  ['trailing space','101 ',101],
  ['a fraction','101.0',101],
  ['an exponent','1.01e2',101],
  ['a negative string','-101',-101],
  ['zero string against zero number','0',0],
  ['empty string','',101],
  ['a padded string of 21 digits','1'.repeat(21),Number('1'.repeat(21))],
  ['null',null,101],
  ['undefined',undefined,101],
  ['boolean',true,1],
  ['an object',{},101],
  ['an array',[],0],
  ['an array holding the id',[101],101],
  ['a number-like object',{valueOf:()=>101},101],
])assert.equal(sameRequestId(value,reqId),false,label);
assert.equal(sameRequestId(NaN,NaN),false,'NaN is never the same request, not even as itself');

// The rule stays in one place and both callers use it, so the two cannot drift.
const trading=fs.readFileSync('server/trading-upgrade.cjs','utf8');
const smoke=fs.readFileSync('scripts/check-deriv-public.cjs','utf8');
assert.match(trading,/require\('\.\/request-id\.cjs'\)/,'the trading path uses the shared rule');
assert.doesNotMatch(trading,/sameRequestId\s*=/,'the trading path does not define its own copy of the rule');
assert.match(smoke,/require\('\.\.\/server\/request-id\.cjs'\)/,'the public smoke test uses the shared rule');
assert.equal(trading.includes('module.exports={createTradingUpgrade,serverBuildTag,verifyBrokerAccount,balanceFromMessage,sameRequestId}'),true,'the trading path still exports the rule its tests import');

// The smoke test compares against the id it actually sent. If either literal is
// changed without the other, the script would ignore every reply.
const sent=smoke.match(/req_id:(\d+)/);
const compared=smoke.match(/sameRequestId\(data\.req_id,(\d+)\)/);
assert.ok(sent,'the smoke test still sends a request id');
assert.ok(compared,'the smoke test still compares the echoed id');
assert.equal(compared[1],sent[1],'the id compared is the id sent');
assert.doesNotMatch(smoke,/data\.req_id!==/,'the strict comparison that ignored string echoes is gone');

// The script still refuses to send anything but a public tick subscription.
assert.match(smoke,/ticks:symbol,subscribe:1/,'the smoke test requests public ticks only');
assert.doesNotMatch(smoke,/authorize|place_order|buy:|\bbuy\b/,'the smoke test never sends an order or an authorize request');
console.log('Request-id echo checks passed');
