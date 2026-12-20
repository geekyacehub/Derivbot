'use strict';
// Isolated, read-only parity experiment for the browser's unified voting stage.
// Caller supplies every individual strategy result; this does not collect or
// verify market data, implement those strategies, quote, approve or send trades.
// Not integrated with the worker. Do not use with real accounts.
const GROUPS=[
 ['over_under','titan_ai','martingale','dalembert','ai_recovery','speedbot'],
 ['matches','dcircles','diff_cold'],['even_odd','digit_ensemble','parity_reversal'],
 ['rise_fall','step'],['one_tick_momentum'],['macd_cross'],['bb_squeeze'],['rsi'],['over1_under8'],['boom_crash'],
 ['conditional_diff_5','conditional_parity_5','conditional_over_5'],
 ['movement_rise_fall_5','movement_parity_5','movement_over_5']
];
const CONDITIONS=new Set(['digit_over','digit_under','even','odd','streak','rsi']);
const ACTIONS=new Set(['buy_over','buy_under','buy_even','buy_odd']);
const RISKS=new Set(['martingale','stop']);
function validBlocks(blocks){return Array.isArray(blocks)&&blocks.length>0&&blocks.length<=50&&blocks.every(k=>typeof k==='string'&&(CONDITIONS.has(k)||ACTIONS.has(k)||RISKS.has(k)))&&blocks.filter(k=>ACTIONS.has(k)).length===1;}
function family(type){
 if(type==='CALL'||type==='PUT')return 'rise-fall';
 if(type==='DIGITOVER'||type==='DIGITUNDER')return 'over-under';
 if(type==='DIGITEVEN'||type==='DIGITODD')return 'even-odd';
 if(type==='DIGITMATCH'||type==='DIGITDIFF')return 'match-diff';
 return null;
}
function reviewUnifiedSignals({symbol,ticks,minimum,evaluate,blocks=[]}={}){
 if(typeof symbol!=='string'||!Array.isArray(ticks)||typeof evaluate!=='function')throw Error('Invalid review inputs');
 if(!Number.isFinite(minimum)||minimum<0||minimum>100)return {decision:null,diagnostic:null};
 const votes=new Map(),groups=validBlocks(blocks)?[...GROUPS,['custom']]:GROUPS,conflictingFamilies=new Set();
 let below=0,inactive=0,conflicting=0;
 for(const group of groups){
  const groupVotes=new Map();let hadBelow=false,hadSignal=false;
  for(const strategy of group){
   if(strategy==='boom_crash'&&!/^(BOOM|CRASH)/.test(symbol))continue;
   const d=evaluate(symbol,strategy,ticks,strategy==='custom'?blocks:[]);
   if(!d||!Number.isFinite(d.win)||!['DIGITOVER','DIGITUNDER','DIGITDIFF','DIGITMATCH','DIGITEVEN','DIGITODD','CALL','PUT'].includes(d.type))continue;
   const barrier=['DIGITOVER','DIGITUNDER','DIGITDIFF','DIGITMATCH'].includes(d.type)?d.barrier:null;
   if(barrier!==null&&(!Number.isInteger(barrier)||barrier<0||barrier>9))continue;
   const duration=d.duration||5;if(!Number.isInteger(duration)||duration<1||duration>5)continue;
   hadSignal=true;if(d.win<minimum){hadBelow=true;continue;}
   const key=JSON.stringify([d.type,barrier,duration]),existing=groupVotes.get(key);
   if(!existing)groupVotes.set(key,{decision:d,score:d.win,strategies:[strategy]});
   else{existing.score=Math.min(existing.score,d.win);existing.strategies.push(strategy);}
  }
  if(!groupVotes.size){if(hadBelow)below++;else if(!hadSignal)inactive++;continue;}
  const byFamily=new Map();
  for(const [key,vote] of groupVotes){const f=family(JSON.parse(key)[0]);if(!byFamily.has(f))byFamily.set(f,[]);byFamily.get(f).push([key,vote]);}
  for(const [f,choices] of byFamily){
   if(choices.length!==1){conflicting++;conflictingFamilies.add(f);continue;}
   const [key,vote]=choices[0];if(!votes.has(key))votes.set(key,[]);votes.get(key).push(vote);
  }
 }
 const entries=[...votes.entries()],qualified=entries.filter(([,groups])=>groups.length>=2),familyOf=key=>family(JSON.parse(key)[0]);
 const eligible=qualified.filter(([key])=>!conflictingFamilies.has(familyOf(key))&&!entries.some(([other])=>other!==key&&familyOf(other)===familyOf(key)));
 const best=votes.size?Math.max(...entries.map(([,v])=>v.length)):0;let explanation;
 if(qualified.length>1)explanation=`Multiple contracts have qualifying agreements (${qualified.length}); waiting without ranking.`;
 else if(eligible.length===1)explanation=`${eligible[0][1].length} distinct groups agree on one contract; unrelated signals do not block it.`;
 else if(qualified.length)explanation='Qualifying groups disagree within a contract family on direction, barrier or duration.';
 else explanation=`At most ${best} group(s) agree; at least 2 distinct groups must agree.`;
 const diagnostic={sym:symbol,sample:ticks.length,minimum,explanation,below,inactive,conflicting};
 if(qualified.length!==1||eligible.length!==1)return {decision:null,diagnostic};
 const groupVotes=eligible[0][1],d=groupVotes[0].decision;
 return {decision:{...d,win:Math.min(...groupVotes.map(v=>v.score)),reason:`Unified agreement: ${groupVotes.length} distinct logic groups; ${groupVotes.flatMap(v=>v.strategies).join(', ')}. Not a forecast.`},diagnostic};
}
module.exports={reviewUnifiedSignals};
