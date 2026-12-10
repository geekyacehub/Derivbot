'use strict';
// Mocked participating tabs and Web Locks; not a browser or multi-device test.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('app.js','utf8');
function manager(){
 let held=false,grant;
 return {
  request(name,options,callback){
   assert.equal(name,'dbx-bot-settings-v1');assert.equal(options.ifAvailable,true);
   if(held)return Promise.resolve(callback(null));
   held=true;return new Promise((resolve,reject)=>{grant=()=>{try{resolve(callback({name}));}catch(e){reject(e)}finally{held=false;}}});
  },
  grant(){assert.ok(grant);const f=grant;grant=null;f();}
 };
}
function tab(shared,locks){
 const els=new Map();function el(id){if(!els.has(id))els.set(id,{value:'',textContent:'',innerHTML:'',checked:false,style:{},classList:{add(){},remove(){},toggle(){}}});return els.get(id)}
 const localStorage={getItem:k=>shared.get(k)??null,setItem:(k,v)=>shared.set(k,String(v)),removeItem:k=>shared.delete(k)};
 const sessionStorage={getItem(){return null},setItem(){},removeItem(){}};
 const ctx=vm.createContext({console,navigator:{locks},localStorage,sessionStorage,document:{getElementById:el,addEventListener(){}},window:{confirm:()=>true},setTimeout(){},clearTimeout(){}});
 vm.runInContext(source,ctx);const run=s=>vm.runInContext(s,ctx);
 run("Date.now=()=>100000; S.bots=normalizeBots(S.bots); S.selected='R_75'; S.builderBlocks=['even','buy_even']; S.auto.running=false");el('bwName').value='Draft';el('bwStake').value='1';return {run,el,ctx};
}
(async()=>{
 const shared=new Map(),locks=manager(),a=tab(shared,locks),b=tab(shared,locks);
 a.run('saveWorkspaceBot()');b.run('saveWorkspaceBot()');assert.match(b.el('bwSaveStatus').textContent,/Another tab/);assert.equal(shared.has('dbx_bots'),false);
 b.run('refreshSavedBots()');assert.match(b.el('botLibraryStatus').textContent,/Another tab/);assert.equal(shared.has('dbx_bots'),false);
 a.run("S.builderBlocks=['odd']");locks.grant();await Promise.resolve();
 assert.deepEqual(JSON.parse(shared.get('dbx_bots'))[0].blocks,['even','buy_even'],'queued work captures the submitted draft');
 b.run('saveWorkspaceBot()');locks.grant();await Promise.resolve();assert.match(b.el('bwSaveStatus').textContent,/differ from this tab/);assert.equal(JSON.parse(shared.get('dbx_bots')).filter(x=>x.strategy==='custom').length,1);
 // Refresh reconciles this tab without touching the active flow, session or storage.
 const savedRaw=shared.get('dbx_bots');b.run("S.auto.running=true; S.token='memory-only'; S.builderBlocks=['odd']; refreshSavedBots()");locks.grant();await Promise.resolve();
 assert.match(b.el('botLibraryStatus').textContent,/Library refreshed/);assert.equal(b.run("S.bots.some(x=>x.id==='custom-100000')"),true);assert.equal(b.run('S.builderBlocks.join()'),'odd');assert.equal(b.run('S.auto.running'),true);assert.equal(b.run('S.token'),'memory-only');assert.equal(shared.get('dbx_bots'),savedRaw);
 // Another tab can still make this tab stale again after the refresh.
 b.run('S.auto.running=false');shared.set('dbx_bots','[]');b.run("installBot('macd')");locks.grant();await Promise.resolve();assert.match(b.el('toast').textContent,/differ from this tab/);shared.set('dbx_bots',savedRaw);
 b.run("S.bots=normalizeBots([])");
 b.run("installBot('macd')");locks.grant();await Promise.resolve();assert.match(b.el('toast').textContent,/differ from this tab/);
 b.el('botConfigText').value=JSON.stringify({version:1,bots:[]});b.run('importBotSettings()');assert.match(b.el('toast').textContent,/differ from this tab/);
 a.run("deleteWorkspaceBot('custom-100000')");a.run('S.auto.running=true');locks.grant();await Promise.resolve();assert.equal(JSON.parse(shared.get('dbx_bots')).some(x=>x.id==='custom-100000'),true,'late grant must recheck session before deletion');
 a.run('S.auto.running=false');a.el('botConfigText').value=JSON.stringify({version:1,bots:[]});a.run('importBotSettings()');shared.set('dbx_bots','[]');locks.grant();await Promise.resolve();assert.match(a.el('toast').textContent,/changed/);assert.equal(shared.get('dbx_bots'),'[]');
 const damagedStore=new Map([['dbx_bots','{bad']]), damagedLocks=manager(), damaged=tab(damagedStore,damagedLocks);
 damaged.el('botConfigText').value=JSON.stringify({version:1,bots:[]});damaged.ctx.window.confirm=()=>false;damaged.run('importBotSettings()');assert.equal(damagedStore.get('dbx_bots'),'{bad');
 damaged.ctx.window.confirm=()=>true;damaged.run('importBotSettings()');damagedLocks.grant();await Promise.resolve();assert.ok(Array.isArray(JSON.parse(damagedStore.get('dbx_bots'))),'confirmed import can recover damaged settings');
 const badStore=new Map([['dbx_bots','{bad']]), badLocks=manager(), bad=tab(badStore,badLocks);
 bad.run('refreshSavedBots()');badLocks.grant();await Promise.resolve();assert.match(bad.el('botLibraryStatus').textContent,/unreadable/);assert.equal(badStore.get('dbx_bots'),'{bad');
 const emptyStore=new Map(), emptyLocks=manager(), empty=tab(emptyStore,emptyLocks);empty.run('refreshSavedBots()');emptyLocks.grant();await Promise.resolve();assert.match(empty.el('botLibraryStatus').textContent,/No saved bot settings/);assert.equal(emptyStore.has('dbx_bots'),false);
 const failing=tab(new Map(),{request(){return Promise.reject(Error('denied'))}});failing.run('saveWorkspaceBot()');await new Promise(setImmediate);assert.match(failing.el('bwSaveStatus').textContent,/Could not coordinate/);
 console.log('Bot settings lock and stale-tab checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
