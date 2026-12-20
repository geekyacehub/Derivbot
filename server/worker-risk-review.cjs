'use strict';
// Isolated, read-only review of SYNTHETIC worker inputs; never sends orders or
// grants trading permission. Caller-provided flags/timestamps/quotes are NOT
// trusted evidence. This does not establish ownership, real consent, source or
// freshness of market data, authoritative settlement, leases, broker contract
// terms, account-wide risk, or protection from browser-direct/stale-worker buys.
// Do not deploy or use with real trading. Independent review and integration
// against verified data and durable accounting remain required.
const MAX_MONEY=1000000000,MAX_AGE_MS=10000;
const ACCOUNT=/^[A-Z0-9][A-Z0-9_-]{0,63}$/;
const SYMBOL=/^[A-Za-z0-9_.-]{1,64}$/;
const TERMS=/^[A-Za-z0-9_.:-]{1,128}$/;
const integer=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const money=x=>integer(x,0,MAX_MONEY);
const signedMoney=x=>integer(x,-MAX_MONEY,MAX_MONEY);
const answer=(state,reason)=>Object.freeze({state,reason});
function reviewWorkerRisk(input){
 if(!input||typeof input!=='object'||!['demo','real'].includes(input.mode)||input.currency!=='USD'||typeof input.accountId!=='string'||!ACCOUNT.test(input.accountId)||typeof input.symbol!=='string'||!SYMBOL.test(input.symbol)||!money(input.stakeCents)||input.stakeCents===0||!money(input.balanceCents)||!signedMoney(input.sessionPnlCents)||!money(input.stopLossCents)||input.stopLossCents===0||!money(input.riskLossLimitCents)||input.riskLossLimitCents===0||!integer(input.lossStreak,0,1000000)||!integer(input.nowMs,0,Number.MAX_SAFE_INTEGER)||typeof input.realConfirmed!=='boolean'||typeof input.sessionActive!=='boolean'||typeof input.leaseValid!=='boolean'||typeof input.hasBlockingOrder!=='boolean')return answer('hold','invalid-input');
 if(input.sessionPnlCents>=1000)return answer('stop','take-profit');
 if(input.lossStreak>=2)return answer('stop','consecutive-losses');
 if(input.sessionPnlCents<=-input.stopLossCents||input.sessionPnlCents<=-input.riskLossLimitCents)return answer('stop','loss-limit');
 if(input.mode==='real'&&(!input.realConfirmed||input.stakeCents!==100))return answer('hold','real-confirmation-or-stake');
 if(!input.sessionActive||!input.leaseValid)return answer('hold','session-or-lease');
 if(input.hasBlockingOrder)return answer('hold','unresolved-order');
 if(input.stakeCents>input.balanceCents||input.stakeCents>input.stopLossCents+input.sessionPnlCents||input.stakeCents>input.riskLossLimitCents+Math.min(0,input.sessionPnlCents))return answer('hold','stake-or-loss-budget');
 const scan=input.scan,quote=input.quote;
 if(!scan||!quote||typeof scan!=='object'||typeof quote!=='object'||scan.accountId!==input.accountId||quote.accountId!==input.accountId||scan.symbol!==input.symbol||quote.symbol!==input.symbol||typeof scan.termsKey!=='string'||!TERMS.test(scan.termsKey)||quote.termsKey!==scan.termsKey||scan.passed!==true||!integer(scan.atMs,0,Number.MAX_SAFE_INTEGER)||!integer(quote.atMs,0,Number.MAX_SAFE_INTEGER)||quote.stakeCents!==input.stakeCents||quote.currency!==input.currency||!money(quote.profitCents))return answer('hold','missing-or-mismatched-scan-or-quote');
 // Ten seconds is an experimental conservative maximum, not evidence of a
 // fresh feed or a broker guarantee. Quote must follow this particular scan.
 if(scan.atMs>input.nowMs||quote.atMs>input.nowMs||quote.atMs<scan.atMs||input.nowMs-scan.atMs>MAX_AGE_MS||input.nowMs-quote.atMs>MAX_AGE_MS)return answer('hold','stale-scan-or-quote');
 if(quote.profitCents<(input.mode==='real'?50:9))return answer('hold','quoted-profit');
 return answer('review','synthetic-checks-only-not-trading-permission');
}
module.exports={reviewWorkerRisk};
