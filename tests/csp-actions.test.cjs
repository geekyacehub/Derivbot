'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const app=fs.readFileSync('app.js','utf8');
const bootstrap=fs.readFileSync('oauth-return-bootstrap.js','utf8');
assert.doesNotMatch(html,/<script(?![^>]*\bsrc=)[^>]*>/i,'HTML must not execute inline scripts');
assert.doesNotMatch(html,/<[^>]*\son[a-z]+\s*=/i,'HTML must not use inline event handlers');
assert.doesNotMatch(app,/\son(?:click|change|input|cancel)\s*=/i,'generated app markup must not recreate executable inline UI handlers');
assert.doesNotMatch(app,/\beval\s*\(|\bnew\s+Function\s*\(/,'the action parser must not gain dynamic code evaluation');
assert.match(html,/<script src="oauth-return-bootstrap\.js"><\/script>/);
assert.match(app,/function installCspActionHandlers\(\)/,'event handlers are delegated from data attributes rather than executable markup');
const listeners=new Map(),elements=new Map(),calls=[],consoleErrors=[];
function element(id){
 if(!elements.has(id))elements.set(id,{id,style:{},value:'',checked:false,dataset:{},attrs:{},classList:{add(){},remove(){},toggle(){}},addEventListener(type,fn){this.listeners??=new Map();this.listeners.set(type,fn);},getAttribute(name){return this.attrs[name]??null;},closest(selector){return selector.slice(1,-1) in this.attrs?this:null;},parentElement:null});
 return elements.get(id);
}
const document={
 getElementById:element,
 addEventListener(type,fn,options){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push({fn,options});},
 createElement(){return element('created');}
};
const store={getItem(){return null;},setItem(){},removeItem(){}};
const testConsole={error(...args){consoleErrors.push(args.join(' '));},log(){},warn(){}};
const ctx=vm.createContext({console:testConsole,URL,URLSearchParams,document,localStorage:store,sessionStorage:store,setTimeout(){},clearTimeout(){},navigator:{}});
ctx.window=ctx;ctx.addEventListener=()=>{};ctx.innerWidth=1024;ctx.confirm=()=>true;
vm.runInContext(app,ctx);
const run=code=>vm.runInContext(code,ctx);
const names=run('Array.from(CSP_ACTION_NAMES)');
const allowedNames=new Set(names);
for(const name of names){
 assert.equal(typeof ctx[name],'function',`allowlisted action must resolve to a global function: ${name}`);
 ctx[name]=(...args)=>calls.push({name,args});
}
let cancelPrevented=false;
const cancelHandler=element('tradeConfirmDialog').listeners.get('cancel');
assert.equal(typeof cancelHandler,'function','dialog cancellation must be handled without an inline oncancel attribute');
cancelHandler({preventDefault(){cancelPrevented=true;}});
assert.equal(cancelPrevented,true);
assert.deepEqual(calls.splice(0),[{name:'cancelLiveTradeConfirmation',args:[]}]);
ctx.actionElement={value:'R_75',checked:true,dataset:{sym:'R_75',direction:'OVER',barrier:'5'},attrs:{'data-csp-click':"selectSymbol(this.value);showView('digits')"},nodeType:1,getAttribute(name){return this.attrs[name]??null;},closest(selector){return selector.slice(1,-1) in this.attrs?this:null;}};
assert.equal(run("dispatchCspAction(\"selectSymbol(this.value);showView('digits')\",actionElement,{})"),true);
assert.deepEqual(calls.splice(0),[{name:'selectSymbol',args:['R_75']},{name:'showView',args:['digits']}]);
assert.equal(run("dispatchCspAction(\"prepareObservedBarrier(this.dataset.sym,'OVER',5)\",actionElement,{})"),true);
assert.deepEqual(calls.splice(0),[{name:'prepareObservedBarrier',args:['R_75','OVER',5]}]);
assert.equal(run("dispatchCspAction(\"invalidatePairQuote('Settings changed; request new quotes.')\",actionElement,{})"),true);
assert.deepEqual(calls.splice(0),[{name:'invalidatePairQuote',args:['Settings changed; request new quotes.']}]);
assert.equal(run("dispatchCspAction('scanSignals(true)',actionElement,{})"),true);
assert.deepEqual(calls.splice(0),[{name:'scanSignals',args:[true]}]);
assert.equal(run("dispatchCspAction(\"showView('digits');evil()\",actionElement,{})"),false,'validate every statement before invoking any action');
assert.equal(run("dispatchCspAction('window.alert(1)',actionElement,{})"),false,'no member access or arbitrary source evaluation');
assert.equal(run("dispatchCspAction(\"showView(this.dataset.constructor)\",actionElement,{})"),false,'only explicitly supported data fields may be passed');
assert.equal(run("dispatchCspAction(\"showView('digits'+'trade')\",actionElement,{})"),false,'string arguments must follow the literal grammar, not expression syntax');
assert.deepEqual(calls.splice(0),[]);
assert.deepEqual(consoleErrors,Array(4).fill('Ignored invalid declarative UI action.'),'invalid action strings must fail closed without executing actions');
const staticActions=[...html.matchAll(/data-csp-(?:click|change|input)="([^"]+)"/g)].map(match=>match[1]);
for(const source of staticActions)assert.equal(run(`dispatchCspAction(${JSON.stringify(source)},actionElement,{})`),true,`static action parses: ${source}`);
calls.length=0;
assert.equal(consoleErrors.length,4,'valid static actions must not emit parser errors');
const delegatedClick=listeners.get('click').find(x=>typeof x.fn==='function');
assert.ok(delegatedClick);
ctx.actionElement.attrs['data-csp-click']='toggleAlerts()';
delegatedClick.fn({target:ctx.actionElement});
assert.deepEqual(calls.splice(0),[{name:'toggleAlerts',args:[]}]);
const delegatedInput=listeners.get('input').find(x=>typeof x.fn==='function');
ctx.actionElement.attrs={'data-csp-input':'renderWatchlist(this.value)'};
delegatedInput.fn({target:ctx.actionElement});
assert.deepEqual(calls.splice(0),[{name:'renderWatchlist',args:['R_75']}]);
const delegatedChange=listeners.get('change').find(x=>typeof x.fn==='function');
ctx.actionElement.value='900';ctx.actionElement.attrs={'data-csp-change':'changeTF(this.value)'};
delegatedChange.fn({target:ctx.actionElement});
assert.deepEqual(calls.splice(0),[{name:'changeTF',args:['900']}]);
let toggledParentClass='';
const toggleParent=listeners.get('click')[1];
assert.equal(typeof toggleParent?.fn,'function');
const courseHeading={nodeType:1,attrs:{'data-csp-toggle-parent':'open'},getAttribute(name){return this.attrs[name]??null;},closest(selector){return selector.slice(1,-1) in this.attrs?this:null;},parentElement:{classList:{toggle(name){toggledParentClass=name;}}}};
toggleParent.fn({target:courseHeading});
assert.equal(toggledParentClass,'open','course heading expansion must remain functional');
const allMarkup=html+'\n'+app;
const used=new Set();
for(const match of allMarkup.matchAll(/data-csp-(?:click|change|input)="([^"]+)"/g)){
 for(const action of match[1].matchAll(/(?:^|;)\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g))used.add(action[1]);
}
for(const name of used)assert.ok(allowedNames.has(name),`missing delegated action allowlist entry: ${name}`);
const allowedDataKeys=new Set(run('Array.from(CSP_ACTION_DATA_KEYS)'));
for(const match of allMarkup.matchAll(/this\.dataset\.([A-Za-z][A-Za-z0-9_]*)/g))assert.ok(allowedDataKeys.has(match[1]),`missing delegated data-field allowlist entry: ${match[1]}`);
const config=fs.readFileSync('render.yaml','utf8');
assert.match(config,/script-src 'self'; script-src-elem 'self'; script-src-attr 'none';/);
assert.doesNotMatch(config,/script-src(?:-elem)?[^;]*'unsafe-inline'/);
assert.match(config,/style-src 'self' https:\/\/fonts\.googleapis\.com; style-src-elem 'self' https:\/\/fonts\.googleapis\.com; style-src-attr 'none';/,'stylesheets are restricted to the app and Google Fonts; style attributes are blocked');
assert.doesNotMatch(config,/style-src(?:-elem)?[^;]*'unsafe-inline'/);
console.log('Strict script CSP, OAuth bootstrap, and delegated UI action checks passed');
