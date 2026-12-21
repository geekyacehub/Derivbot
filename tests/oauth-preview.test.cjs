'use strict';
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync('server/oauth-preview.js','utf8');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function harness(fetchImpl){
 const elements=new Map(), sockets=[];let clock=100000,interval;
 const el=id=>{if(!elements.has(id))elements.set(id,{value:'',hidden:false,disabled:false,textContent:'',children:[],events:{},addEventListener(name,fn){this.events[name]=fn},querySelector(){return this.button||(this.button={disabled:false})},replaceChildren(){this.children=[];this.value=''},appendChild(child){this.children.push(child)}});return elements.get(id)};
 class WS{constructor(url){this.url=url;this.sent=[];sockets.push(this)}send(data){this.sent.push(JSON.parse(data))}close(){this.closed=true;this.onclose?.()}open(){this.onopen?.()}message(data){this.onmessage?.({data:JSON.stringify(data)})}}
 const document={getElementById:el,createElement:()=>({}),visibilityState:'visible',events:{},addEventListener(name,fn){this.events[name]=fn}};
 const ctx=vm.createContext({document,location:{protocol:'https:',host:'app.example',search:'?status=complete',assign(url){ctx.navigated=url}},URL,history:{replaceState(_a,_b,url){ctx.cleaned=url}},fetch:fetchImpl,WebSocket:WS,setInterval(fn){interval=fn},Date:{now:()=>clock}});
 el('market').value='R_75';vm.runInContext(source,ctx);
 return {el,sockets,ctx,tick:()=>interval(),advance:ms=>{clock+=ms}};
}
(async()=>{
 const calls=[];const h=harness(async(url,opts)=>{calls.push({url,opts});if(url==='/auth/session')return {ok:true,json:async()=>({authenticated:true})};if(url==='/auth/accounts')return {ok:true,json:async()=>({accounts:[{accountId:'DEMO1',mode:'demo',currency:'USD',balance:100}]})};return {ok:true}});
 await settle();assert.equal(h.ctx.cleaned,'/oauth-preview');assert.equal(h.el('accountPanel').hidden,false);assert.equal(h.el('accountSelect').children.length,2);assert.match(h.el('accountSelect').children[1].textContent,/Demo/);assert.doesNotMatch(h.el('accountSelect').children[1].textContent,/Real/);
 h.el('accountSelect').value='0';h.el('connect').events.click();const ws=h.sockets[0];assert.equal(ws.url,'wss://app.example/auth/stream');ws.open();assert.deepEqual(ws.sent[0],{accountId:'DEMO1',mode:'demo'});
 ws.message({type:'ready',account:{accountId:'DEMO1',mode:'demo',currency:'USD'}});assert.deepEqual(ws.sent[1],{ticks:'R_75',subscribe:1,req_id:1});ws.message({type:'ready',account:{accountId:'DEMO1',mode:'demo',currency:'USD'}});assert.equal(ws.sent.length,2,'duplicate ready must not resubscribe');
 ws.message({req_id:2,tick:{symbol:'R_75',quote:111,pip_size:2}});assert.equal(h.el('lastPrice').textContent,'No recent tick received.');
 ws.message({req_id:1,tick:{symbol:'R_75',quote:100.01,pip_size:2},subscription:{id:'s1'}});assert.match(h.el('lastPrice').textContent,/100\.01/);
 ws.message({tick:{symbol:'R_75',quote:999,pip_size:2},subscription:{id:'wrong'}});assert.doesNotMatch(h.el('lastPrice').textContent,/999/);
 ws.message({tick:{symbol:'R_75',quote:100.02,pip_size:2},subscription:{id:'s1'}});assert.match(h.el('lastPrice').textContent,/100\.02/);
 h.advance(10001);h.tick();assert.match(h.el('lastPrice').textContent,/stale/);
 h.el('logout').events.click();await settle();assert.equal(ws.closed,true);assert.equal(h.el('accountPanel').hidden,true);assert.equal(h.el('loginForm').hidden,false);assert.equal(h.el('authStatus').textContent,'Signed out.');assert.equal(ws.sent.some(x=>x.buy),false);assert.equal(calls.some(x=>JSON.stringify(x).includes('token')),false);
 let signedIn=true;const visibility=harness(async url=>({ok:true,json:async()=>url==='/auth/session'?{authenticated:signedIn}:{accounts:[{accountId:'DEMO1',mode:'demo',currency:'USD'}]}}));
 await settle();visibility.el('accountSelect').value='0';visibility.el('connect').events.click();const visibilitySocket=visibility.sockets[0];visibilitySocket.open();
 visibility.ctx.document.events.visibilitychange();await settle();assert.equal(visibility.el('accountSelect').value,'0');assert.equal(visibilitySocket.closed,undefined);
 signedIn=false;visibility.ctx.document.events.visibilitychange();await settle();assert.equal(visibilitySocket.closed,true);assert.equal(visibility.el('accountPanel').hidden,true);assert.equal(visibility.el('loginForm').hidden,false);assert.equal(visibility.el('lastPrice').textContent,'No recent tick received.');
 let available=true;const recheck=harness(async url=>({ok:true,json:async()=>url==='/auth/session'?{authenticated:available}:{accounts:[{accountId:'DEMO1',mode:'demo',currency:'USD'}]}}));
 await settle();recheck.el('accountSelect').value='0';recheck.el('connect').events.click();available=false;recheck.sockets[0].onclose();await settle();assert.equal(recheck.el('accountPanel').hidden,true);assert.equal(recheck.el('loginForm').hidden,false);
 let hasAccount=true;const removed=harness(async url=>({ok:true,json:async()=>url==='/auth/session'?{authenticated:true}:{accounts:hasAccount?[{accountId:'DEMO1',mode:'demo',currency:'USD'}]:[]}}));
 await settle();removed.el('accountSelect').value='0';removed.el('connect').events.click();const removedSocket=removed.sockets[0];hasAccount=false;removed.ctx.document.events.visibilitychange();await settle();assert.equal(removedSocket.closed,true);assert.equal(removed.el('connect').disabled,true);assert.equal(removed.el('authStatus').textContent,'No active accounts were returned.');
 let finishLogout;const duringLogout=harness(async url=>{if(url==='/auth/logout')return new Promise(resolve=>{finishLogout=resolve});return {ok:true,json:async()=>url==='/auth/session'?{authenticated:true}:{accounts:[{accountId:'DEMO1',mode:'demo',currency:'USD'}]}};});
 await settle();duringLogout.el('logout').events.click();duringLogout.ctx.document.events.visibilitychange();await settle();assert.equal(duringLogout.el('accountPanel').hidden,true);finishLogout({ok:true});await settle();assert.equal(duringLogout.el('authStatus').textContent,'Signed out.');
 const disconnected=harness(async url=>({ok:true,json:async()=>url==='/auth/session'?{authenticated:false}:{accounts:[]}}));await settle();assert.equal(disconnected.el('loginForm').hidden,false);assert.equal(disconnected.sockets.length,0);
 const login=harness(async url=>url==='/auth/start'?{ok:true,json:async()=>({authorizationUrl:'https://auth.deriv.com/oauth2/auth?state=test'})}:{ok:true,json:async()=>({authenticated:false})});await settle();let prevented=false;await login.el('loginForm').events.submit({preventDefault(){prevented=true}});assert.equal(prevented,true);assert.equal(login.ctx.navigated,'https://auth.deriv.com/oauth2/auth?state=test');
 const malicious=harness(async url=>url==='/auth/start'?{ok:true,json:async()=>({authorizationUrl:'https://evil.example/oauth2/auth'})}:{ok:true,json:async()=>({authenticated:false})});await settle();await malicious.el('loginForm').events.submit({preventDefault(){}});assert.equal(malicious.ctx.navigated,undefined);assert.equal(malicious.el('loginForm').querySelector('button').disabled,false);assert.match(malicious.el('authStatus').textContent,/Could not start/);
 const bad=harness(async url=>({ok:true,json:async()=>url==='/auth/session'?{authenticated:true}:{accounts:[{accountId:'<img>',mode:'demo',currency:'USD'}]}}));await settle();assert.equal(bad.el('accountPanel').hidden,true);assert.match(bad.el('authStatus').textContent,/unavailable/);
 const realAccount=harness(async url=>({ok:true,json:async()=>url==='/auth/session'?{authenticated:true}:{accounts:[{accountId:'REAL1',mode:'real',currency:'USD'}]}}));await settle();assert.equal(realAccount.el('accountPanel').hidden,true);assert.match(realAccount.el('authStatus').textContent,/unavailable/,'client must fail closed if server ever returns a real account');
 let resolveAccounts, started;const accountStarted=new Promise(resolve=>{started=resolve});
 const race=harness(async url=>{if(url==='/auth/session')return {ok:true,json:async()=>({authenticated:true})};if(url==='/auth/accounts'){started();return new Promise(resolve=>{resolveAccounts=resolve});}return {ok:true};});
 await accountStarted;race.el('logout').events.click();await settle();resolveAccounts({ok:true,json:async()=>({accounts:[{accountId:'DEMO1',mode:'demo',currency:'USD'}]})});await settle();assert.equal(race.el('accountPanel').hidden,true);assert.equal(race.el('authStatus').textContent,'Signed out.');
 console.log('OAuth preview client checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
