'use strict';
// Synthetic series only: no broker data or trading.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {reviewIndicatorSignal}=require('../server/worker-indicator-review.cjs');
const ctx=vm.createContext({console,document:{getElementById:()=>null,addEventListener(){},createElement:()=>({})},window:{},localStorage:{getItem:()=>null,setItem(){},removeItem(){}},setTimeout(){},clearTimeout(){}});
vm.runInContext(fs.readFileSync('app.js','utf8'),ctx);
const strategies=['rsi','boom_crash','digit_ensemble','one_tick_momentum','macd_cross','bb_squeeze'];
const seen=Object.fromEntries(strategies.map(s=>[s,new Set()]));
function compare(ticks,precision){
 ctx.ticks=ticks;ctx.precision=precision;
 vm.runInContext("S.feed='deriv';S.precisionKnown.R_75=precision;symByCode('R_75').pip=precision",ctx);
 for(const strategy of strategies){
  ctx.strategy=strategy;const browser=vm.runInContext("JSON.stringify(autoDecision('R_75',strategy,ticks,[]))",ctx);
  const server=reviewIndicatorSignal({strategy,ticks,precision});assert.equal(JSON.stringify(server),browser,`${strategy} precision ${precision} length ${ticks.length}`);
  seen[strategy].add(server?server.type:'null');
 }
}
for(const precision of [0,2,3,10]){
 compare(Array(49).fill(100),precision);compare(Array(60).fill(100),precision);
 const factor=10**precision;
 for(let v=0;v<24;v++)compare(Array.from({length:[50,100,1500][v%3]},(_,i)=>Number((100+((i*37+v*19+Math.floor(i/(v+2)))%10)/factor).toFixed(precision))),precision);
}
compare(Array.from({length:100},(_,i)=>100+i/100),2);
compare(Array.from({length:100},(_,i)=>101-i/100),2);
for(const final of [102,98])compare([...Array.from({length:40},(_,i)=>i%2?101:99),...Array.from({length:20},(_,i)=>i%2?100.01:99.99),final],2);
let seed=358131;
for(let v=0;v<500;v++){
 let units=10000;const ticks=[];
 for(let i=0;i<70+v%100;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;units+=(seed%13)-6;ticks.push(units/100);}
 compare(ticks,2);
}
for(const s of strategies)assert.ok(seen[s].has('null'),`${s} must cover abstention`);
for(const s of ['rsi','boom_crash','one_tick_momentum','macd_cross','bb_squeeze'])for(const type of ['CALL','PUT'])assert.ok(seen[s].has(type),`${s} must cover ${type}`);
for(const type of ['DIGITEVEN','DIGITODD'])assert.ok(seen.digit_ensemble.has(type),`ensemble must cover ${type}`);
const good=Array(100).fill(100.01),base={strategy:'rsi',ticks:good,precision:2};
for(const precision of [undefined,-1,11,1.5])assert.equal(reviewIndicatorSignal({...base,precision}),null);
for(const ticks of [null,[],Array(1501).fill(100.01),[...good.slice(1),NaN],[...good.slice(1),Infinity],[...good.slice(1),0],[...good.slice(1),100.001]])assert.equal(reviewIndicatorSignal({...base,ticks}),null);
for(const strategy of ['custom','constructor','__proto__',null])assert.equal(reviewIndicatorSignal({...base,strategy}),null);
console.log('Synthetic indicator strategy browser/server parity checks passed');
