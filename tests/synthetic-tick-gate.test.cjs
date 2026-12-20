'use strict';
// Every observation and clock value below is artificial. No network or orders.
const assert=require('node:assert/strict');
const {createSyntheticTickGate}=require('../server/synthetic-tick-gate.cjs');
const {reviewFrequencySignal}=require('../server/worker-frequency-review.cjs');
const BASE=1700000000000;
const clock=ms=>({wallMs:BASE+ms,monotonicMs:ms});
const tick=(ms,extra={})=>({symbol:'R_75',quote:100.01,precision:2,epoch:Math.floor((BASE+ms)/1000),...extra});
const gate=()=>createSyntheticTickGate('R_75');
assert.throws(()=>createSyntheticTickGate(''));assert.throws(()=>createSyntheticTickGate('bad symbol'));
{
 const g=gate();assert.deepEqual(g.snapshot(clock(0)),{state:'collecting',count:0});
 for(let i=0;i<49;i++)assert.equal(g.push(tick(i*100),clock(i*100)).state,'collecting');
 assert.deepEqual(g.snapshot(clock(4800)),{state:'collecting',count:49});
 g.push(tick(4900),clock(4900));const sample=g.snapshot(clock(4900));
 assert.equal(sample.state,'sample');assert.equal(sample.ticks.length,50);assert.equal(sample.notice,'synthetic-only-not-trading-permission');
 assert.throws(()=>sample.ticks.push(3),TypeError);
 const result=reviewFrequencySignal({symbol:sample.symbol,strategy:'even_odd',ticks:sample.ticks,precision:sample.precision});assert.equal(result.type,'DIGITODD');
 assert.equal(g.snapshot(clock(4900)).ticks.length,50);
}
{
 const g=gate();for(let i=0;i<1502;i++)g.push(tick(i,{quote:100+(i%10)/100}),clock(i));
 const s=g.snapshot(clock(1501));assert.equal(s.ticks.length,1500);assert.equal(s.ticks[0],100.02);assert.equal(s.ticks.at(-1),100.01);
}
function stopped(first,second,reason){
 const g=gate();if(first)g.push(tick(0),clock(0));
 const result=second(g);assert.equal(result.state,'halted');assert.equal(result.reason,reason);
 assert.deepEqual(g.push(tick(1),clock(1)),{state:'halted',reason});assert.deepEqual(g.snapshot(clock(2)),{state:'halted',reason});
}
for(const extra of [{quote:NaN},{quote:Infinity},{quote:0},{quote:'100.01'},{quote:100.001},{precision:11},{precision:1.5},{symbol:'R_100'},{quote:1e20}])stopped(false,g=>g.push(tick(0,extra),clock(0)),'invalid-tick');
for(const epoch of [undefined,null,-1,1.2,Number.MAX_SAFE_INTEGER])stopped(false,g=>g.push(tick(0,{epoch}),clock(0)),'invalid-epoch');
stopped(true,g=>g.push(tick(1,{precision:3}),clock(1)),'precision-changed');
stopped(true,g=>g.push(tick(1,{epoch:Math.floor(BASE/1000)-1}),clock(1)),'out-of-order');
stopped(true,g=>g.push(tick(10001),clock(10001)),'receipt-gap');
stopped(true,g=>g.snapshot(clock(10001)),'stale-or-future-tick');
stopped(false,g=>g.push(tick(0,{epoch:Math.floor(BASE/1000)-11}),clock(0)),'stale-or-future-tick');
stopped(false,g=>g.push(tick(0,{epoch:Math.floor(BASE/1000)+3}),clock(0)),'stale-or-future-tick');
stopped(true,g=>g.push(tick(1),{wallMs:BASE+1,monotonicMs:-1}),'invalid-clock');
stopped(true,g=>g.push(tick(1),{wallMs:BASE+3000,monotonicMs:1}),'clock-discontinuity');
stopped(true,g=>g.disconnect(),'disconnected');
{
 const g=gate();g.push(tick(0),clock(0));g.snapshot(clock(9000));
 assert.equal(g.snapshot(clock(8000)).reason,'clock-discontinuity');
}
{
 // Equal broker timestamps are allowed because their granularity is seconds;
 // this does not prove distinct, complete or trustworthy observations.
 const g=gate();for(let i=0;i<50;i++)g.push(tick(0),clock(0));assert.equal(g.snapshot(clock(0)).state,'sample');
}
{
 const g=gate();g.push(tick(0),clock(0));assert.equal(g.snapshot(clock(10000)).state,'collecting');
 assert.equal(g.snapshot(clock(10001)).reason,'stale-or-future-tick');
}
{
 const g=gate();assert.equal(g.push(tick(0,{epoch:Math.floor(BASE/1000)+2}),clock(0)).state,'collecting');
}
{
 const a=gate(),b=createSyntheticTickGate('R_100');
 a.push(tick(0),clock(0));b.push(tick(0,{symbol:'R_100'}),clock(0));a.disconnect();
 assert.equal(b.snapshot(clock(1)).state,'collecting');assert.equal(a.snapshot(clock(1)).reason,'disconnected');
}
console.log('Synthetic tick gate tests passed');
