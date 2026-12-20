'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const elements=new Map(),storage=new Map(),timers=new Map();
let timerId=0,downloaded='',csv='';
function el(id){
 if(!elements.has(id)) elements.set(id,{value:'',textContent:'',innerHTML:'',hidden:false,disabled:false,style:{},children:[],classList:{add(){},remove(){},toggle(){}},appendChild(node){this.children.push(node);return node;},replaceChildren(...nodes){this.children=[...nodes];}});
 return elements.get(id);
}
const localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,String(value)),removeItem:key=>storage.delete(key)};
class BlobMock{constructor(parts){csv=parts.join('');}}
function setTimeoutMock(callback,delay){const id=++timerId;timers.set(id,{callback,delay});return id;}
function clearTimeoutMock(id){timers.delete(id);}
const document={getElementById:el,addEventListener(){},createElement(){return {click(){downloaded=this.download;},remove(){}};}};
const URLMock={createObjectURL(){return 'blob:history-test';},revokeObjectURL(){}};
const ctx=vm.createContext({console,document,localStorage,window:{confirm:()=>true},Blob:BlobMock,URL:URLMock,setTimeout:setTimeoutMock,clearTimeout:clearTimeoutMock});
vm.runInContext(fs.readFileSync('app.js','utf8'),ctx);
const run=source=>vm.runInContext(source,ctx);
function runTimer(delay){
 const entry=[...timers.entries()].find(([,timer])=>timer.delay===delay);
 assert.ok(entry,`expected a scheduled ${delay}ms timer`);
 timers.delete(entry[0]);entry[1].callback();
}
function deliver(request,rows){
 run(`handleStatementMessage(${JSON.stringify({req_id:request.req_id,statement:{transactions:rows}})},S.ws)`);
}
function sent(){return ctx.sent;}
run("Date.now=()=>1700000000000;globalThis.sent=[];S.connected=true;S.feed='deriv';S.isDemo=true;S.accountId='DEMO123';S.currency='USD';S.accountContracts=[];S.ws={readyState:1,send(value){sent.push(JSON.parse(value))}};verifiedRealConnection=null;renderTradeHistory()");

run('loadAllDerivTradeHistory()');
const first=sent().at(-1);
assert.deepEqual(JSON.parse(JSON.stringify(first)),{statement:1,limit:100,offset:0,date_to:1700000000,req_id:first.req_id});
const firstRows=[
 {action_type:'buy',amount:-1,contract_id:501,transaction_id:601,transaction_time:1699999900},
 {action_type:'sell',amount:1.5,contract_id:501,transaction_id:602,transaction_time:1699999910},
 ...Array.from({length:97},(_,i)=>({action_type:i%2?'sell':'buy',amount:i%2?1.1:-1,contract_id:510+i,transaction_id:610+i,transaction_time:1699999800-i})),
 {action_type:'deposit',amount:1,transaction_id:799,transaction_time:1699999700}
];
deliver(first,firstRows);
assert.equal(run('S.tradeHistoryScan.scannedRows'),100);
assert.equal(run('S.tradeHistoryScan.transactions.length'),99);
assert.equal(run('S.tradeHistoryScan.status'),'loading');
runTimer(250);
const second=sent().at(-1);
assert.equal(second.statement,1);assert.equal(second.offset,100);assert.equal(second.date_to,first.date_to);
deliver(second,[{action_type:'buy',amount:-2,contract_id:502,transaction_id:801,transaction_time:1699999600},{action_type:'sell',amount:3,contract_id:503,transaction_id:802,transaction_time:1699999500}]);
assert.equal(run('S.tradeHistoryScan.status'),'complete');
assert.equal(run('S.tradeHistoryScan.scannedRows'),102);
assert.equal(run('S.tradeHistoryScan.transactions.length'),101);
assert.match(el('tradeHistoryScanStatus').textContent,/Reached the end of the statement pages/);
assert.match(el('tradeHistoryAllBroker').textContent,/contract 501/);
assert.match(el('tradeHistoryAllBroker').textContent,/contract 502/);
assert.doesNotMatch(el('tradeHistoryAllBroker').textContent,/contract 503|deposit/);
assert.equal(el('tradeHistoryResultsOlder').disabled,false);
run('moveTradeHistoryResults(1)');
assert.match(el('tradeHistoryAllBroker').textContent,/contract 503/);
assert.match(el('tradeHistoryPageStatus').textContent,/101–101 of 101 loaded/);
assert.equal(el('tradeHistoryResultsNewer').disabled,false);
assert.equal(el('tradeHistoryResultsOlder').disabled,true);
assert.equal(sent().some(message=>message.buy||message.proposal||message.sell),false,'history scan must never send orders');
assert.equal(el('tradeHistoryExportAll').disabled,false);
run('exportAllDerivTradeHistory()');
assert.equal(downloaded,'derivbot-deriv-trade-history.csv');
assert.match(csv,/"Demo","2023-11-14T22:11:40\.000Z","buy","USD","-1","501","601"/);
assert.match(csv,/"sell","USD","1\.5","501","602"/);
assert.match(csv,/"buy","USD","-2","502","801"/);
assert.match(csv,/"sell","USD","3","503","802"/);
assert.doesNotMatch(csv,/deposit|DEMO123/);

// Stop during the inter-page pause, then resume exactly at the next offset.
run('loadAllDerivTradeHistory()');
const restart=sent().at(-1);assert.equal(restart.offset,0);
deliver(restart,firstRows);
run('stopAllDerivTradeHistory()');
assert.equal(run('S.tradeHistoryScan.status'),'stopped');
const requestCount=sent().length;
assert.equal([...timers.values()].some(timer=>timer.delay===250),false,'stopping clears the scheduled next-page request');
run('loadAllDerivTradeHistory()');
const resumed=sent().at(-1);
assert.equal(resumed.offset,100,'resume starts after the last complete page');
assert.equal(resumed.date_to,restart.date_to);
run(`handleStatementMessage(${JSON.stringify({req_id:resumed.req_id,error:{code:'PermissionDenied',message:'must-not-be-shown'}})},S.ws)`);
assert.equal(run('S.tradeHistoryScan.status'),'partial');
assert.equal(run('S.tradeHistoryScan.canResume'),true);
assert.match(el('tradeHistoryScanStatus').textContent,/Partial history/);
assert.doesNotMatch(el('tradeHistoryScanStatus').textContent,/must-not-be-shown/);
assert.equal(sent().length,requestCount+1,'a failed page is not retried automatically');
assert.equal(sent().some(message=>message.buy||message.proposal||message.sell),false);

// A repeated broker transaction ID can indicate shifting pages; stop rather than claim complete history.
run('S.tradeHistoryScan=null;loadAllDerivTradeHistory()');
const duplicateFirst=sent().at(-1);
const uniquePage=Array.from({length:100},(_,i)=>({action_type:i===0?'buy':'deposit',amount:i===0?-1:1,contract_id:i===0?9000:'',transaction_id:900+i,transaction_time:1699999000-i}));
deliver(duplicateFirst,uniquePage);runTimer(250);
const duplicateSecond=sent().at(-1),beforeDuplicateResponse=sent().length;
const shiftedPage=[{action_type:'sell',amount:1.5,contract_id:9000,transaction_id:900,transaction_time:1699999100},...Array.from({length:99},(_,i)=>({action_type:'deposit',amount:1,transaction_id:2000+i,transaction_time:1699998000-i}))];
deliver(duplicateSecond,shiftedPage);
assert.equal(run('S.tradeHistoryScan.status'),'partial');
assert.equal(run('S.tradeHistoryScan.canResume'),false);
assert.equal(run('S.tradeHistoryScan.duplicateIds'),1);
assert.match(el('tradeHistoryScanStatus').textContent,/Duplicate transaction IDs/);
assert.equal(sent().length,beforeDuplicateResponse,'a shifted page does not trigger another request');

// Account invalidation clears scanned data and aborts pending callbacks.
run('invalidatePortfolio()');
assert.equal(run('S.tradeHistoryScan'),null);
assert.equal(el('tradeHistoryExportAll').disabled,true);
const html=fs.readFileSync('index.html','utf8');
for(const id of ['tradeHistoryLoadAll','tradeHistoryStopAll','tradeHistoryScanStatus','tradeHistoryExportAll','tradeHistoryResultsControls','tradeHistoryResultsNewer','tradeHistoryResultsOlder']) assert.ok(html.includes(`id="${id}"`));
console.log('Deriv all-history pagination, stop/resume, account isolation and CSV checks passed');
