'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const elements=new Map(),store=new Map();let downloaded='',contents='';
function el(id){if(!elements.has(id))elements.set(id,{value:'',textContent:'',innerHTML:'',style:{},classList:{add(){},remove(){}}});return elements.get(id)}
class BlobMock{constructor(chunks){contents=chunks.join('')}}
const document={getElementById:el,addEventListener(){},createElement(){return {click(){downloaded=this.download}}}};
const localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
const ctx=vm.createContext({console,document,localStorage,window:{},Blob:BlobMock,URL:{createObjectURL(){return 'blob:test'},revokeObjectURL(){}},setTimeout(){},clearTimeout(){}});
ctx.sent=0;vm.runInContext(fs.readFileSync('app.js','utf8'),ctx);const run=s=>vm.runInContext(s,ctx);
run("S.connected=true; S.isDemo=true; S.accountId='VRTC1'; S.currency='USD'; S.ws={send(){globalThis.sent++}}; S.auto={...S.auto,mode:'account',accountId:'VRTC1',currency:'USD',sessionId:'session-one'}; S.accountContracts=[{id:'123',accountId:'VRTC1',botSessionId:'session-one',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,status:'OPEN',createdAt:1000},{id:'124',accountId:'VRTC1',botSessionId:'session-one',symbol:'R_75',type:'DIGITODD',currency:'USD',stake:2,status:'SETTLED',profit:-0.75,createdAt:2000},{id:'125',accountId:'VRTC1',botSessionId:'older',symbol:'R_75',type:'DIGITODD',currency:'USD',stake:1,status:'SETTLED',profit:10,createdAt:3000},{id:'126',accountId:'VRTC2',botSessionId:'session-one',symbol:'R_75',type:'DIGITODD',currency:'USD',stake:1,status:'SETTLED',profit:5,createdAt:4000}]; renderAutoSessionContracts()");
assert.match(el('autoSessionContractStatus').textContent,/2 local record\(s\): 1 open, 1 settled/);assert.match(el('autoSessionContractStatus').textContent,/may be incomplete/);assert.match(el('autoSessionContracts').textContent,/ID 123/);assert.match(el('autoSessionContracts').textContent,/P\/L USD -0\.75/);assert.doesNotMatch(el('autoSessionContracts').textContent,/ID 125|ID 126/);
run('exportAutoSessionContracts()');assert.equal(downloaded,'derivbot-demo-session-contracts.csv');assert.match(contents,/"124"/);assert.match(contents,/"-0.75"/);assert.doesNotMatch(contents,/VRTC1|"125"|"126"/);assert.equal(ctx.sent,0);
run("S.uncertainOrder={accountId:'VRTC1'}; renderAutoSessionContracts()");assert.match(el('autoSessionContractStatus').textContent,/uncertain/);run('exportAutoSessionContracts()');assert.match(contents,/"Local session records; may be incomplete","yes"/);
run("S.uncertainOrder=null; S.currency='EUR'; renderAutoSessionContracts()");assert.match(el('autoSessionContractStatus').textContent,/same demo account/);assert.equal(el('autoSessionContracts').textContent,'');
run("S.currency='USD'; S.isDemo=false; renderAutoSessionContracts()");assert.equal(el('autoSessionContracts').textContent,'');
run("S.isDemo=true; S.accountContracts[0].currency='EUR'; renderAutoSessionContracts()");assert.match(el('autoSessionContractStatus').textContent,/different currency/);downloaded='';run('exportAutoSessionContracts()');assert.equal(downloaded,'');
run("S.accountContracts[0].currency='USD'; S.accountContracts.push({...S.accountContracts[0],id:'0123'}); renderAutoSessionContracts()");assert.match(el('autoSessionContractStatus').textContent,/duplicated/);
run("S.accountContracts.pop(); S.accountContracts[1].symbol='=danger'; exportAutoSessionContracts()");assert.match(contents,/"'=danger"/,'CSV formula injection protection');
run("S.accountContracts=[]; renderAutoSessionContracts()");assert.match(el('autoSessionContracts').textContent,/No locally tracked/);downloaded='';run('exportAutoSessionContracts()');assert.equal(downloaded,'');
run("S.auto.sessionId=''; renderAutoSessionContracts()");assert.match(el('autoSessionContractStatus').textContent,/No demo account session/);assert.equal(ctx.sent,0);
console.log('Local demo session contract view and export checks passed');
