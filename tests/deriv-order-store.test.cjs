'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {createDerivOrderStore,MAX_ORDER_STAKE,DAILY_LOSS_CAP}=require('../server/deriv-order-store.cjs');
let connects=0;
const store=createDerivOrderStore({db:{query:async()=>({rows:[]}),connect:async()=>{connects++;throw Error('DB should not be used for invalid input');}}});
const base=()=>({
 accountId:'VRTC123',mode:'demo',idempotencyKey:crypto.randomBytes(32).toString('base64url'),currency:'USD',
 symbol:'R_75',contractType:'DIGITOVER',duration:1,barrier:'5',requestedAmount:1,proposalId:'proposal-123',
 askPrice:0.5,quoteExpiresAtMs:Date.now()+30_000
});
(async()=>{
 // The published caps are what the client prints, so pin them here: 1.00 per
 // routed order and 10.00 gross buy exposure per UTC day.
 assert.equal(MAX_ORDER_STAKE,'1');
 assert.equal(DAILY_LOSS_CAP,'10');
 assert.throws(()=>createDerivOrderStore({db:{query:async()=>({rows:[]})}}),/Transaction-capable/);
 const valid=base();
 const bad=[
  null,{}, {...valid,accountId:'../../evil'}, {...valid,accountId:'bad/account'},
  {...valid,mode:'virtual'}, {...valid,idempotencyKey:'short'}, {...valid,idempotencyKey:'!'.repeat(43)},
  {...valid,currency:'usd'}, {...valid,symbol:'R_75/evil'}, {...valid,contractType:'MULTUP'},
  {...valid,duration:1.5}, {...valid,duration:1001}, {...valid,barrier:'10'}, {...valid,barrier:undefined},
  {...valid,contractType:'CALL',barrier:'5'}, {...valid,requestedAmount:0}, {...valid,requestedAmount:1.01}, {...valid,requestedAmount:1_000_000.01},
  {...valid,requestedAmount:'1e3'}, {...valid,requestedAmount:'0.000000001'}, {...valid,askPrice:2.01},
  {...valid,proposalId:'contains space'}, {...valid,proposalId:'line\nbreak'},
  {...valid,quoteExpiresAtMs:Date.now()-1}, {...valid,quoteExpiresAtMs:Date.now()+61_000},
  {...valid,quoteExpiresAtMs:1.5}, {...valid,access_token:'private'}
 ];
 for(const input of bad)await assert.rejects(()=>store.prepare(input),undefined,`invalid input accepted: ${JSON.stringify(input)}`);
 await assert.rejects(()=>store.markSubmitting({accountId:'VRTC123',orderId:'bad'}));
 await assert.rejects(()=>store.cancelBeforeSend({accountId:'vrtc123',orderId:'bad'}));
 await assert.rejects(()=>store.markUncertain({accountId:'VRTC123',orderId:'bad'}));
 await assert.rejects(()=>store.markAccepted({accountId:'VRTC123',orderId:'bad',contractId:'1'}));
 await assert.rejects(()=>store.markAccepted({accountId:'VRTC123',orderId:'11111111-1111-4111-8111-111111111111',contractId:'0'}));
 await assert.rejects(()=>store.markSettled({accountId:'VRTC123',orderId:'11111111-1111-4111-8111-111111111111',contractId:'1; DROP'}));
 assert.equal(connects,0,'invalid or unsafe input is rejected before opening a database connection');
 // Audit 148: the daily gross-buy cap protects real money, so the ledger applies it to
 // a real account and reports budgetLimited:true; a virtual account has none to protect,
 // so the same 14.00 of exposure is accepted there and only the per-order cap stands.
 const spentRows=[{spent:'14'}];
 const fakeClient=()=>({release(){},query:async(sql)=>{
   if(/COALESCE\(SUM/.test(sql))return {rows:[{spent:'14'}]};
   if(/INSERT INTO/.test(sql))return {rows:[{order_id:'11111111-1111-4111-8111-111111111111',account_id:'VRTC1',mode:'demo',state:'prepared',currency:'USD',symbol:'R_75',contract_type:'DIGITOVER',duration:1,barrier:5,requested_amount:'1',proposal_id:'p',ask_price:'1',quote_expires_ms:String(Date.now()+20000),contract_id:null,created_at:new Date(),updated_at:new Date(),settled_at:null}]};
   return {rows:[]};
 }});
 const fakeDb=mode=>({connect:async()=>fakeClient(),query:async(sql,params)=>({rows:(params&&params[1]==='demo')?spentRows:spentRows})});
 const demoStore=createDerivOrderStore({db:fakeDb('demo')});
 const demoStatus=await demoStore.riskStatus({accountId:'VRTC1',mode:'demo',currency:'USD'});
 assert.equal(demoStatus.budgetLimited,false,'a demo account is told the day is not a limit: '+JSON.stringify(demoStatus));
 assert.equal(demoStatus.dailyUsed,'14','with the routed stake still reported');
 const demoOrder=await demoStore.prepare({...base(),accountId:'VRTC1',mode:'demo'});
 assert.equal(demoOrder.ok,true,'a demo order past 10.00 of exposure is still accepted: '+JSON.stringify(demoOrder));
 const realStore=createDerivOrderStore({db:fakeDb('real')});
 const realStatus=await realStore.riskStatus({accountId:'CR1',mode:'real',currency:'USD'});
 assert.equal(realStatus.budgetLimited,true,'a real account keeps the daily cap');
 assert.equal(realStatus.dailyRemaining,'0','and it is spent once 10.00 has been routed');
 const realOrder=await realStore.prepare({...base(),accountId:'CR1',mode:'real'});
 assert.equal(realOrder.ok,false,'and a real order past the cap is refused');
 assert.equal(realOrder.error,'daily-loss-limit');
 console.log('Deriv order intent store input and fail-closed checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
