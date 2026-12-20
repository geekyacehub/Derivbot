'use strict';
// Test-only composition. Never used for actual market data or decisions.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {reviewIndicatorSignal}=require('../server/worker-indicator-review.cjs');
const {reviewFrequencySignal}=require('../server/worker-frequency-review.cjs');
const {reviewConditionalSignal}=require('../server/worker-conditional-review.cjs');
const {reviewUnifiedSignals}=require('../server/worker-unified-review.cjs');
const {reviewBuilderSignal}=require('../server/worker-builder-review.cjs');
const conditional=new Set(['conditional_diff_5','conditional_parity_5','conditional_over_5','movement_rise_fall_5','movement_parity_5','movement_over_5']);
const indicators=new Set(['rsi','boom_crash','digit_ensemble','one_tick_momentum','macd_cross','bb_squeeze']);
const frequency=new Set(['titan_ai','over_under','even_odd','matches','rise_fall','step','dcircles','diff_cold','over1_under8','parity_reversal','martingale','dalembert','ai_recovery','speedbot']);
const ctx=vm.createContext({console,document:{getElementById:()=>null,addEventListener(){},createElement:()=>({})},window:{},localStorage:{getItem:()=>null,setItem(){},removeItem(){}},setTimeout(){},clearTimeout(){}});
vm.runInContext(fs.readFileSync('app.js','utf8'),ctx);
const visited=new Set();let seed=8675309,customSignals=0;
for(const symbol of ['R_75','BOOM1000'])for(let variant=0;variant<100;variant++){
 let units=10000;const ticks=[];
 for(let i=0;i<300+variant*2;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;units+=(seed%9)-4;ticks.push(units/100);}
 const blocks=[[],['buy_even'],['odd','buy_over','stop'],['buy_even','buy_odd']][variant%4];
 ctx.ticks=ticks;ctx.symbol=symbol;ctx.minimum=variant%101;ctx.blocks=blocks;
 vm.runInContext("S.feed='deriv';S.precisionKnown[symbol]=2;symByCode(symbol).pip=2",ctx);
 const browser=vm.runInContext('JSON.stringify({decision:unifiedStrategyDecision(symbol,ticks,minimum,autoDecision,blocks),diagnostic:lastUnifiedEvaluation})',ctx);
 const evaluate=(symbol,strategy,ticks,blocks)=>{
  visited.add(strategy);const input={symbol,strategy,ticks,precision:2};
  if(strategy==='custom'){const result=reviewBuilderSignal({...input,blocks});if(result)customSignals++;return result;}
  if(conditional.has(strategy))return reviewConditionalSignal(input);
  if(indicators.has(strategy))return reviewIndicatorSignal(input);
  assert.ok(frequency.has(strategy),`Unsupported unified input ${strategy}`);return reviewFrequencySignal(input);
 };
 assert.equal(JSON.stringify(reviewUnifiedSignals({symbol,ticks,minimum:variant%101,evaluate,blocks})),browser,`${symbol} sample ${variant}`);
}
assert.deepEqual([...visited].sort(),[...conditional,...indicators,...frequency,'custom'].sort());
assert.ok(customSignals>0,'custom signals must contribute to the evaluation');
console.log('Synthetic unified composition including custom builder parity checks passed');
