'use strict';
// Artificial tick samples only: no Deriv connection, quote or order.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {reviewFrequencySignal}=require('../server/worker-frequency-review.cjs');
const ctx=vm.createContext({console,document:{getElementById:()=>null,addEventListener(){},createElement:()=>({})},window:{},localStorage:{getItem:()=>null,setItem(){},removeItem(){}},setTimeout(){},clearTimeout(){}});
vm.runInContext(fs.readFileSync('app.js','utf8'),ctx);
const strategies=['titan_ai','over_under','even_odd','matches','rise_fall','step','dcircles','diff_cold','over1_under8','parity_reversal','martingale','dalembert','ai_recovery','speedbot'];
const outcomes=Object.fromEntries(strategies.map(s=>[s,new Set()]));
function compare(ticks,precision){
 ctx.ticks=ticks;ctx.precision=precision;
 vm.runInContext("S.feed='deriv';S.precisionKnown.R_75=precision;symByCode('R_75').pip=precision",ctx);
 for(const strategy of strategies){
  ctx.strategy=strategy;
  const expected=vm.runInContext("JSON.stringify(autoDecision('R_75',strategy,ticks,[]))",ctx);
  const actual=reviewFrequencySignal({symbol:'R_75',strategy,ticks,precision});
  assert.equal(JSON.stringify(actual),expected,`${strategy}, precision ${precision}, length ${ticks.length}`);
  outcomes[strategy].add(actual?actual.type:'null');
 }
}
for(const precision of [0,2,3,10]){
 const factor=10**precision;
 compare(Array(49).fill(100),precision);
 compare(Array(50).fill(100),precision);
 for(let variant=0;variant<40;variant++){
  const n=[50,99,300,1500][variant%4];
  const ticks=Array.from({length:n},(_,i)=>Number((100+((i*37+variant*19+Math.floor(i/(variant+2)))%10)/factor).toFixed(precision)));
  compare(ticks,precision);
 }
}
// Reproducible uneven distributions, random walks, flat sequences and ties.
let seed=123456789;
for(let variant=0;variant<50;variant++){
 const ticks=[];let units=10000;
 for(let i=0;i<50+variant*7;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;units+=(seed%7)-3;ticks.push(units/100);}
 compare(ticks,2);
}
for(const s of strategies)assert.ok([...outcomes[s]].some(x=>x!=='null'),`${s} has no non-null test`);
assert.ok(outcomes.rise_fall.has('null'));assert.ok(outcomes.rise_fall.has('CALL'));assert.ok(outcomes.rise_fall.has('PUT'));assert.ok(outcomes.parity_reversal.has('null'));assert.ok(outcomes.parity_reversal.has('DIGITEVEN'));assert.ok(outcomes.parity_reversal.has('DIGITODD'));
const good=Array(100).fill(100.01),base={symbol:'R_75',strategy:'over_under',ticks:good,precision:2};
for(const bad of [undefined,-1,11,1.5])assert.equal(reviewFrequencySignal({...base,precision:bad}),null);
for(const ticks of [null,[],Array(1501).fill(100.01),[...good.slice(1),NaN],[...good.slice(1),Infinity],[...good.slice(1),0],[...good.slice(1),100.001]])assert.equal(reviewFrequencySignal({...base,ticks}),null);
for(const strategy of ['rsi','custom','constructor','__proto__',null])assert.equal(reviewFrequencySignal({...base,strategy}),null);
for(const symbol of ['',null,'x'.repeat(65)])assert.equal(reviewFrequencySignal({...base,symbol}),null);
console.log('Synthetic frequency strategy browser/server parity checks passed');
