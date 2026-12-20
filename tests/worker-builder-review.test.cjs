'use strict';
// Synthetic-only comparisons. No live market, account or orders.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {reviewBuilderSignal,validBuilderBlocks}=require('../server/worker-builder-review.cjs');
const ctx=vm.createContext({console,document:{getElementById:()=>null,addEventListener(){},createElement:()=>({})},window:{},localStorage:{getItem:()=>null,setItem(){},removeItem(){}},setTimeout(){},clearTimeout(){}});
vm.runInContext(fs.readFileSync('app.js','utf8'),ctx);
const conditions=['digit_over','digit_under','even','odd','streak','rsi'];
const actions=['buy_over','buy_under','buy_even','buy_odd'];
const coverage={},conditionCoverage=new Set();let compared=0;
function compare(ticks,precision,blocks){
 ctx.ticks=ticks;ctx.precision=precision;ctx.blocks=blocks;
 vm.runInContext("S.feed='deriv';S.precisionKnown.R_75=precision;symByCode('R_75').pip=precision",ctx);
 const browser=vm.runInContext("JSON.stringify(autoDecision('R_75','custom',ticks,blocks))",ctx);
 const result=reviewBuilderSignal({ticks,precision,blocks});
 assert.equal(JSON.stringify(result),browser,`${blocks} precision ${precision} length ${ticks.length}`);
 if(result){coverage[result.type]=(coverage[result.type]||0)+1;for(const block of blocks)if(conditions.includes(block))conditionCoverage.add(block);}
 compared++;
}
for(const precision of [0,2,3,10]){
 const factor=10**precision;
 const samples=[Array(49).fill(100),Array(50).fill(100),...Array.from({length:10},(_,d)=>Array.from({length:100},(_,i)=>Number((100+(i<97?i%10:d)/factor).toFixed(precision)))),Array.from({length:100},(_,i)=>Number((100+i/factor).toFixed(precision))),Array.from({length:100},(_,i)=>Number((101-i/factor).toFixed(precision)))];
 for(const ticks of samples)for(const action of actions)for(let mask=0;mask<64;mask++){
  const blocks=conditions.filter((_,i)=>mask&(1<<i));blocks.splice(mask%(blocks.length+1),0,action);
  if(mask%2)blocks.push('martingale','stop');compare(ticks,precision,blocks);
 }
}
for(const condition of conditions)assert.ok(conditionCoverage.has(condition),`${condition} must be met in a test`);
for(const type of ['DIGITOVER','DIGITUNDER','DIGITEVEN','DIGITODD'])assert.ok(coverage[type]>0,`${type} must have signals`);
for(const blocks of [[],['buy_over','buy_odd'],['constructor'],['__proto__'],['buy_over','invalid'],Array(51).fill('buy_over'),null]){
 ctx.blocks=blocks;const browserValid=vm.runInContext('validHandoffBlocks(blocks)',ctx);assert.equal(validBuilderBlocks(blocks),browserValid);
 assert.equal(reviewBuilderSignal({ticks:Array(100).fill(100),precision:2,blocks}),null);
}
const maxBlocks=['buy_over',...Array(49).fill('stop')];assert.equal(validBuilderBlocks(maxBlocks),true);compare(Array(100).fill(100),2,maxBlocks);
const base={ticks:Array(100).fill(100.01),precision:2,blocks:['buy_even']};
for(const precision of [undefined,-1,11,1.5])assert.equal(reviewBuilderSignal({...base,precision}),null);
for(const ticks of [null,[],Array(1501).fill(100.01),Array(100),[...base.ticks.slice(1),NaN],[...base.ticks.slice(1),Infinity],[...base.ticks.slice(1),0],[...base.ticks.slice(1),100.001]])assert.equal(reviewBuilderSignal({...base,ticks}),null);
assert.ok(compared>10000);console.log('Synthetic builder signal browser/server parity checks passed');
