'use strict';
// Artificial tick samples; this does not contact Deriv or execute orders.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {reviewConditionalSignal}=require('../server/worker-conditional-review.cjs');
const ctx=vm.createContext({console,document:{getElementById:()=>null,addEventListener(){},createElement:()=>({})},window:{},localStorage:{getItem:()=>null,setItem(){},removeItem(){}},setTimeout(){},clearTimeout(){}});
vm.runInContext(fs.readFileSync('app.js','utf8'),ctx);
const strategies=['conditional_diff_5','conditional_parity_5','conditional_over_5','movement_rise_fall_5','movement_parity_5','movement_over_5'];
let nonNull=0;
function compare(ticks,precision){
 ctx.ticks=ticks;ctx.precision=precision;
 vm.runInContext("S.feed='deriv';S.precisionKnown.R_75=precision;symByCode('R_75').pip=precision",ctx);
 for(const strategy of strategies){
  ctx.strategy=strategy;
  const browser=vm.runInContext("JSON.stringify(autoDecision('R_75',strategy,ticks,[]))",ctx);
  const actual=reviewConditionalSignal({strategy,ticks,precision});
  assert.equal(JSON.stringify(actual),browser,`${strategy} precision ${precision} length ${ticks.length}`);
  if(actual)nonNull++;
 }
}
for(const precision of [0,2,3]){
 const factor=10**precision;
 compare(Array(49).fill(100),precision);
 compare(Array(350).fill(100),precision);
 for(let variant=0;variant<16;variant++){
  const ticks=Array.from({length:1500},(_,i)=>Number((100+((i*37+variant*19+Math.floor(i/(variant+2)))%10)/factor).toFixed(precision)));
  compare(ticks,precision);
 }
}
assert.ok(nonNull>0,'parity tests must exercise actual signals');
const good=Array(100).fill(100.01);
for(const bad of [undefined,-1,11,1.5])assert.equal(reviewConditionalSignal({strategy:'conditional_diff_5',ticks:good,precision:bad}),null);
for(const ticks of [null,[],Array(1501).fill(100.01),[...good.slice(1),NaN],[...good.slice(1),Infinity],[...good.slice(1),0],[...good.slice(1),100.001]])assert.equal(reviewConditionalSignal({strategy:'conditional_diff_5',ticks,precision:2}),null);
assert.equal(reviewConditionalSignal({strategy:'unknown',ticks:good,precision:2}),null);
console.log('Synthetic conditional strategy browser/server parity checks passed');
