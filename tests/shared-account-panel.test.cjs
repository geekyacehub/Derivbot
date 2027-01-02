'use strict';
// Main-app integration remains disabled by default; no real credentials or trades.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8'),source=fs.readFileSync('app.js','utf8');
assert.match(html,/id="sharedAccountPanel" data-enabled="false" hidden/);
const fragment=source.slice(source.indexOf('function initSharedAccountPanel()'));
// The panel is evaluated on its own, so the statement limits it pages with are
// carried over from the app rather than re-typed here.
const statementLimits={};
for(const name of ['DERIV_STATEMENT_LIMIT','DERIV_STATEMENT_MAX_OFFSET']){
 const match=source.match(new RegExp(`\\b${name}=(\\d[\\d_]*)`));
 assert.ok(match,`${name} must be declared in app.js`);
 statementLimits[name]=Number(match[1].replace(/_/g,''));
}
// countedNoun is the app's shared "count plus noun" formatter; the history status
// line uses it, so take it from app.js rather than re-typing it here.
const countedSource=source.match(/function countedNoun\(n,one,many\)\{[\s\S]*?\n\}/);
assert.ok(countedSource,'countedNoun must be declared in app.js');
const prelude=`const DERIV_STATEMENT_LIMIT=${statementLimits.DERIV_STATEMENT_LIMIT},DERIV_STATEMENT_MAX_OFFSET=${statementLimits.DERIV_STATEMENT_MAX_OFFSET};\n${countedSource[0]}\n`;
function makeElement(){return {dataset:{},hidden:true,disabled:true,textContent:'',value:'',href:'',download:'',children:[],events:{},addEventListener(name,fn){this.events[name]=fn;},replaceChildren(){this.children=[];},appendChild(item){this.children.push(item);},click(){this.clicked=true;},remove(){this.removed=true;}};}
async function run(enabled,replies){
 const ids=['sharedAccountPanel','sharedAccountStatus','sharedAccountMessage','sharedAccountList','sharedSignin','sharedLink','sharedUnlink','sharedSignout','sharedRefresh','sharedSigninForm','sharedLinkForm','sharedStreamAccount','sharedStreamOpen','sharedStreamClose','sharedStreamStatus','sharedHistoryFrom','sharedHistoryTo','sharedHistoryLoad','sharedHistoryNewer','sharedHistoryOlder','sharedHistoryExport','sharedHistoryStatus','sharedHistoryList'];
 const nodes=Object.fromEntries(ids.map(id=>[id,makeElement()]));nodes.sharedAccountPanel.dataset.enabled=String(enabled);
 const calls=[],sockets=[],timers=new Map(),downloads=[],blobs=[],revoked=[];let timerId=0;const document={body:{appendChild:item=>downloads.push(item)},getElementById:id=>nodes[id]||null,createElement:()=>makeElement(),addEventListener(){}};
 class TestURL extends URL{static createObjectURL(blob){const href=`blob:test-${blobs.length+1}`;blobs.push({href,blob});return href;}static revokeObjectURL(href){revoked.push(href);}}
 class MockWebSocket{
  constructor(url){this.url=url;this.sent=[];this.events={};this.readyState=1;sockets.push(this);}
  addEventListener(name,fn){(this.events[name]||(this.events[name]=[])).push(fn);}
  emit(name,event={}){for(const fn of this.events[name]||[])fn(event);}
  send(value){this.sent.push(value);}
  close(code,reason){this.closeCode=code;this.closeReason=reason;this.readyState=3;this.emit('close');}
 }
 const window={confirm:()=>true,location:{href:'https://app.example/connect',hash:''},history:{replaceState(){}},addEventListener(){}};
 const ctx=vm.createContext({document,window,WebSocket:MockWebSocket,URL:TestURL,Blob,Date,clearTimeout:id=>timers.delete(id),setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn:()=>{timers.delete(id);fn();},ms});return id;},fetch:async(url,options)=>{calls.push([url,options]);const r=replies.shift();if(!r)throw Error('unexpected request');if(r.reject)throw Error('offline');return {ok:r.status>=200&&r.status<300,status:r.status,json:async()=>r.body};}});
 vm.runInContext(prelude+fragment,ctx);ctx.initSharedAccountPanel();
 const settle=async()=>{for(let i=0;i<12;i++)await new Promise(resolve=>setImmediate(resolve));};
 await settle();return {nodes,calls,sockets,timers,downloads,blobs,revoked,settle};
}
(async()=>{
 let x=await run(false,[]);assert.equal(x.calls.length,0);assert.equal(x.nodes.sharedAccountPanel.hidden,true);
 x=await run(true,[{status:200,body:{authenticated:false}}]);assert.equal(x.nodes.sharedAccountPanel.hidden,false);assert.equal(x.nodes.sharedSignin.disabled,false);assert.equal(x.nodes.sharedLink.disabled,true);assert.deepEqual(x.calls.map(c=>c[0]),['/login/session']);
 let prevented=false;x.nodes.sharedLinkForm.events.submit({preventDefault(){prevented=true;}});assert.equal(prevented,true);
 x=await run(true,[{status:200,body:{authenticated:true}},{status:401,body:{error:'Deriv authorization required.'}}]);assert.equal(x.nodes.sharedLink.disabled,false);assert.equal(x.nodes.sharedSignout.disabled,false);
 x=await run(true,[{status:200,body:{authenticated:true}},{status:200,body:{accounts:[{accountId:'VRTC123',mode:'demo',currency:'USD',balance:12.34},{accountId:'CR123',mode:'real',currency:'USD',balance:321.5}]}}]);
 assert.equal(x.nodes.sharedAccountList.children.length,2);assert.match(x.nodes.sharedAccountList.children[0].textContent,/Demo · VRTC123 · balance USD 12\.34/);assert.match(x.nodes.sharedAccountList.children[1].textContent,/Real · CR123 · balance USD 321\.5/);assert.match(x.nodes.sharedAccountStatus.textContent,/snapshot received .* local time.*read-only/);assert.match(x.nodes.sharedAccountStatus.textContent,/not connected/);
 assert.equal(x.nodes.sharedStreamAccount.children.length,3);assert.equal(x.nodes.sharedStreamAccount.value,'0');assert.equal(x.nodes.sharedStreamOpen.disabled,false);
 x.nodes.sharedStreamOpen.events.click();assert.equal(x.sockets.length,1);assert.equal(x.sockets[0].url,'wss://app.example/shared/stream');
 x.sockets[0].emit('open');assert.deepEqual(JSON.parse(x.sockets[0].sent[0]),{accountId:'VRTC123',mode:'demo'});
 x.sockets[0].emit('message',{data:JSON.stringify({type:'ready',account:{accountId:'VRTC123',mode:'demo',currency:'USD',balance:12.34}})});
 assert.deepEqual(JSON.parse(x.sockets[0].sent[1]),{ticks:'R_75',subscribe:1,req_id:1});
 x.sockets[0].emit('message',{data:JSON.stringify({req_id:1,tick:{symbol:'R_75',quote:100.01}})});assert.match(x.nodes.sharedStreamStatus.textContent,/Read-only market price.*R_75.*100\.01.*received .* local time.*No orders sent/);
 assert.doesNotMatch(x.nodes.sharedStreamStatus.textContent,/USD/);assert.equal([...x.timers.values()].at(-1).ms,10000);assert.equal(x.nodes.sharedHistoryLoad.disabled,false);
 x.nodes.sharedHistoryFrom.value='2023-11-14';x.nodes.sharedHistoryTo.value='2023-11-14';x.nodes.sharedHistoryLoad.events.click();const initial=JSON.parse(x.sockets[0].sent[2]);assert.deepEqual(initial,{statement:1,limit:100,offset:0,date_to:1700006399,req_id:2,date_from:1699920000});assert.equal('buy' in initial,false);
 const pageRows=Array.from({length:98},(_,i)=>({action:'deposit',amount:50,time:1700000000,contractId:'',transactionId:String(300+i)}));pageRows.push({action:'buy',amount:-1.5,time:1700000000,contractId:'123',transactionId:'201'},{action:'sell',amount:2,time:1700000001,contractId:'123',transactionId:'202'});
 x.sockets[0].emit('message',{data:JSON.stringify({req_id:2,statement:{transactions:pageRows}})});assert.equal(x.nodes.sharedHistoryList.children.length,100);assert.match(x.nodes.sharedHistoryList.children[0].textContent,/deposit · USD 50 · transaction 300/);assert.match(x.nodes.sharedHistoryList.children[98].textContent,/buy · USD -1\.5 · contract 123 · transaction 201/);assert.match(x.nodes.sharedHistoryList.children[99].textContent,/sell · USD 2 · contract 123 · transaction 202/);assert.match(x.nodes.sharedHistoryStatus.textContent,/Demo · Deriv statement \(2023-11-14 to 2023-11-14 UTC\) page starting at transaction 1, 100 records .*manual versus automated/);assert.equal(x.nodes.sharedHistoryOlder.disabled,false);assert.equal(x.nodes.sharedHistoryExport.disabled,false);
 x.nodes.sharedHistoryExport.events.click();assert.equal(x.downloads.length,1);assert.equal(x.downloads[0].href,'blob:test-1');assert.match(x.downloads[0].download,/^deriv-demo-statement-2023-11-14-to-2023-11-14-page-1\.csv$/);assert.equal(x.downloads[0].clicked,true);assert.equal(x.downloads[0].removed,true);
 const bytes=new Uint8Array(await x.blobs[0].blob.arrayBuffer());assert.deepEqual([...bytes.slice(0,3)],[239,187,191]);const csv=await x.blobs[0].blob.text();assert.match(csv,/"demo","VRTC123","USD","2023-11-14T22:13:20\.000Z","buy","-1\.5","123","201"/);assert.match(csv,/"demo","VRTC123","USD","2023-11-14T22:13:21\.000Z","sell","2","123","202"/);assert.match(csv,/"demo","VRTC123","USD","2023-11-14T22:13:20\.000Z","deposit","50","","300"/);assert.doesNotMatch(csv,/manual|automated/);assert.match(x.nodes.sharedHistoryStatus.textContent,/CSV exported locally; this download contains only the loaded page/);
 const releaseUrl=[...x.timers.values()].find(timer=>timer.ms===0);assert.ok(releaseUrl);releaseUrl.fn();assert.deepEqual(x.revoked,['blob:test-1']);
 x.nodes.sharedHistoryOlder.events.click();const older=JSON.parse(x.sockets[0].sent[3]);assert.equal(older.statement,1);assert.equal(older.offset,100);assert.equal(older.date_to,initial.date_to);assert.equal(older.date_from,initial.date_from);assert.equal(older.req_id,3);
 x.sockets[0].emit('message',{data:JSON.stringify({req_id:3,statement:{transactions:[{action:'sell',amount:3,time:1700000002,contractId:'456',transactionId:'203'}]}})});assert.equal(x.nodes.sharedHistoryList.children.length,1);assert.match(x.nodes.sharedHistoryList.children[0].textContent,/sell · USD 3/);assert.equal(x.nodes.sharedHistoryNewer.disabled,false);assert.equal(x.nodes.sharedHistoryOlder.disabled,true);
 x.nodes.sharedHistoryNewer.events.click();const newer=JSON.parse(x.sockets[0].sent[4]);assert.equal(newer.offset,0);assert.equal(newer.date_to,initial.date_to);assert.equal(newer.date_from,initial.date_from);x.sockets[0].emit('message',{data:JSON.stringify({req_id:4,statement:{transactions:[]}})});
 x.nodes.sharedHistoryTo.value='2023-11-15';x.nodes.sharedHistoryTo.events.change();assert.equal(x.nodes.sharedHistoryList.children.length,0);assert.equal(x.nodes.sharedHistoryExport.disabled,true);assert.match(x.nodes.sharedHistoryStatus.textContent,/Date range changed/);
 assert.doesNotMatch(x.sockets[0].sent.join(' '),/buy|sell|proposal/);
 x.nodes.sharedStreamClose.events.click();assert.equal(x.sockets[0].readyState,3);assert.match(x.nodes.sharedStreamStatus.textContent,/closed.*No orders were sent/);assert.equal(x.nodes.sharedStreamOpen.disabled,false);assert.equal(x.nodes.sharedHistoryList.children.length,0);assert.match(x.nodes.sharedHistoryStatus.textContent,/No statement page loaded/);assert.equal(x.timers.size,0);
 x=await run(true,[{status:200,body:{authenticated:true}},{status:200,body:{accounts:[{accountId:'VRTC123',mode:'demo',currency:'USD',balance:100},{accountId:'CR123',mode:'real',currency:'USD',balance:500}]}}]);x.nodes.sharedStreamOpen.events.click();x.sockets[0].emit('open');x.sockets[0].emit('message',{data:JSON.stringify({type:'ready',account:{accountId:'VRTC123',mode:'demo',currency:'USD',balance:100}})});x.sockets[0].emit('message',{data:JSON.stringify({req_id:1,tick:{symbol:'R_75',quote:100.01}})});x.nodes.sharedHistoryLoad.events.click();x.sockets[0].emit('message',{data:JSON.stringify({req_id:2,statement:{transactions:[{action:'deposit',amount:50,time:1700000000,contractId:'',transactionId:'300'}]}})});
 x.nodes.sharedStreamClose.events.click();assert.equal(x.sockets[0].readyState,3);assert.equal(x.nodes.sharedHistoryList.children.length,1);assert.equal(x.nodes.sharedHistoryExport.disabled,false);assert.match(x.nodes.sharedHistoryStatus.textContent,/loaded statement page remains available locally/);assert.equal(x.nodes.sharedHistoryNewer.disabled,true);x.nodes.sharedHistoryExport.events.click();assert.equal(x.downloads.length,1);assert.match(x.downloads[0].download,/^deriv-demo-statement-open-to-\d{4}-\d{2}-\d{2}-page-1\.csv$/);assert.match(await x.blobs[0].blob.text(),/deposit/);
 const releaseAfterClose=[...x.timers.values()].find(timer=>timer.ms===0);assert.ok(releaseAfterClose);releaseAfterClose.fn();assert.equal(x.timers.size,0);x.nodes.sharedStreamAccount.value='1';x.nodes.sharedStreamAccount.events.change();assert.equal(x.nodes.sharedHistoryList.children.length,0);assert.equal(x.nodes.sharedHistoryExport.disabled,true);assert.match(x.nodes.sharedHistoryStatus.textContent,/Account selection changed/);
 x=await run(true,[{status:200,body:{authenticated:true}},{status:200,body:{accounts:[{accountId:'VRTC123',mode:'demo',currency:'USD',balance:100}]}}]);x.nodes.sharedStreamOpen.events.click();x.sockets[0].emit('open');x.sockets[0].emit('message',{data:JSON.stringify({type:'ready',account:{accountId:'VRTC123',mode:'demo',currency:'USD',balance:100}})});
 const stale=[...x.timers.values()].find(timer=>timer.ms===10000);assert.ok(stale);stale.fn();assert.equal(x.sockets[0].readyState,3);assert.match(x.nodes.sharedStreamStatus.textContent,/No fresh R_75 tick.*stale.*no orders were sent/);assert.equal(x.timers.size,0);
 x=await run(true,[{status:200,body:{authenticated:true}},{status:200,body:{accounts:[{accountId:'VRTC123',mode:'demo',currency:'USD',balance:100}]}}]);x.nodes.sharedStreamOpen.events.click();x.sockets[0].emit('open');x.sockets[0].emit('message',{data:JSON.stringify({type:'ready',account:{accountId:'VRTC123',mode:'demo',currency:'USD',balance:100}})});x.nodes.sharedHistoryLoad.events.click();
 const unbounded=JSON.parse(x.sockets[0].sent[2]);assert.equal('date_from' in unbounded,false);assert.equal(Number.isSafeInteger(unbounded.date_to),true);
 const historyTimeout=[...x.timers.values()].find(timer=>timer.ms===12000);assert.ok(historyTimeout);historyTimeout.fn();assert.equal(x.sockets[0].readyState,3);assert.match(x.nodes.sharedHistoryStatus.textContent,/timed out.*Reopen/);assert.equal(x.timers.size,0);
 x=await run(true,[{status:200,body:{authenticated:true}},{status:200,body:{accounts:[{accountId:'VRTC123',mode:'demo',currency:'USD',balance:100}]}}]);x.nodes.sharedStreamOpen.events.click();x.sockets[0].emit('open');x.sockets[0].emit('message',{data:JSON.stringify({type:'ready',account:{accountId:'VRTC123',mode:'demo',currency:'USD',balance:100}})});x.nodes.sharedHistoryFrom.value='2020-02-02';x.nodes.sharedHistoryTo.value='2020-02-01';x.nodes.sharedHistoryLoad.events.click();assert.equal(x.sockets[0].sent.length,2);assert.match(x.nodes.sharedHistoryStatus.textContent,/Start date must be on or before/);
 x=await run(true,[{status:200,body:{authenticated:true}},{status:200,body:{accounts:[{accountId:'<script>',mode:'demo',currency:'USD',balance:100}]}}]);assert.match(x.nodes.sharedAccountStatus.textContent,/unavailable/);assert.equal(x.nodes.sharedAccountList.children.length,0);assert.equal(x.nodes.sharedUnlink.disabled,true);
 x=await run(true,[{status:200,body:{authenticated:true}},{status:200,body:{accounts:[{accountId:'DEMO1',mode:'demo',currency:'USD',balance:'100'}]}}]);assert.match(x.nodes.sharedAccountStatus.textContent,/unavailable/);assert.equal(x.nodes.sharedAccountList.children.length,0);
 x=await run(true,[{reject:true}]);assert.match(x.nodes.sharedAccountStatus.textContent,/unavailable/);assert.equal(x.nodes.sharedSignin.disabled,true);assert.equal(x.nodes.sharedRefresh.disabled,false);
 x=await run(true,[{status:200,body:{authenticated:true}},{status:401,body:{error:'Deriv authorization required.'}},{status:200,body:{authenticated:false}},{status:200,body:{authenticated:false}}]);
 x.nodes.sharedSignout.events.click();await x.settle();assert.equal(x.calls[2][0],'/login/logout');assert.equal(x.calls[2][1].method,'POST');assert.equal(x.nodes.sharedSignin.disabled,false);
 assert.doesNotMatch(fragment,/S\.ws\s*=|S\.token\s*=|S\.connected\s*=/);
 console.log('Disabled-by-default main app shared-account panel checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
