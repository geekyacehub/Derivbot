'use strict';
// Synthetic, isolated strategy-parity experiment. Input validation does not
// establish feed origin, freshness, completeness or authorization. Not a worker
// and not for use with real accounts or orders.
const SUPPORTED=new Set(['titan_ai','over_under','even_odd','matches','rise_fall','step','dcircles','diff_cold','over1_under8','parity_reversal','martingale','dalembert','ai_recovery','speedbot']);
function reviewFrequencySignal({symbol,strategy,ticks,precision}={}){
 if(typeof symbol!=='string'||symbol.length<1||symbol.length>64||!SUPPORTED.has(strategy)||!Array.isArray(ticks)||ticks.length<50||ticks.length>1500||!Number.isInteger(precision)||precision<0||precision>10)return null;
 if(ticks.some(p=>typeof p!=='number'||!Number.isFinite(p)||p<=0||!Number.isSafeInteger(Math.round(p*10**precision))||Number(p.toFixed(precision))!==p))return null;
 const digits=ticks.map(p=>Math.abs(Math.round(p*10**precision))%10),n=digits.length,freq=Array(10).fill(0);
 digits.forEach(d=>freq[d]++);
 const even=digits.filter(d=>d%2===0).length,evenPct=even/n*100,oddPct=(n-even)/n*100;
 const over={},under={},match={};let less=0;
 for(let b=0;b<10;b++){under[b]=less/n*100;less+=freq[b];over[b]=(n-less)/n*100;match[b]=freq[b]/n*100;}
 let rises=0,falls=0;
 for(let i=1;i<ticks.length;i++){if(ticks[i]>ticks[i-1])rises++;else if(ticks[i]<ticks[i-1])falls++;}
 const riseAllPct=rises/Math.max(1,n-1)*100,fallAllPct=falls/Math.max(1,n-1)*100;
 if(strategy==='titan_ai'){
  let best=null;
  for(let b=1;b<=8;b++)for(const candidate of [{type:'DIGITOVER',barrier:b,win:over[b]},{type:'DIGITUNDER',barrier:b,win:under[b]}])if(!best||candidate.win>best.win)best=candidate;
  return {...best,reason:`Titan frequency scan on ${symbol} (${n} ticks; not a forecast)`};
 }
 if(strategy==='over_under'||['martingale','dalembert','ai_recovery','speedbot'].includes(strategy)){
  let best={type:'DIGITOVER',barrier:5,win:50};
  for(let b=0;b<10;b++){if(over[b]>best.win)best={type:'DIGITOVER',barrier:b,win:over[b]};if(under[b]>best.win)best={type:'DIGITUNDER',barrier:b,win:under[b]};}
  const reason=strategy==='over_under'?`Over/Under observed frequency ${best.win.toFixed(1)}% on ${n} ticks`:`${strategy==='ai_recovery'?'AI Recovery':'Speedbot'}: highest observed frequency ${best.win.toFixed(1)}%`;
  return {...best,reason};
 }
 if(strategy==='even_odd')return evenPct>oddPct?{type:'DIGITEVEN',barrier:0,win:evenPct,reason:`Even ${evenPct.toFixed(1)}% vs Odd ${oddPct.toFixed(1)}%`}:{type:'DIGITODD',barrier:0,win:oddPct,reason:`Odd ${oddPct.toFixed(1)}% vs Even ${evenPct.toFixed(1)}%`};
 if(strategy==='matches'){
  const sorted=Object.entries(match).sort((a,b)=>a[1]-b[1]);
  return {type:'DIGITDIFF',barrier:+sorted[0][0],win:100-sorted[0][1],reason:`Coldest digit ${sorted[0][0]} at ${sorted[0][1].toFixed(1)}% — observed non-match ${(100-sorted[0][1]).toFixed(1)}%`};
 }
 if(strategy==='rise_fall'||strategy==='step'){
  if(riseAllPct===fallAllPct)return null;
  return riseAllPct>fallAllPct?{type:'CALL',barrier:0,win:riseAllPct,reason:`Observed rise frequency ${riseAllPct.toFixed(1)}% including flat moves`}:{type:'PUT',barrier:0,win:fallAllPct,reason:`Observed fall frequency ${fallAllPct.toFixed(1)}% including flat moves`};
 }
 if(strategy==='dcircles'||strategy==='diff_cold'){
  const cold=freq.indexOf(Math.min(...freq));
  if(strategy==='dcircles')return {type:'DIGITDIFF',barrier:cold,win:100-freq[cold]/n*100,reason:`D-Circles: least frequent digit ${cold} — Differs`};
  const lastSeen=digits.lastIndexOf(cold),gap=lastSeen===-1?n:n-1-lastSeen;
  if(gap<3)return null;
  return {type:'DIGITDIFF',barrier:cold,win:100-match[cold],reason:`Digit ${cold} appeared in ${match[cold].toFixed(1)}% of observations; gap ${gap}`};
 }
 if(strategy==='over1_under8')return over[1]>=under[8]?{type:'DIGITOVER',barrier:1,win:over[1],reason:'Over 1 observed frequency'}:{type:'DIGITUNDER',barrier:8,win:under[8],reason:'Under 8 observed frequency'};
 if(strategy==='parity_reversal'){
  const parity=digits[n-1]%2;let streak=0;
  for(let i=n-1;i>=0&&digits[i]%2===parity;i--)streak++;
  if(streak<4)return null;
  return parity===0?{type:'DIGITODD',barrier:0,win:oddPct,reason:`${streak} even digits in a row; testing reversal`}:{type:'DIGITEVEN',barrier:0,win:evenPct,reason:`${streak} odd digits in a row; testing reversal`};
 }
 return null;
}
module.exports={reviewFrequencySignal};
