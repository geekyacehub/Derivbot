'use strict';
// Test-only in-memory feed gate. It does not connect to a provider, verify data
// provenance, determine broker time, detect missing/duplicate ticks or authorize
// a trade. Both clocks and every tick are caller-supplied. No production use.
const MAX_AGE_MS=10000, MAX_FUTURE_MS=2000, MAX_CLOCK_DRIFT_MS=1000, LIMIT=1500;
const SYMBOL=/^[A-Za-z0-9_.-]{1,64}$/;
const validClock=x=>Number.isSafeInteger(x)&&x>=0;
function createSyntheticTickGate(symbol){
 if(typeof symbol!=='string'||!SYMBOL.test(symbol))throw new TypeError('Invalid symbol');
 let ticks=[],precision=null,lastEpoch=null,lastReceipt=null,lastClock=null,halted=null;
 function halt(reason){halted=reason;ticks=[];precision=null;lastEpoch=null;lastReceipt=null;return Object.freeze({state:'halted',reason});}
 function checkClock(clock){
  if(!clock||!validClock(clock.wallMs)||!validClock(clock.monotonicMs))return 'invalid-clock';
  if(lastClock){
   const wallDelta=clock.wallMs-lastClock.wallMs,monoDelta=clock.monotonicMs-lastClock.monotonicMs;
   if(wallDelta<0||monoDelta<0||Math.abs(wallDelta-monoDelta)>MAX_CLOCK_DRIFT_MS)return 'clock-discontinuity';
  }
  lastClock={wallMs:clock.wallMs,monotonicMs:clock.monotonicMs};return null;
 }
 function current(clock){
  const problem=checkClock(clock);if(problem)return halt(problem);
  if(lastReceipt===null)return Object.freeze({state:'collecting',count:0});
  const receiptAge=clock.monotonicMs-lastReceipt,brokerAge=clock.wallMs-lastEpoch*1000;
  if(receiptAge>MAX_AGE_MS||brokerAge>MAX_AGE_MS||brokerAge< -MAX_FUTURE_MS)return halt('stale-or-future-tick');
  if(ticks.length<50)return Object.freeze({state:'collecting',count:ticks.length});
  return Object.freeze({state:'sample',symbol,precision,ticks:Object.freeze(ticks.slice()),lastEpoch,receiptAgeMs:receiptAge,notice:'synthetic-only-not-trading-permission'});
 }
 function push(tick,clock){
  if(halted)return Object.freeze({state:'halted',reason:halted});
  const problem=checkClock(clock);if(problem)return halt(problem);
  if(lastReceipt!==null&&clock.monotonicMs-lastReceipt>MAX_AGE_MS)return halt('receipt-gap');
  if(!tick||typeof tick!=='object'||tick.symbol!==symbol||!Number.isInteger(tick.precision)||tick.precision<0||tick.precision>10||typeof tick.quote!=='number'||!Number.isFinite(tick.quote)||tick.quote<=0||!Number.isSafeInteger(Math.round(tick.quote*10**tick.precision))||Number(tick.quote.toFixed(tick.precision))!==tick.quote)return halt('invalid-tick');
  if(!Number.isSafeInteger(tick.epoch)||tick.epoch<0||tick.epoch>Math.floor(Number.MAX_SAFE_INTEGER/1000))return halt('invalid-epoch');
  if(precision!==null&&precision!==tick.precision)return halt('precision-changed');
  if(lastEpoch!==null&&tick.epoch<lastEpoch)return halt('out-of-order');
  const age=clock.wallMs-tick.epoch*1000;if(age>MAX_AGE_MS||age< -MAX_FUTURE_MS)return halt('stale-or-future-tick');
  precision=tick.precision;lastEpoch=tick.epoch;lastReceipt=clock.monotonicMs;
  ticks.push(tick.quote);if(ticks.length>LIMIT)ticks.shift();
  return Object.freeze({state:'collecting',count:ticks.length});
 }
 function snapshot(clock){if(halted)return Object.freeze({state:'halted',reason:halted});return current(clock);}
 function disconnect(){if(halted)return Object.freeze({state:'halted',reason:halted});return halt('disconnected');}
 return Object.freeze({push,snapshot,disconnect});
}
module.exports={createSyntheticTickGate};
