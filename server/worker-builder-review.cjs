'use strict';
// Synthetic signal-parity experiment only, not a worker or trading path. Risk
// blocks are not evaluated here; their real effects need separate coordination.
// Validation of caller-supplied data does not establish feed origin or freshness.
const CONDITIONS=new Set(['digit_over','digit_under','even','odd','streak','rsi']);
const ACTIONS=new Set(['buy_over','buy_under','buy_even','buy_odd']);
const RISKS=new Set(['martingale','stop']);
function validBuilderBlocks(blocks){
 return Array.isArray(blocks)&&blocks.length>0&&blocks.length<=50&&blocks.every(k=>typeof k==='string'&&(CONDITIONS.has(k)||ACTIONS.has(k)||RISKS.has(k)))&&blocks.filter(k=>ACTIONS.has(k)).length===1;
}
function rsi(ticks){
 if(ticks.length<15)return null;
 let gain=0,loss=0;for(let i=ticks.length-14;i<ticks.length;i++){const d=ticks[i]-ticks[i-1];if(d>0)gain+=d;else loss-=d;}
 if(loss===0)return gain===0?50:100;
 const rs=(gain/14)/(loss/14);return 100-100/(1+rs);
}
function reviewBuilderSignal({ticks,precision,blocks}={}){
 if(!validBuilderBlocks(blocks)||!Array.isArray(ticks)||ticks.length<50||ticks.length>1500||!Number.isInteger(precision)||precision<0||precision>10)return null;
 for(let i=0;i<ticks.length;i++){const p=ticks[i];if(typeof p!=='number'||!Number.isFinite(p)||p<=0||!Number.isSafeInteger(Math.round(p*10**precision))||Number(p.toFixed(precision))!==p)return null;}
 const digits=ticks.map(p=>Math.abs(Math.round(Number(p)*10**precision))%10),n=digits.length,d=digits[n-1],freq=Array(10).fill(0);
 digits.forEach(digit=>freq[digit]++);
 let streak=0;for(let i=n-1;i>=0&&digits[i]===d;i--)streak++;
 for(const k of blocks){
  if(k==='digit_over'&&!(d>5))return null;
  if(k==='digit_under'&&!(d<5))return null;
  if(k==='even'&&d%2!==0)return null;
  if(k==='odd'&&d%2===0)return null;
  if(k==='streak'&&streak<3)return null;
  if(k==='rsi'){const value=rsi(ticks);if(value==null||(value>=30&&value<=70))return null;}
 }
 const action=blocks.find(k=>ACTIONS.has(k));
 const even=digits.filter(x=>x%2===0).length,less=freq.slice(0,5).reduce((a,b)=>a+b,0),through=less+freq[5];
 const scores={buy_over:(n-through)/n*100,buy_under:less/n*100,buy_even:even/n*100,buy_odd:(n-even)/n*100};
 const types={buy_over:'DIGITOVER',buy_under:'DIGITUNDER',buy_even:'DIGITEVEN',buy_odd:'DIGITODD'};
 return {type:types[action],barrier:5,win:scores[action],reason:'Builder conditions met; score is observed frequency'};
}
module.exports={reviewBuilderSignal,validBuilderBlocks};
