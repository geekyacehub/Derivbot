'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','oauth-main-client.js'),'utf8');
const MAIN='https://derivbot.geekyacedigitalhub.com';
const API='https://oauth-preview.derivbot.geekyacedigitalhub.com';
function authorizationUrl(){
 const url=new URL('https://oauth.deriv.com/oauth2/authorize');
 url.search=new URLSearchParams({response_type:'code',client_id:'unit-test-client',redirect_uri:API+'/auth/callback',scope:'trade',state:'s'.repeat(43),code_challenge:'c'.repeat(43),code_challenge_method:'S256'}).toString();
 return url.href;
}
class Element{
 constructor(id,hidden=false){this.id=id;this.hidden=hidden;this.disabled=false;this.checked=false;this.value='';this.textContent='';this.dataset={};this.listeners={};this.children=[];this.selected=false;}
 addEventListener(type,listener){(this.listeners[type]??=[]).push(listener);}
 replaceChildren(...children){this.children=children;this.value='';}
 appendChild(child){this.children.push(child);if(child.selected)this.value=child.value;return child;}
}
class FakeWebSocket{
 constructor(url){this.url=url;this.readyState=0;this.sent=[];this.closed=false;this.onopen=null;this.onmessage=null;this.onclose=null;this.onerror=null;}
 send(value){this.sent.push(JSON.parse(value));}
 open(){this.readyState=1;this.onopen?.();}
 message(value){this.onmessage?.({data:JSON.stringify(value)});}
 close(){if(this.closed)return;this.closed=true;this.readyState=3;this.onclose?.();}
}
function harness(initialUrl,{authenticated=false,accounts=[{accountId:'DEMO1',mode:'demo',currency:'USD',balance:100}],sessionStorage=new Map(),startResponse=null,sessionOk=true}={}){
 let current=new URL(initialUrl),authenticatedNow=authenticated;
 const elements=new Map(),legacy=[new Element('legacy-one'),new Element('legacy-two')],views=['dashboard','trade','autotrader','connect'].map(id=>new Element('view-'+id));
 const rootClasses=new Set(),documentElement={classList:{add(name){rootClasses.add(name);}}};
 for(const id of ['serverOAuthTestPanel','serverOAuthStatus','serverOAuthAccountPanel','serverOAuthAccount','serverOAuthConsent','serverOAuthStart','serverOAuthConnect','serverOAuthLogout','serverOAuthExit','serverOAuthFeedStatus','serverOAuthLastTick','serverOAuthSymbol','loginGate','gateOAuthBtn','topConnectBtn'])elements.set(id,new Element(id,['serverOAuthTestPanel','serverOAuthAccountPanel','serverOAuthLogout','serverOAuthExit'].includes(id)));
 elements.get('serverOAuthSymbol').value='R_75';
 const documentListeners={},windowListeners={},calls=[],navigations=[],sockets=[];
 const location={
  get href(){return current.href;},get origin(){return current.origin;},get pathname(){return current.pathname;},get search(){return current.search;},get hash(){return current.hash;},
  assign(value){navigations.push(String(value));current=new URL(value,current.href);}
 };
 const storage={
  getItem(key){return sessionStorage.has(key)?sessionStorage.get(key):null;},
  setItem(key,value){sessionStorage.set(key,String(value));},
  removeItem(key){sessionStorage.delete(key);}
 };
 const document={
  visibilityState:'visible',documentElement,
  getElementById(id){return elements.get(id)||null;},
  createElement(tag){return new Element(tag);},
  querySelectorAll(selector){if(selector==='[data-oauth-legacy]')return legacy;if(selector==='.view:not(#view-connect)')return views.filter(element=>element.id!=='view-connect');return [];},
  addEventListener(type,listener){(documentListeners[type]??=[]).push(listener);}
 };
 const history={replaceState(_state,_title,value){current=new URL(value,current.href);}};
 const response=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});
 const fetch=async(url,options={})=>{
  const target=new URL(url);calls.push({url:target.href,path:target.pathname,options:{...options}});
  if(target.origin!==API)throw Error('Unexpected fetch origin');
  if(target.pathname==='/auth/session')return sessionOk?response({authenticated:authenticatedNow}):response({error:'unavailable'},503);
  if(target.pathname==='/auth/accounts')return response({accounts});
  if(target.pathname==='/auth/start')return startResponse?response(startResponse):response({authorizationUrl:authorizationUrl()});
  if(target.pathname==='/auth/logout'){authenticatedNow=false;return response({authenticated:false});}
  return response({error:'not found'},404);
 };
 class WS extends FakeWebSocket{constructor(url){super(url);sockets.push(this);}}
 const window={__DERIV_OAUTH_STAGING_MODE:false,addEventListener(type,listener){(windowListeners[type]??=[]).push(listener);},showView(value){window.lastView=value;}};
 const context={window,location,history,sessionStorage:storage,document,fetch,URL,URLSearchParams,WebSocket:WS,setTimeout:fn=>{fn();return 1;},clearTimeout(){},console,Number,Array,Object,RegExp,JSON,Error,Promise};
 vm.runInNewContext(source,context,{filename:'oauth-main-client.js'});
 const fire=async(element,type,event={})=>{for(const listener of element.listeners[type]||[])await listener(event);};
 const domReady=async()=>{for(const listener of documentListeners.DOMContentLoaded||[])await listener();await new Promise(resolve=>setImmediate(resolve));};
 return {elements,legacy,views,rootClasses,location,sessionStorage,calls,navigations,sockets,documentListeners,windowListeners,window,fire,domReady,setAuthenticated(value){authenticatedNow=value;}};
}
(async()=>{
 const disabled=harness(MAIN+'/');
 assert.equal(disabled.window.__DERIV_OAUTH_STAGING_MODE,false);assert.equal(disabled.rootClasses.has('oauth-staging-mode'),false);assert.equal(disabled.elements.get('serverOAuthTestPanel').hidden,true);assert.equal(disabled.calls.length,0);assert.equal(disabled.documentListeners.DOMContentLoaded,undefined);
 const mainCallback=harness(MAIN+'/?status=complete');
 assert.equal(mainCallback.window.__DERIV_OAUTH_STAGING_MODE,false,'a production main-site callback must not activate the separate staging panel');assert.equal(mainCallback.calls.length,0);assert.equal(mainCallback.location.href,MAIN+'/?status=complete');
 const wrongHost=harness('https://example.test/?deriv_oauth=staging');
 assert.equal(wrongHost.window.__DERIV_OAUTH_STAGING_MODE,false);assert.equal(wrongHost.rootClasses.has('oauth-staging-mode'),false);assert.equal(wrongHost.calls.length,0);
 const staged=harness(MAIN+'/?deriv_oauth=staging');
 assert.equal(staged.window.__DERIV_OAUTH_STAGING_MODE,true);assert.equal(staged.sessionStorage.get('dbx_oauth_staging_test'),'1');assert.ok(staged.rootClasses.has('oauth-staging-mode'));
 assert.equal(staged.elements.get('serverOAuthTestPanel').hidden,false);assert.ok(staged.legacy.every(item=>item.hidden));assert.equal(staged.elements.get('loginGate').hidden,true);
 assert.ok(staged.views.filter(element=>element.id!=='view-connect').every(element=>element.hidden));assert.equal(staged.views.find(element=>element.id==='view-connect').hidden,false);
 await staged.domReady();
 assert.ok(staged.calls.some(call=>call.path==='/auth/session'));assert.equal(staged.calls.some(call=>call.path==='/auth/start'),false);
 const checkbox=staged.elements.get('serverOAuthConsent'),start=staged.elements.get('serverOAuthStart');
 assert.equal(checkbox.checked,false);assert.equal(start.disabled,true);checkbox.checked=true;await staged.fire(checkbox,'change');assert.equal(start.disabled,false);
 await staged.fire(start,'click');
 const startCall=staged.calls.find(call=>call.path==='/auth/start');assert.equal(startCall.options.method,'POST');assert.equal(startCall.options.credentials,'include');assert.equal(startCall.options.headers.Accept,'application/json');
 const authorization=new URL(staged.navigations.at(-1));assert.equal(authorization.origin,'https://oauth.deriv.com');assert.equal(authorization.searchParams.get('scope'),'trade');assert.equal(authorization.searchParams.get('code_challenge_method'),'S256');
 const returned=harness(MAIN+'/?status=complete',{authenticated:true,sessionStorage:new Map([['dbx_oauth_staging_test','1']])});
 assert.equal(returned.window.__DERIV_OAUTH_STAGING_MODE,true);assert.equal(returned.location.href,MAIN+'/?deriv_oauth=staging');
 await returned.domReady();
 assert.equal(returned.elements.get('serverOAuthAccountPanel').hidden,false);assert.equal(returned.elements.get('serverOAuthLogout').hidden,false);
 assert.equal(returned.elements.get('serverOAuthStatus').textContent,'Signed in. Only demo accounts are available in this test.');
 const accountSelect=returned.elements.get('serverOAuthAccount');assert.deepEqual(accountSelect.children.map(option=>option.value),['','DEMO1']);
 accountSelect.value='DEMO1';await returned.fire(accountSelect,'change');
 await returned.fire(returned.elements.get('serverOAuthConnect'),'click');
 const ws=returned.sockets[0];assert.equal(ws.url,'wss://oauth-preview.derivbot.geekyacedigitalhub.com/auth/stream');ws.open();
 assert.deepEqual(ws.sent,[{accountId:'DEMO1',mode:'demo'}]);
 ws.message({type:'ready',account:{accountId:'DEMO1',mode:'demo',currency:'USD'}});
 assert.deepEqual(ws.sent[1],{ticks:'R_75',subscribe:1,req_id:1});
 ws.message({req_id:1,tick:{symbol:'R_75',quote:123.45}});
 assert.match(returned.elements.get('serverOAuthLastTick').textContent,/123\.45/);
 assert.ok(returned.calls.every(call=>call.options.credentials==='include'));
 assert.equal(returned.calls.some(call=>JSON.stringify(call.options).toLowerCase().includes('token')),false);
 assert.equal(ws.sent.some(message=>Object.hasOwn(message,'buy')),false);
 await returned.fire(returned.elements.get('serverOAuthLogout'),'click');
 assert.equal(returned.elements.get('serverOAuthStatus').textContent,'Signed out; the staging OAuth session was cleared.');
 assert.equal(returned.elements.get('serverOAuthAccountPanel').hidden,true);
 await returned.fire(returned.elements.get('serverOAuthExit'),'click');
 assert.equal(returned.location.href,MAIN+'/');assert.equal(returned.sessionStorage.has('dbx_oauth_staging_test'),false);assert.equal(returned.sessionStorage.has('dbx_oauth_staging_return_status'),false);
 const realAccount=harness(MAIN+'/?deriv_oauth=staging',{authenticated:true,accounts:[{accountId:'REAL1',mode:'real',currency:'USD'}]});
 await realAccount.domReady();assert.equal(realAccount.elements.get('serverOAuthAccountPanel').hidden,true);assert.equal(realAccount.elements.get('serverOAuthConnect').disabled,true);assert.equal(realAccount.elements.get('serverOAuthLogout').hidden,false);
 const unavailable=harness(MAIN+'/?deriv_oauth=staging',{sessionOk:false});await unavailable.domReady();
 assert.equal(unavailable.elements.get('serverOAuthStart').disabled,true);assert.equal(unavailable.elements.get('serverOAuthLogout').hidden,false);assert.match(unavailable.elements.get('serverOAuthStatus').textContent,/Could not verify/);
 const failedStorage=new Map([['dbx_oauth_staging_test','1']]),failedReturn=harness(MAIN+'/?status=failed',{sessionStorage:failedStorage});await failedReturn.domReady();
 assert.match(failedReturn.elements.get('serverOAuthStatus').textContent,/Sign-in was canceled/);failedReturn.elements.get('serverOAuthConsent').checked=true;await failedReturn.fire(failedReturn.elements.get('serverOAuthConsent'),'change');
 assert.equal(failedReturn.elements.get('serverOAuthStart').disabled,true);assert.equal(failedReturn.calls.some(call=>call.path==='/auth/start'),false,'a canceled return must not auto-retry');
 const failedReload=harness(MAIN+'/?deriv_oauth=staging',{sessionStorage:failedStorage});await failedReload.domReady();assert.match(failedReload.elements.get('serverOAuthStatus').textContent,/Sign-in was canceled/);assert.equal(failedReload.elements.get('serverOAuthStart').disabled,true);
 const completeStorage=new Map([['dbx_oauth_staging_test','1']]),incompleteReturn=harness(MAIN+'/?status=complete',{sessionStorage:completeStorage});await incompleteReturn.domReady();
 assert.match(incompleteReturn.elements.get('serverOAuthStatus').textContent,/could not verify a staging session/);incompleteReturn.elements.get('serverOAuthConsent').checked=true;await incompleteReturn.fire(incompleteReturn.elements.get('serverOAuthConsent'),'change');
 assert.equal(incompleteReturn.elements.get('serverOAuthStart').disabled,true);assert.equal(incompleteReturn.calls.some(call=>call.path==='/auth/start'),false,'an unverified callback must not restart OAuth');
 const incompleteReload=harness(MAIN+'/?deriv_oauth=staging',{sessionStorage:completeStorage});await incompleteReload.domReady();assert.match(incompleteReload.elements.get('serverOAuthStatus').textContent,/could not verify a staging session/);assert.equal(incompleteReload.elements.get('serverOAuthStart').disabled,true);
 const malicious=harness(MAIN+'/?deriv_oauth=staging',{startResponse:{authorizationUrl:'https://attacker.example/oauth'}});await malicious.domReady();
 malicious.elements.get('serverOAuthConsent').checked=true;await malicious.fire(malicious.elements.get('serverOAuthConsent'),'change');await malicious.fire(malicious.elements.get('serverOAuthStart'),'click');
 assert.equal(malicious.navigations.length,0);assert.ok(malicious.calls.some(call=>call.path==='/auth/logout'));
 console.log('Main-site OAuth staging client checks passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
