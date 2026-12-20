'use strict';
// Synthetic read-only strategy port for isolated parity tests. No live feed,
// connection, order, quote or trading authorization. Valid prices/precision
// supplied by a caller are not proof of broker origin, completeness or freshness.
// Do not use with real accounts; strategy parity and security review are incomplete.
const KINDS={conditional_diff_5:['digit','diff'],conditional_parity_5:['digit','parity'],conditional_over_5:['digit','over-under'],movement_rise_fall_5:['movement','rise-fall'],movement_parity_5:['movement','parity'],movement_over_5:['movement','over-under']};
function reliableQuote(price,precision){
 if(typeof price!=='number'||!Number.isFinite(price)||price<=0||!Number.isInteger(precision)||precision<0||precision>10)return false;
 return Number.isSafeInteger(Math.round(price*10**precision))&&Number(price.toFixed(precision))===price;
}
function reviewConditionalSignal({strategy,ticks,precision}={}){
 if(typeof strategy!=='string'||!Object.hasOwn(KINDS,strategy)||!Array.isArray(ticks)||ticks.length<50||ticks.length>1500||!Number.isInteger(precision)||precision<0||precision>10||ticks.some(t=>!reliableQuote(t,precision)))return null;
 const [kind,family]=KINDS[strategy],lastDigit=p=>Math.abs(Math.round(Number(p)*10**precision))%10,freq=Array(10).fill(0);
 let count=0,rises=0,falls=0,direction=0,current;
 if(kind==='digit'){
  const digits=ticks.map(lastDigit);current=digits.at(-1);
  for(let i=0;i+5<digits.length;i++)if(digits[i]===current){freq[digits[i+5]]++;count++;}
 }else{
  direction=Math.sign(ticks.at(-1)-ticks.at(-2));if(direction===0)return null;
  for(let i=1;i+5<ticks.length;i++){
   if(Math.sign(ticks[i]-ticks[i-1])!==direction)continue;
   const end=ticks[i+5];freq[lastDigit(end)]++;count++;
   if(end>ticks[i])rises++;else if(end<ticks[i])falls++;
  }
 }
 if(count<30)return null;
 const choose=candidates=>{
  candidates.sort((a,b)=>b.hits-a.hits);
  if(candidates.length<2||candidates[0].hits===candidates[1].hits)return null;
  const c=candidates[0],reason=kind==='digit'
   ?`Conditional fifth-tick observations after digit ${current}: ${c.hits}/${count} historical matches. Same feed, overlapping samples; not a forecast.`
   :`After a ${direction>0?'rise':'fall'}: ${c.hits}/${count} historical fifth-tick observations. Same feed, overlapping samples; not a forecast.`;
  return {type:c.type,barrier:c.barrier,duration:5,win:100*c.hits/count,reason};
 };
 if(family==='rise-fall')return choose([{type:'CALL',barrier:0,hits:rises},{type:'PUT',barrier:0,hits:falls}]);
 if(family==='parity'){
  const even=freq.reduce((sum,n,d)=>sum+(d%2===0?n:0),0);
  return choose([{type:'DIGITEVEN',barrier:0,hits:even},{type:'DIGITODD',barrier:0,hits:count-even}]);
 }
 if(family==='diff')return choose(freq.map((n,d)=>({type:'DIGITDIFF',barrier:d,hits:count-n})));
 if(family==='over-under'){
  const candidates=[];
  for(let b=0;b<10;b++){
   if(b<9)candidates.push({type:'DIGITOVER',barrier:b,hits:freq.slice(b+1).reduce((a,n)=>a+n,0)});
   if(b>0)candidates.push({type:'DIGITUNDER',barrier:b,hits:freq.slice(0,b).reduce((a,n)=>a+n,0)});
  }
  return choose(candidates);
 }
 return null;
}
module.exports={reviewConditionalSignal};
