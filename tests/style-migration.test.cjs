'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const app=fs.readFileSync('app.js','utf8');
const css=fs.readFileSync('style.css','utf8');
const config=fs.readFileSync('render.yaml','utf8');

assert.doesNotMatch(html,/<[^>]*\sstyle\s*=/i,'static HTML must not contain style attributes');
assert.doesNotMatch(html,/<style(?:\s|>)/i,'static HTML must not contain inline style blocks');
assert.doesNotMatch(app,/<[^>]*\sstyle\s*=/i,'generated HTML must not contain style attributes');
assert.doesNotMatch(app,/<style(?:\s|>)/i,'generated markup must not create inline style blocks');
assert.doesNotMatch(app,/\.style(?:\.|\s*\[|\s*=)/i,'application code must not mutate inline styles');
assert.match(css,/\[hidden\]\s*\{\s*display\s*:\s*none\s*!important\s*\}/,'hidden state must work even for elements with display rules');
assert.match(config,/style-src 'self' https:\/\/fonts\.googleapis\.com; style-src-elem 'self' https:\/\/fonts\.googleapis\.com; style-src-attr 'none';/);
assert.doesNotMatch(config,/style-src(?:-elem)?[^;]*'unsafe-inline'/);
const mappedPercentages=new Set([...css.matchAll(/\.percent-(\d+)\{--visual-percent:(\d+)%\}/g)].map(match=>Number(match[1])));
for(let value=0;value<=100;value++)assert.ok(mappedPercentages.has(value),`stylesheet must map percentage ${value}`);
const hasCssDeclaration=(selector,declaration)=>{
  const escapedSelector=selector.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const rules=css.matchAll(new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`,'g'));
  return [...rules].some(([,body])=>body.split(';').includes(declaration));
};
for(const [selector,declaration] of [
  ['.auto-digit-track i','height:var(--visual-percent,0%)'],
  ['.scan-progress span','width:var(--visual-percent,0%)'],
  ['.scan-ring','background:conic-gradient(var(--scan-color) var(--visual-percent,0%),#263342 0)'],
  ['.scan-bars i','width:var(--visual-percent,0%)'],
  ['.edge-bar i','width:var(--visual-percent,0%)'],
  ['.progress div','width:var(--visual-percent,0%)'],
])assert.ok(hasCssDeclaration(selector,declaration),`dynamic percentage must be stylesheet-backed: ${selector} { ${declaration} }`);

const elements=new Map();
function element(id){
  if(!elements.has(id))elements.set(id,{
    id,value:'',textContent:'',innerHTML:'',checked:false,hidden:false,className:'',dataset:{},
    classList:{add(){},remove(){},toggle(){}},
    setAttribute(name,value){this[name]=String(value);},
    getAttribute(){return null;},
    addEventListener(){},
    appendChild(){},
  });
  return elements.get(id);
}
const store={getItem(){return null;},setItem(){},removeItem(){}};
const document={getElementById:element,addEventListener(){},createElement(){return element('created');}};
const ctx=vm.createContext({console,URL,URLSearchParams,document,localStorage:store,sessionStorage:store,navigator:{},setTimeout(){},clearTimeout(){}});
ctx.window=ctx;ctx.addEventListener=()=>{};ctx.innerWidth=1024;ctx.confirm=()=>true;
vm.runInContext(app,ctx);
const run=source=>vm.runInContext(source,ctx);
assert.equal(run('percentClass(-5)'),'percent-0');
assert.equal(run('percentClass(12.6)'),'percent-13');
assert.equal(run('percentClass(200)'),'percent-100');
assert.equal(run('pnlClass(0)'),'value-positive');
assert.equal(run('pnlClass(-0.01)'),'value-negative');

run("computeSignals=()=>[{name:'Test Market',sym:'R_75',win:61.4,signal:'OVER 5',sample:50,unit:'ticks'}]; renderSignals()");
assert.match(element('signalCards').innerHTML,/class="conf signal-conf-high"/);
assert.match(element('signalCards').innerHTML,/class="percent-61"/);
assert.match(element('signalCards').innerHTML,/class="signal-description"/);
assert.match(element('signalCards').innerHTML,/class="btn btn-red btn-sm btn-block signal-quote-button"/);

run("S.courseDone=[0]; renderCourses()");
assert.match(element('courseList').innerHTML,/class="btn btn-green btn-sm course-completion"/);
assert.equal(element('courseBar').className,'percent-3');

run(`S.feed='deriv'; S.connected=true; S.activeMarkets=['R_75']; S.tickRequests={test:'R_75'}; S.auto.running=false; $('autoSymbol').value='R_75';
autoScanSnapshot=()=>({moves:10,up:4,flat:2,down:4,upPct:40,flatPct:20,downPct:40,n:50});
renderAutoScanResets=()=>{}; renderAutoDigitInsight=()=>{}; renderAutoVisualScanner()`);
assert.match(element('autoScanProgress').innerHTML,/class="percent-100"/);
assert.match(element('autoScanRings').innerHTML,/class="scan-ring percent-40 scan-ring-up"/);
assert.match(element('autoScanRings').innerHTML,/class="scan-ring percent-20 scan-ring-flat"/);
assert.match(element('autoScanMarkets').innerHTML,/class="percent-40"/);
for(const id of ['signalCards','courseList','autoScanProgress','autoScanRings','autoScanMarkets'])assert.doesNotMatch(element(id).innerHTML,/\sstyle\s*=/i,`${id} must not emit inline style attributes`);
console.log('Inline-style migration, stylesheet percentage classes, and strict style CSP checks passed');
