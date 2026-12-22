'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','main-oauth-client.js'),'utf8');
const MAIN='https://derivbot.geekyacedigitalhub.com';
const API='https://oauth.derivbot.geekyacedigitalhub.com';
function authorizationUrl(){
 const url=new URL('https://auth.deriv.com/oauth2/auth');
 url.search=new URLSearchParams({response_type:'code',client_id:'unit-test-client',redirect_uri:API+'/auth/callback',scope:'trade',state:'s'.repeat(43),code_challenge:'c'.repeat(43),code_challenge_method:'S256'}).toString();
 return url.href;
}
class Element{
 constructor(id){this.id=id;this.hidden=id==='mainOAuthAccountPanel'||id==='mainOAuthLogout'||id==='mainOAuthRetry'||id==='mainOAuthDisconnect';this.disabled=false;this.checked=false;this.value='';this.textContent='';this.listeners={};this.children=[];this.selected=false;}
 addEventListener(type,listener){(this.listeners[type]??=[]).push(listener);}
 replaceChildren(...children){this.children=children;this.value='';}
 appendChild(child){this.children.push(child);if(child.selected)this.value=child.value;return child;}
}
function harness(initialUrl,{authenticated=false,accounts=[{accountId:'DEMO1',mode:'demo',currency:'USD',balance:100}],sessionOk=true,accountStatus=200,startPayload=null,logoutOk=true,staging=false,storedAccount=null,connectResult=true,connectThrows=false}={}){
 let current=new URL(initialUrl),authenticatedNow=authenticated,sessionAvailable=sessionOk;
 const elements=new Map();
 for(const id of ['oauthLink','mainOAuthConsent','mainOAuthStatus','mainOAuthRetry','mainOAuthAccountPanel','mainOAuthAccount','mainOAuthTerminalStatus','mainOAuthConnect','mainOAuthDisconnect','mainOAuthLogout'])elements.set(id,new Element(id));
 const documentListeners={},calls=[],navigations=[];
 const location={
  get href(){return current.href;},get origin(){return current.origin;},get pathname(){return current.pathname;},get search(){return current.search;},get hash(){return current.hash;},
  assign(value){navigations.push(String(value));current=new URL(value,current.href);}
 };
 const history={replaceState(_state,_title,value){current=new URL(value,current.href);}};
 const response=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});
 const fetch=async(url,options={})=>{
  const target=new URL(url);calls.push({url:target.href,path:target.pathname,options:{...options}});
  if(target.origin!==API)throw Error('Unexpected fetch origin');
  if(target.pathname==='/auth/session')return sessionAvailable?response({authenticated:authenticatedNow}):response({error:'unavailable'},503);
  if(target.pathname==='/auth/accounts')return response({accounts},accountStatus);
  if(target.pathname==='/auth/start')return startPayload?response(startPayload):response({authorizationUrl:authorizationUrl()});
  if(target.pathname==='/auth/logout'){
   if(logoutOk)authenticatedNow=false;
   return logoutOk?response({authenticated:false}):response({error:'unavailable'},503);
  }
  return response({error:'not found'},404);
 };
 const document={
  getElementById(id){return elements.get(id)||null;},createElement(tag){return new Element(tag);},
  addEventListener(type,listener){(documentListeners[type]??=[]).push(listener);}
 };
 const sessionMap=new Map();
 if(storedAccount!==null)sessionMap.set('dbx_oauth_last_account',typeof storedAccount==='string'?storedAccount:JSON.stringify(storedAccount));
 const sessionStorage={getItem:key=>sessionMap.has(key)?sessionMap.get(key):null,setItem:(key,value)=>sessionMap.set(key,String(value)),removeItem:key=>sessionMap.delete(key)};
 const connects=[],disconnects=[];
 const window={__DERIV_OAUTH_STAGING_MODE:staging,showView(value){window.lastView=value;}};
 window.connectDerivOAuth=async account=>{
  connects.push({...account});
  if(connectThrows)throw Error('connect failed');
  if(connectResult)window.__DERIV_OAUTH_TERMINAL_CONNECTED=true;
  return connectResult;
 };
 window.disconnectDeriv=()=>{disconnects.push(true);window.__DERIV_OAUTH_TERMINAL_CONNECTED=false;return true;};
 function TestAbortSignal(){}
 TestAbortSignal.timeout=milliseconds=>({timeoutMs:milliseconds});
 const context={window,location,history,document,fetch,sessionStorage,AbortSignal:TestAbortSignal,URL,URLSearchParams,console,Number,Array,Object,RegExp,JSON,Error,Promise};
 vm.runInNewContext(source,context,{filename:'main-oauth-client.js'});
 const fire=async(element,type,event={})=>{for(const listener of element.listeners[type]||[])await listener(event);};
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 return {elements,window,location,calls,navigations,connects,disconnects,sessionMap,fire,settle,setAuthenticated(value){authenticatedNow=value;},setSessionAvailable(value){sessionAvailable=value;}};
}
(async()=>{
 const wrongOrigin=harness('http://127.0.0.1/');
 assert.equal(wrongOrigin.calls.length,0,'the production client must not call the backend from localhost');
 const staged=harness(MAIN+'/?deriv_oauth=staging',{staging:true});
 assert.equal(staged.calls.length,0,'the production client must not contact its backend in demo preview mode');
 const idle=harness(MAIN+'/');
 assert.deepEqual(idle.calls.map(call=>call.path),['/auth/session']);
 assert.equal(idle.calls[0].options.credentials,'include');assert.equal(idle.calls[0].options.cache,'no-store');
 assert.equal(idle.calls[0].options.redirect,'error');assert.equal(idle.calls[0].options.signal.timeoutMs,90_000,'session checks must allow the free backend to wake');
 assert.equal(idle.calls.some(call=>call.path==='/auth/start'),false,'page load must never start OAuth automatically');
 assert.equal(idle.elements.get('oauthLink').disabled,true,'OAuth stays blocked until the existing backend session check settles');
 await idle.settle();
 assert.match(idle.elements.get('mainOAuthStatus').textContent,/Not signed in/);
 await idle.window.__DERIV_MAIN_OAUTH.start();
 assert.match(idle.elements.get('mainOAuthStatus').textContent,/Confirm that you understand/);
 assert.equal(idle.calls.some(call=>call.path==='/auth/start'),false,'an unchecked consent must not start OAuth');
 idle.elements.get('mainOAuthConsent').checked=true;await idle.fire(idle.elements.get('mainOAuthConsent'),'change');
 assert.match(idle.elements.get('mainOAuthStatus').textContent,/Not signed in/,'checking consent clears the stale blocked-click warning');
 assert.equal(idle.elements.get('oauthLink').disabled,false,'explicit trade-capable permission consent enables sign-in after the check');
 await idle.window.__DERIV_MAIN_OAUTH.start();
 const start=idle.calls.find(call=>call.path==='/auth/start');
 assert.equal(start.options.method,'POST');assert.equal(start.options.headers.Accept,'application/json');
 assert.equal(start.options.credentials,'include');assert.equal(start.options.signal.timeoutMs,90_000,'sign-in start must not time out during a free-service cold start');
 const authorization=new URL(idle.navigations.at(-1));
 assert.equal(authorization.origin,'https://auth.deriv.com');assert.equal(authorization.pathname,'/oauth2/auth');
 assert.equal(authorization.searchParams.get('response_type'),'code');assert.equal(authorization.searchParams.get('client_id'),'unit-test-client');
 assert.equal(authorization.searchParams.get('redirect_uri'),API+'/auth/callback');assert.equal(authorization.searchParams.get('scope'),'trade');
 assert.equal(authorization.searchParams.get('code_challenge_method'),'S256');
 assert.equal(idle.calls.some(call=>JSON.stringify(call.options).toLowerCase().includes('authorization')),false,'the browser never receives or sends an OAuth bearer token');

 const unavailable=harness(MAIN+'/',{sessionOk:false});await unavailable.settle();
 assert.match(unavailable.elements.get('mainOAuthStatus').textContent,/could not verify this session/);
 assert.equal(unavailable.elements.get('mainOAuthRetry').hidden,false,'an unavailable service offers a retry instead of requiring a page reload');
 unavailable.setSessionAvailable(true);
 await unavailable.fire(unavailable.elements.get('mainOAuthRetry'),'click');await unavailable.settle();
 assert.match(unavailable.elements.get('mainOAuthStatus').textContent,/Not signed in/);
 assert.equal(unavailable.elements.get('mainOAuthRetry').hidden,true,'successful retry removes the recovery action');

 const returned=harness(MAIN+'/?status=complete',{authenticated:true});await returned.settle();
 assert.equal(returned.location.href,MAIN+'/','remove the callback status from the address bar after capture');
 assert.deepEqual(returned.calls.map(call=>call.path),['/auth/session','/auth/accounts']);
 assert.match(returned.elements.get('mainOAuthStatus').textContent,/Signed in with Deriv/);
 assert.equal(returned.elements.get('mainOAuthAccountPanel').hidden,false);
 const select=returned.elements.get('mainOAuthAccount');
 assert.deepEqual(select.children.map(option=>option.value),['','DEMO1']);
 assert.match(select.children[1].textContent,/Demo · DEMO1 · USD · /);
 assert.match(select.children[1].textContent,/100(?:\.00)?/,'show the authorized account balance in the account list');
 assert.match(returned.elements.get('mainOAuthTerminalStatus').textContent,/Select a Demo or Real account/);
 assert.equal(returned.elements.get('mainOAuthConnect').disabled,true,'an account must be explicitly selected before the terminal can connect');
 assert.equal(returned.elements.get('mainOAuthLogout').hidden,false);
 assert.ok(returned.calls.every(call=>call.options.credentials==='include'));
 assert.equal(returned.calls.some(call=>JSON.stringify(call.options).toLowerCase().includes('token')),false);
 await returned.window.__DERIV_MAIN_OAUTH.signOut();
 assert.equal(returned.elements.get('mainOAuthStatus').textContent,'Signed out of the secure Deriv session.');
 assert.equal(returned.elements.get('mainOAuthAccountPanel').hidden,true);

 const failedCallback=harness(MAIN+'/?status=complete',{authenticated:false});await failedCallback.settle();
 assert.match(failedCallback.elements.get('mainOAuthStatus').textContent,/backend session could not be verified/);
 assert.equal(failedCallback.calls.some(call=>call.path==='/auth/start'),false,'an unverified callback never retries automatically');
 const failedStart=harness(MAIN+'/',{startPayload:{authorizationUrl:'https://attacker.example/auth'}});await failedStart.settle();
 failedStart.elements.get('mainOAuthConsent').checked=true;await failedStart.fire(failedStart.elements.get('mainOAuthConsent'),'change');
 await failedStart.window.__DERIV_MAIN_OAUTH.start();
 assert.equal(failedStart.navigations.length,0,'reject a non-Deriv authorization URL');
 assert.ok(failedStart.calls.some(call=>call.path==='/auth/logout'),'clear a malformed pending transaction');
 // A reload closes the socket but keeps the session. The last account is
// reopened once per tab, so the user is not asked to connect again, and an
// explicit disconnect or sign-out keeps the next load disconnected.
 {
  const reopened=harness(MAIN+'/',{authenticated:true,storedAccount:{accountId:'DEMO1',mode:'demo',currency:'USD'}});
  await reopened.settle();
  assert.deepEqual(reopened.connects,[{accountId:'DEMO1',mode:'demo',currency:'USD',balance:100}],'the remembered account is reopened without a click');
  assert.match(reopened.elements.get('mainOAuthTerminalStatus').textContent,/Reconnected to the Demo account DEMO1/);
  assert.equal(reopened.sessionMap.get('dbx_oauth_last_account'),JSON.stringify({accountId:'DEMO1',mode:'demo',currency:'USD'}),'the reopened account stays remembered');
  assert.equal(reopened.calls.some(call=>call.path==='/auth/start'),false,'reopening never starts a new sign-in');

  const real=harness(MAIN+'/',{authenticated:true,accounts:[{accountId:'CR1',mode:'real',currency:'USD',balance:50}],storedAccount:{accountId:'CR1',mode:'real',currency:'USD'}});
  await real.settle();
  assert.deepEqual(real.connects.map(call=>call.accountId),['CR1'],'a remembered Real account reopens too');
  assert.match(real.elements.get('mainOAuthTerminalStatus').textContent,/Reconnected to the Real account CR1/);

  const gone=harness(MAIN+'/',{authenticated:true,accounts:[{accountId:'OTHER',mode:'demo',currency:'USD',balance:10}],storedAccount:{accountId:'DEMO1',mode:'demo',currency:'USD'}});
  await gone.settle();
  assert.deepEqual(gone.connects,[],'an account that is no longer authorized is not reopened');
  assert.equal(gone.sessionMap.has('dbx_oauth_last_account'),false,'a stale memory is cleared');

  const modeChanged=harness(MAIN+'/',{authenticated:true,accounts:[{accountId:'DEMO1',mode:'real',currency:'USD',balance:10}],storedAccount:{accountId:'DEMO1',mode:'demo',currency:'USD'}});
  await modeChanged.settle();
  assert.deepEqual(modeChanged.connects,[],'a mode change on the same account ID is not treated as the same account');

  const failedReopen=harness(MAIN+'/',{authenticated:true,storedAccount:{accountId:'DEMO1',mode:'demo',currency:'USD'},connectResult:false});
  await failedReopen.settle();
  assert.match(failedReopen.elements.get('mainOAuthTerminalStatus').textContent,/could not be reopened/,'a failed reopen explains itself without retrying in a loop');
  assert.equal(failedReopen.connects.length,1);

  const hostileMemory=harness(MAIN+'/',{authenticated:true,storedAccount:'{"accountId":"<img src=x>","mode":"demo","currency":"USD"}'});
  await hostileMemory.settle();
  assert.deepEqual(hostileMemory.connects,[],'malformed remembered data is ignored');

  const disconnected=harness(MAIN+'/',{authenticated:true,storedAccount:{accountId:'DEMO1',mode:'demo',currency:'USD'}});
  await disconnected.settle();
  disconnected.window.__DERIV_OAUTH_TERMINAL_CONNECTED=true;
  await disconnected.fire(disconnected.elements.get('mainOAuthDisconnect'),'click');
  assert.deepEqual(disconnected.disconnects,[true]);
  assert.equal(disconnected.sessionMap.has('dbx_oauth_last_account'),false,'an explicit disconnect stops the next reload from reopening the account');

  const signedOut=harness(MAIN+'/',{authenticated:true,storedAccount:{accountId:'DEMO1',mode:'demo',currency:'USD'}});
  await signedOut.settle();
  await signedOut.window.__DERIV_MAIN_OAUTH.signOut();
  assert.equal(signedOut.sessionMap.has('dbx_oauth_last_account'),false,'signing out forgets the remembered account');

  const notSignedIn=harness(MAIN+'/',{authenticated:false,storedAccount:{accountId:'DEMO1',mode:'demo',currency:'USD'}});
  await notSignedIn.settle();
  assert.deepEqual(notSignedIn.connects,[],'a signed-out page never opens a terminal');
 }

 const badAccounts=harness(MAIN+'/',{authenticated:true,accounts:[{accountId:'<img>',mode:'real',currency:'USD',balance:1}]});await badAccounts.settle();
 assert.match(badAccounts.elements.get('mainOAuthStatus').textContent,/could not verify this session/);
 assert.equal(badAccounts.elements.get('mainOAuthAccountPanel').hidden,true,'invalid account data must not be rendered');
 console.log('Main-site backend OAuth start, callback, session and account-list client checks passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
