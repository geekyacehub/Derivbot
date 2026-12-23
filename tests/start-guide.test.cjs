'use strict';
// The first-run guide reports three steps from this tab's own state. It must
// never claim a step is done that is not, and it must not keep re-writing its
// buttons while someone is trying to press one.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('app.js','utf8');
function harness(){
  const elements=new Map(),store=new Map();
  function el(id){
    if(!elements.has(id)) elements.set(id,{id,value:'',textContent:'',innerHTML:'',checked:false,hidden:false,disabled:false,
      dataset:{},style:{},children:[],classList:{add(){},remove(){},toggle(){}},appendChild(node){this.children.push(node)},addEventListener(){},focus(){}});
    return elements.get(id);
  }
  const localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,String(value)),removeItem:key=>store.delete(key)};
  const document={getElementById:el,createElement:()=>({}),addEventListener(){},querySelectorAll:()=>[],querySelector:()=>null};
  const window={confirm:()=>false,innerWidth:1280,scrollTo(){},addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};
  const ctx=vm.createContext({console,URL,localStorage,document,window,setTimeout(){},clearTimeout(){},setInterval(){},clearInterval(){}});
  vm.runInContext(source,ctx);
  return {run:code=>vm.runInContext(code,ctx),el,store};
}
{
 const h=harness();
 h.run('renderStartGuide()');
 assert.equal(h.el('startGuide').hidden,false,'a fresh tab offers the guide');
 const html=h.el('startGuideSteps').innerHTML;
 assert.equal((html.match(/<li /g)||[]).length,3,'three steps are listed');
 assert.match(html,/Connect your Deriv account/);
 assert.match(html,/Pick a market and wait for ticks/);
 assert.match(html,/Review the Auto-Trader, then start a session/);
 assert.equal((html.match(/done/g)||[]).length,0,'nothing is marked done before anything is done');
 assert.equal(h.el('startGuideCount').textContent,'0 of 3 done');
 assert.match(html,/data-csp-click="showView\('connect'\)"/);
}

{
 const h=harness();
 h.run("S.connected=true; S.ws={}; S.accountId='VRTC1'; S.isDemo=true; renderStartGuide()");
 assert.equal(h.el('startGuideCount').textContent,'1 of 3 done','the account step alone is one step');
 assert.match(h.el('startGuideSteps').innerHTML,/Connected as VRTC1 · Demo/);
 h.run("S.feed='deriv'; S.selected='R_75'; S.ticks.R_75=[100,101]; renderStartGuide()");
 assert.equal(h.el('startGuideCount').textContent,'2 of 3 done','verified ticks complete the market step');
 assert.match(h.el('startGuideSteps').innerHTML,/Volatility 75 Index/);
 h.run('S.auto.running=true; renderStartGuide()');
 assert.equal(h.el('startGuideCount').textContent,'3 of 3 done');
 assert.equal(h.el('startGuide').hidden,true,'a finished guide hides itself');
 h.run('S.auto.running=false; renderStartGuide()');
 assert.equal(h.el('startGuide').hidden,true,'a finished tab is not asked again');
}

{
 const h=harness();
 h.run("S.auto.endedAt=12345; renderStartGuide()");
 assert.equal(h.el('startGuideCount').textContent,'1 of 3 done','a stopped session still counts as started');
}

{
 const h=harness();
 h.run("S.connected=true; S.ws={}; S.accountId='<img src=x>'; renderStartGuide()");
 assert.match(h.el('startGuideSteps').innerHTML,/&lt;img src=x&gt;/,'the account id is escaped');
 assert.equal(/<img/.test(h.el('startGuideSteps').innerHTML),false);
}

{
 const h=harness();
 h.run('dismissStartGuide()');
 assert.equal(h.store.get('dbx_start_guide_hidden'),'1','dismissing is remembered in this browser');
 assert.equal(h.el('startGuide').hidden,true);
 assert.match(h.el('toast').textContent,/Guide hidden in this browser/);
 h.run('renderStartGuide()');
 assert.equal(h.el('startGuide').hidden,true,'a dismissed guide stays hidden');
}
console.log('First-run guide state checks passed');
