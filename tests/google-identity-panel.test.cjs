'use strict';
// UI controller checks only; no live API, Google, credentials, Deriv, or trades.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8'),source=fs.readFileSync('app.js','utf8');
assert.match(html,/id="googleIdentityPanel" data-enabled="false" hidden/);
assert.match(html,/id="sharedAccountPanel" data-enabled="false" hidden/);
const start=source.indexOf('function initGoogleIdentityPanel()'),end=source.indexOf('// Test-only shared account UI.',start);
assert.ok(start>=0&&end>start);const fragment=source.slice(start,end);
function makeElement(){return {dataset:{},hidden:true,disabled:true,textContent:'',events:{},addEventListener(name,fn){this.events[name]=fn;}};}
async function run(enabled,replies,{hash=''}={}){
 const ids=['googleIdentityPanel','googleIdentityStatus','googleIdentityMessage','googleIdentitySignin','googleIdentitySignout','googleIdentityRefresh','googleIdentitySigninForm'];
 const nodes=Object.fromEntries(ids.map(id=>[id,makeElement()]));nodes.googleIdentityPanel.dataset.enabled=String(enabled);
 const calls=[],windowEvents=[],views=[],historyCalls=[];
 const document={getElementById:id=>nodes[id]||null};
 const window={location:{pathname:'/',search:'',hash},history:{replaceState(...args){historyCalls.push(args);}},addEventListener(name,fn){windowEvents.push([name,fn]);}};
 const ctx=vm.createContext({document,window,showView:view=>views.push(view),fetch:async(url,options)=>{
  calls.push([url,options]);const response=replies.shift();if(!response)throw Error('unexpected request');if(response.reject)throw Error('offline');
  return {ok:response.status>=200&&response.status<300,status:response.status,json:async()=>response.body};
 }});
 vm.runInContext(fragment,ctx);ctx.initGoogleIdentityPanel();
 const settle=async()=>{for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));};
 await settle();return {nodes,calls,windowEvents,views,historyCalls,settle};
}
(async()=>{
 let x=await run(false,[]);assert.equal(x.calls.length,0);assert.equal(x.nodes.googleIdentityPanel.hidden,true);
 x=await run(true,[{status:200,body:{authenticated:false}}]);
 assert.equal(x.nodes.googleIdentityPanel.hidden,false);assert.equal(x.nodes.googleIdentitySignin.disabled,false);assert.equal(x.nodes.googleIdentitySignout.disabled,true);assert.equal(x.nodes.googleIdentityRefresh.disabled,false);
 assert.deepEqual(x.calls.map(([url])=>url),['/login/session']);
 assert.equal(x.calls[0][1].method,'GET');assert.equal(x.calls[0][1].credentials,'same-origin');assert.equal(x.calls[0][1].cache,'no-store');assert.equal(x.calls[0][1].redirect,'error');assert.equal(x.calls[0][1].referrerPolicy,'origin');assert.equal(x.calls[0][1].headers.Accept,'application/json');
 assert.match(x.nodes.googleIdentityStatus.textContent,/No Google identity.*Deriv login remains separate/);
 let prevented=false;x.nodes.googleIdentitySigninForm.events.submit({preventDefault(){prevented=true;}});assert.equal(prevented,false);assert.equal(x.nodes.googleIdentitySignin.disabled,true);assert.match(x.nodes.googleIdentityMessage.textContent,/Opening Google sign-in/);
 x=await run(true,[{status:200,body:{authenticated:true,expiresAt:'2030-01-01T00:00:00.000Z'}},{status:200,body:{authenticated:false}},{status:200,body:{authenticated:false}}]);
 assert.match(x.nodes.googleIdentityStatus.textContent,/signed in on this device.*does not connect Deriv/);assert.equal(x.nodes.googleIdentitySignout.disabled,false);
 await x.nodes.googleIdentitySignout.events.click();
 assert.deepEqual(x.calls.map(([url,options])=>[url,options.method]),[['/login/session','GET'],['/login/logout','POST'],['/login/session','GET']]);
 assert.match(x.nodes.googleIdentityMessage.textContent,/Signed out on this device/);assert.equal(x.nodes.googleIdentitySignin.disabled,false);assert.equal(x.nodes.googleIdentitySignout.disabled,true);
 x=await run(true,[{reject:true}]);assert.match(x.nodes.googleIdentityStatus.textContent,/unavailable.*Do not assume/);assert.equal(x.nodes.googleIdentitySignin.disabled,true);assert.equal(x.nodes.googleIdentityRefresh.disabled,false);
 x=await run(true,[{status:200,body:{authenticated:'yes'}}]);assert.match(x.nodes.googleIdentityStatus.textContent,/unavailable/);assert.equal(x.nodes.googleIdentitySignin.disabled,true);
 x=await run(true,[{status:200,body:{authenticated:false}}],{hash:'#google-identity'});assert.deepEqual(x.views,['connect']);assert.equal(x.historyCalls.length,1);assert.deepEqual(x.historyCalls[0],[null,'','/']);
 assert.doesNotMatch(fragment,/localStorage|sessionStorage|S\.token|S\.ws|WebSocket|linked-deriv|Deriv OAuth/);
 console.log('Disabled-by-default Google identity UI checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
