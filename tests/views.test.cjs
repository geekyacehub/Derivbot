'use strict';
// Every view must open without throwing and leave exactly one view active.
// A view that throws leaves a blank screen with no error the user can act on,
// so this guards the navigation surface rather than any trading logic.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('app.js','utf8'),html=fs.readFileSync('index.html','utf8');
const navViews=[...new Set([...html.matchAll(/data-view="([a-z-]+)"/g)].map(match=>match[1]))].sort();
assert.ok(navViews.length>=15,`expected the navigation to list every view, found ${navViews.length}`);

function makeElement(id){
  return {
    id,value:'',textContent:'',innerHTML:'',checked:false,hidden:false,disabled:false,dataset:{},style:{},children:[],
    classList:{set:new Set(),add(c){this.set.add(c)},remove(c){this.set.delete(c)},toggle(c,force){force?this.set.add(c):this.set.delete(c)},contains(c){return this.set.has(c)}},
    appendChild(node){this.children.push(node);return node},
    replaceChildren(){this.children.length=0},
    removeChild(node){const index=this.children.indexOf(node);if(index>=0)this.children.splice(index,1)},
    querySelectorAll(){return[]},querySelector(){return null},
    addEventListener(){},removeEventListener(){},focus(){},
    attributes:{},getAttribute(name){return this.attributes[name]??null},setAttribute(name,value){this.attributes[name]=String(value)},removeAttribute(name){delete this.attributes[name]},remove(){},click(){},
    getBoundingClientRect(){return{width:600,height:300,top:0,left:0}},
    getContext(){return new Proxy({},{get:(target,key)=>key==='measureText'?()=>({width:10}):key==='createLinearGradient'||key==='createRadialGradient'?()=>({addColorStop(){}}):()=>{}})},
    width:600,height:300
  };
}
const elements=new Map(),store=new Map(),viewElements=[],navElements=[];
function el(id){ if(!elements.has(id))elements.set(id,makeElement(id)); return elements.get(id); }
for(const id of navViews){ const view=el('view-'+id); viewElements.push(view); const nav=el('nav-'+id); nav.dataset.view=id; navElements.push(nav); }
const storage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,String(value)),removeItem:key=>store.delete(key)};
const document={
  getElementById:el,
  createElement:()=>makeElement('created'),
  querySelectorAll:selector=>selector==='.view'?viewElements:selector==='.nav-item'?navElements:[],
  querySelector:()=>null,addEventListener(){},removeEventListener(){},readyState:'complete',
  body:makeElement('body'),documentElement:makeElement('html')
};
const window={confirm:()=>false,scrollTo(){},addEventListener(){},removeEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}}),
  location:{href:'https://derivbot.geekyacedigitalhub.com/',origin:'https://derivbot.geekyacedigitalhub.com',pathname:'/',search:''}};
const ctx=vm.createContext({console,URL,URLSearchParams,localStorage:storage,sessionStorage:storage,document,window,
  location:window.location,history:{replaceState(){},pushState(){}},navigator:{},
  requestAnimationFrame:()=>0,cancelAnimationFrame(){},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,clearInterval(){},
  ResizeObserver:class{observe(){}disconnect(){}},getComputedStyle:()=>({getPropertyValue:()=>''})});
vm.runInContext(src,ctx);
const run=code=>vm.runInContext(code,ctx);

// REAL_DATA_ONLY refuses these four outright; they must say why rather than
// silently showing a grid built from unverified data.
const refused=['backtest','copy','journal','academy'].filter(view=>navViews.includes(view));
const allowed=navViews.filter(view=>!refused.includes(view));
assert.ok(allowed.length>=12,`expected most views to open, found ${allowed.length}`);

for(const view of allowed){
  assert.ok(elements.has('view-'+view),`the navigation offers '${view}' but no view-${view} element exists`);
  assert.doesNotThrow(()=>run(`showView('${view}')`),`view '${view}' threw while opening`);
  const active=viewElements.filter(element=>element.classList.contains('active'));
  assert.deepEqual(active.map(element=>element.id),[`view-${view}`],`opening '${view}' must leave exactly that view active`);
  assert.equal(el('viewTitle').textContent,run(`VIEW_META['${view}']?.[0]||'${view}'`),`'${view}' must show its title`);
  const current=navElements.filter(element=>element.getAttribute('aria-current')==='page');
  assert.deepEqual(current.map(element=>element.dataset.view),[view],`only '${view}' is marked as the current section`);
  assert.equal(el('viewAnnouncer').textContent,`${el('viewTitle').textContent} view. ${el('viewSub').textContent}`,`the live region names '${view}' with its description`);
  assert.ok(document.title.startsWith(el('viewTitle').textContent+' · '),`the tab title names '${view}'`);
  assert.doesNotThrow(()=>run(`showView('${view}')`),`reopening '${view}' must be harmless`);
}

assert.deepEqual(refused,['backtest','copy','journal','academy'],'the four data-dependent views are still gated');
for(const view of refused){
  run(`showView('${view}')`);
  assert.match(el('toast').textContent,/unavailable until it uses verified data/,"a refused view explains why instead of opening");
  assert.equal(viewElements.filter(element=>element.classList.contains('active')).length,1,'a refused view leaves the previous view in place');
  const marked=navElements.filter(element=>element.getAttribute('aria-current')==='page');
  assert.equal(marked.length,1,'a refused view does not steal the current-section marker');
  assert.notEqual(marked[0].dataset.view,view,'the refusal is not announced as a view change');
}

// Every literal showView('…') target in app.js is a known view, so no button
// can navigate to a screen that does not exist.
const targets=[...new Set([...src.matchAll(/showView\('([a-z-]+)'\)/g)].map(match=>match[1]))].sort();
for(const target of targets)assert.ok(navViews.includes(target),`showView('${target}') has no matching view element`);
console.log('View navigation, gating, current-section and title checks passed');
