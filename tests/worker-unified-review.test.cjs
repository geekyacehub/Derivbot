'use strict';
// Synthetic parity checks only. Never connects to a market or places an order.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {reviewUnifiedSignals}=require('../server/worker-unified-review.cjs');
const ctx=vm.createContext({console,document:{getElementById:()=>null,addEventListener(){},createElement:()=>({})},window:{},localStorage:{getItem:()=>null,setItem(){},removeItem(){}},setTimeout(){},clearTimeout(){}});
vm.runInContext(fs.readFileSync('app.js','utf8'),ctx);
function compare({symbol='R_75',ticks=Array(50).fill(100.01),minimum=70,signals={},blocks=[]}={}){
 ctx.symbol=symbol;ctx.ticks=ticks;ctx.minimum=minimum;ctx.blocks=blocks;ctx.evalVotes=(_sym,key)=>signals[key]||null;
 const browser=vm.runInContext('JSON.stringify({decision:unifiedStrategyDecision(symbol,ticks,minimum,evalVotes,blocks),diagnostic:lastUnifiedEvaluation})',ctx);
 const server=JSON.stringify(reviewUnifiedSignals({symbol,ticks,minimum,evaluate:ctx.evalVotes,blocks}));
 assert.equal(server,browser);
}
compare({signals:{over_under:{type:'DIGITOVER',barrier:1,win:80},titan_ai:{type:'DIGITOVER',barrier:1,win:80}}});
compare({signals:{over_under:{type:'DIGITOVER',barrier:1,win:80},over1_under8:{type:'DIGITOVER',barrier:1,win:75}}});
compare({signals:{over_under:{type:'DIGITOVER',barrier:1,win:80},over1_under8:{type:'DIGITOVER',barrier:2,win:75}}});
compare({signals:{rise_fall:{type:'CALL',win:90},step:{type:'PUT',win:90},rsi:{type:'CALL',win:90}}});
compare({signals:{over_under:{type:'DIGITOVER',barrier:5,win:75},custom:{type:'DIGITOVER',barrier:5,win:70}},blocks:['buy_over']});
compare({signals:{over_under:{type:'DIGITOVER',barrier:5,win:75},custom:{type:'DIGITOVER',barrier:5,win:70}},blocks:['buy_over','buy_under']});
compare({minimum:NaN});compare({minimum:101});compare({symbol:'BOOM500',signals:{boom_crash:{type:'CALL',win:80},rsi:{type:'CALL',win:75}}});
// Deterministic synthetic disagreements across families, groups and durations.
const names=['over_under','titan_ai','matches','even_odd','rise_fall','step','rsi','bb_squeeze','over1_under8','conditional_diff_5','movement_parity_5'];
const types=['CALL','PUT','DIGITOVER','DIGITUNDER','DIGITDIFF','DIGITMATCH','DIGITEVEN','DIGITODD'];
for(let variant=0;variant<120;variant++){
 const signals={};for(let i=0;i<names.length;i++)if((variant+i*3)%4!==0)signals[names[i]]={type:types[(variant+i*7)%types.length],barrier:(variant+i)%10,duration:(variant+i)%6,win:(variant*13+i*7)%105};
 compare({minimum:variant%101,signals});
}
// Compare actual browser strategy evaluators on artificial tick series as well
// as injected votes. This does not validate live feed precision or parity over
// every possible input, and does not migrate individual strategies to Node.
vm.runInContext("S.feed='deriv';S.precisionKnown.R_75=2;globalThis.actualEvaluate=(sym,strategy,ticks,blocks)=>autoDecision(sym,strategy,ticks,blocks)",ctx);
for(let variant=0;variant<12;variant++){
 const ticks=Array.from({length:400},(_,i)=>100+((i*37+variant*19+Math.floor(i/(variant+2)))%100)/100),minimum=50+variant;
 ctx.symbol='R_75';ctx.ticks=ticks;ctx.minimum=minimum;ctx.blocks=[];
 const browser=vm.runInContext('JSON.stringify({decision:unifiedStrategyDecision(symbol,ticks,minimum,actualEvaluate,blocks),diagnostic:lastUnifiedEvaluation})',ctx);
 const server=JSON.stringify(reviewUnifiedSignals({symbol:'R_75',ticks,minimum,evaluate:ctx.actualEvaluate}));assert.equal(server,browser);
}
console.log('Synthetic browser/server unified voting parity checks passed');
