'use strict';
// Isolated synthetic strategy parity experiment. No feed, broker, account,
// order or authorization. Input validation cannot establish live provenance,
// continuity, freshness or safety. Not for real-account use.
const SUPPORTED=new Set(['rsi','boom_crash','digit_ensemble','one_tick_momentum','macd_cross','bb_squeeze']);
function rsi(a){if(a.length<15)return null;let g=0,l=0;for(let i=a.length-14;i<a.length;i++){const d=a[i]-a[i-1];if(d>0)g+=d;else l-=d;}if(l===0)return g===0?50:100;const rs=(g/14)/(l/14);return 100-100/(1+rs);}
function macd(a){
 if(a.length<34)return null;
 const values=[];let e12=a[0],e26=a[0];
 for(let i=1;i<a.length;i++){e12+=(a[i]-e12)*(2/13);e26+=(a[i]-e26)*(2/27);if(i>=25)values.push(e12-e26);}
 if(values.length<9)return null;
 let signal=values.slice(0,9).reduce((x,y)=>x+y,0)/9;
 for(let i=9;i<values.length;i++)signal+=(values[i]-signal)*(2/10);
 const line=values[values.length-1];return {hist:line-signal};
}
function bands(a){if(a.length<20)return null;const tail=a.slice(-20),m=tail.reduce((x,y)=>x+y,0)/20,v=tail.reduce((x,y)=>x+(y-m)**2,0)/20,sd=Math.sqrt(v);return {upper:m+2*sd,lower:m-2*sd};}
function reviewIndicatorSignal({strategy,ticks,precision}={}){
 if(!SUPPORTED.has(strategy)||!Array.isArray(ticks)||ticks.length<50||ticks.length>1500||!Number.isInteger(precision)||precision<0||precision>10)return null;
 if(ticks.some(p=>typeof p!=='number'||!Number.isFinite(p)||p<=0||!Number.isSafeInteger(Math.round(p*10**precision))||Number(p.toFixed(precision))!==p))return null;
 let rise=0,fall=0;for(let i=1;i<ticks.length;i++){if(ticks[i]>ticks[i-1])rise++;else if(ticks[i]<ticks[i-1])fall++;}
 const risePct=rise/Math.max(1,ticks.length-1)*100,fallPct=fall/Math.max(1,ticks.length-1)*100;
 if(strategy==='rsi'){
  const r=rsi(ticks);if(r!=null&&r<30)return {type:'CALL',barrier:0,win:100-r,reason:`RSI oversold ${r.toFixed(0)}`};
  if(r!=null&&r>70)return {type:'PUT',barrier:0,win:r,reason:`RSI overbought ${r.toFixed(0)}`};return null;
 }
 if(strategy==='boom_crash'){
  const recent=ticks.slice(-10);if(recent[0]<=0)return null;
  const spike=Math.abs(recent[recent.length-1]-recent[0])/recent[0];
  if(spike>0.002){const down=recent[recent.length-1]>recent[0];return {type:down?'PUT':'CALL',barrier:0,win:down?fallPct:risePct,reason:`Price change ${(spike*100).toFixed(2)}%; score is observed one-tick direction frequency including flat moves`};}return null;
 }
 if(strategy==='digit_ensemble'){
  const digits=ticks.map(p=>Math.abs(Math.round(Number(p)*10**precision))%10),last=digits[digits.length-1];let occurrences=0,evenAfter=0;
  for(let i=0;i<digits.length-1;i++)if(digits[i]===last){occurrences++;if(digits[i+1]%2===0)evenAfter++;}
  const momentum=rsi(ticks);if(occurrences<5||momentum==null||momentum<30||momentum>70)return null;
  const evenPct=digits.filter(d=>d%2===0).length/digits.length*100,evenScore=0.7*(evenAfter/occurrences*100)+0.3*evenPct;
  return evenScore>=50?{type:'DIGITEVEN',barrier:0,win:evenScore,reason:`Ensemble: ${occurrences} transitions after ${last}; RSI filter passed`}:{type:'DIGITODD',barrier:0,win:100-evenScore,reason:`Ensemble: ${occurrences} transitions after ${last}; RSI filter passed`};
 }
 if(strategy==='one_tick_momentum'){
  const recent=ticks.slice(-11);let up=0,down=0;for(let i=1;i<recent.length;i++){if(recent[i]>recent[i-1])up++;else if(recent[i]<recent[i-1])down++;}
  if(up===down)return null;return {type:up>down?'CALL':'PUT',barrier:0,win:100*Math.max(up,down)/(recent.length-1),duration:1,reason:`One-tick momentum: ${up} rises and ${down} falls in the last 10 moves`};
 }
 if(strategy==='macd_cross'){
  const prev=macd(ticks.slice(0,-1)),cur=macd(ticks);if(!prev||!cur)return null;
  if(prev.hist<=0&&cur.hist>0)return {type:'CALL',barrier:0,win:risePct,reason:'MACD crossed above signal; score is observed rise frequency'};
  if(prev.hist>=0&&cur.hist<0)return {type:'PUT',barrier:0,win:fallPct,reason:'MACD crossed below signal; score is observed fall frequency'};return null;
 }
 if(strategy==='bb_squeeze'){
  const prior=ticks.slice(0,-1),band=bands(prior),reference=bands(prior.slice(0,-20));
  if(!band||!reference||reference.upper<=reference.lower||band.upper-band.lower>(reference.upper-reference.lower)*0.8)return null;
  const last=ticks[ticks.length-1];
  if(last>band.upper)return {type:'CALL',barrier:0,win:risePct,reason:'Price broke above previous bands after a relative squeeze'};
  if(last<band.lower)return {type:'PUT',barrier:0,win:fallPct,reason:'Price broke below previous bands after a relative squeeze'};return null;
 }
 return null;
}
module.exports={reviewIndicatorSignal};
