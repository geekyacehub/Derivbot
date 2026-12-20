'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const elements=new Map(),store=new Map();let contents='',downloaded='';
class BlobMock{constructor(chunks){contents=chunks.join('')}}
function el(id){if(!elements.has(id))elements.set(id,{value:'',textContent:'',innerHTML:'',style:{},classList:{add(){},remove(){}}});return elements.get(id);}
const document={getElementById:el,addEventListener(){},createElement(){return {click(){downloaded=this.download}}}};
const localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
const ctx=vm.createContext({console,document,localStorage,window:{},Blob:BlobMock,URL:{createObjectURL(){return 'blob:test'},revokeObjectURL(){}},setTimeout(){},clearTimeout(){}});vm.runInContext(fs.readFileSync('app.js','utf8'),ctx);
const run=s=>vm.runInContext(s,ctx);
run("S.connected=true;S.isDemo=true;S.accountId='VRTC1';S.currency='USD';S.ws={readyState:1,send(){throw Error('History must be read-only')}}; S.accountContracts=[{id:'101',accountId:'VRTC1',currency:'USD',symbol:'R_75',type:'DIGITODD',stake:1,status:'SETTLED',profit:0.5,createdAt:1000,botSessionId:null},{id:'102',accountId:'VRTC1',currency:'USD',symbol:'R_50',type:'DIGITEVEN',stake:1,status:'OPEN',createdAt:2000,botSessionId:'bot'},{id:'103',accountId:'VRTC1',currency:'USD',symbol:'R_50',type:'PUT',stake:1,status:'OPEN',createdAt:3000},{id:'104',accountId:'OTHER',currency:'USD',symbol:'R_50',type:'CALL',stake:1,status:'OPEN',createdAt:4000,botSessionId:null}];renderTradeHistory()");
assert.match(el('tradeHistoryStatus').textContent,/DEMO account/);assert.match(el('tradeHistoryManual').textContent,/ID 101.*P\/L USD 0\.50/);assert.doesNotMatch(el('tradeHistoryManual').textContent,/102|104/);
assert.match(el('tradeHistoryAuto').textContent,/ID 102/);assert.doesNotMatch(el('tradeHistoryAuto').textContent,/101/);assert.match(el('tradeHistoryUnknown').textContent,/ID 103/);
run("S.accountStatement={accountId:'VRTC1',currency:'USD',transactions:[{action:'buy',contractId:'101',amount:-1,time:100},{action:'sell',contractId:'999',amount:2,time:101},{action:'deposit',contractId:'',amount:50,time:102}]};S.statementStatus='loaded';renderTradeHistory()");
assert.match(el('tradeHistoryBroker').textContent,/contract 999/);assert.doesNotMatch(el('tradeHistoryBroker').textContent,/101|deposit/);
assert.match(el('tradeHistoryAllBroker').textContent,/contract 101/);assert.match(el('tradeHistoryAllBroker').textContent,/contract 999/);assert.doesNotMatch(el('tradeHistoryAllBroker').textContent,/deposit/);
run('exportTradeStatementPage()');assert.equal(downloaded,'derivbot-deriv-transactions-page.csv');assert.match(contents,/\"101\"/);assert.match(contents,/\"999\"/);assert.doesNotMatch(contents,/deposit|VRTC1/);
run("S.accountContracts.push({...S.accountContracts[0],id:'0101',botSessionId:'bot'});renderTradeHistory()");
assert.doesNotMatch(el('tradeHistoryManual').textContent,/ID 101/);assert.match(el('tradeHistoryUnknown').textContent,/ID 101/);assert.match(el('tradeHistoryBroker').textContent,/contract 101/);
run("S.accountContracts.pop();S.accountContracts[0].currency='EUR';renderTradeHistory()");assert.match(el('tradeHistoryStatus').textContent,/1 invalid or different-currency/);assert.doesNotMatch(el('tradeHistoryManual').textContent,/ID 101/);assert.match(el('tradeHistoryBroker').textContent,/contract 101/);
run("S.accountContracts[0].currency='USD';S.uncertainOrder={trackingDamaged:true};renderTradeHistory()");assert.match(el('tradeHistoryStatus').textContent,/tracking is unavailable or damaged/);assert.doesNotMatch(el('tradeHistoryManual').textContent,/ID 101/);assert.match(el('tradeHistoryBroker').textContent,/contract 101/);
run("S.uncertainOrder=null;S.accountId='OTHER';renderTradeHistory()");assert.doesNotMatch(el('tradeHistoryManual').textContent,/101/);assert.match(el('tradeHistoryManual').textContent,/104/);assert.match(el('tradeHistoryBroker').textContent,/Load a Deriv/);
downloaded='';run('exportTradeStatementPage()');assert.equal(downloaded,'');
run("S.accountId='VRTC1';S.isDemo=false;verifiedRealConnection=null;renderTradeHistory()");assert.match(el('tradeHistoryStatus').textContent,/Connect a verified/);assert.equal(el('tradeHistoryManual').textContent,'');
run("verifiedRealConnection={ws:S.ws,accountId:'VRTC1',currency:'USD'};renderTradeHistory()");assert.match(el('tradeHistoryStatus').textContent,/REAL account/);assert.match(el('tradeHistoryManual').textContent,/ID 101/);
run("S.connected=false;renderTradeHistory()");assert.equal(el('tradeHistoryManual').textContent,'');assert.equal(el('tradeHistoryBroker').textContent,'');
const html=fs.readFileSync('index.html','utf8');for(const id of ['tradeHistoryPanel','tradeHistoryManual','tradeHistoryAuto','tradeHistoryUnknown','tradeHistoryBroker','tradeHistoryAllBroker','tradeHistoryPageStatus'])assert.ok(html.includes(`id=\"${id}\"`));
console.log('Separated read-only trade history checks passed');
// Date navigation requests only a statement and applies a UTC end-of-day cutoff.
run("S.connected=true; S.isDemo=true; S.accountId='VRTC1'; S.currency='USD'; S.statementRequest=null; globalThis.sent=[]; S.ws={readyState:1,send(s){globalThis.sent.push(JSON.parse(s))}};");
el('tradeHistoryDate').value='2024-02-29';run('loadTradeHistoryDate()');
assert.equal(ctx.sent.length,1);assert.equal(ctx.sent[0].statement,1);assert.equal(ctx.sent[0].offset,0);assert.equal(ctx.sent[0].date_to,Date.parse('2024-02-29T23:59:59Z')/1000);assert.equal('buy' in ctx.sent[0],false);
run('S.statementRequest=null');for(const value of ['','2023-02-29','bad','1960-01-01','9999-12-31']){el('tradeHistoryDate').value=value;run('loadTradeHistoryDate()');}
assert.equal(ctx.sent.length,1);
