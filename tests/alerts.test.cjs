'use strict';
// Alerts are tab-local notices. The drawer, the top-bar count and the empty
// state are rendered from one place, so they cannot disagree, and alert text is
// never interpreted as markup.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('app.js','utf8');
function harness(){
  const elements=new Map(),store=new Map();
  function el(id){
    if(!elements.has(id)) elements.set(id,{
      id,value:'',textContent:'',innerHTML:'',checked:false,hidden:false,disabled:false,dataset:{},style:{},children:[],attributes:{},
      classList:{set:new Set(),add(c){this.set.add(c)},remove(c){this.set.delete(c)},contains(c){return this.set.has(c)},
        toggle(c,force){const on=force===undefined?!this.set.has(c):Boolean(force);if(on)this.set.add(c);else this.set.delete(c);return on}},
      setAttribute(name,value){this.attributes[name]=String(value)},
      getAttribute(name){return this.attributes[name]??null},
      appendChild(node){this.children.push(node)},
      querySelector(){return null},
      addEventListener(){},focus(){this.focused=true}
    });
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
 h.run('renderAlerts()');
 assert.match(h.el('alertsList').innerHTML,/class="empty-state compact"/,'an empty drawer explains itself');
 assert.match(h.el('alertsList').innerHTML,/No alerts yet/);
 assert.equal(h.el('alertsSummary').textContent,'None in this tab');
 assert.equal(h.el('alertCount').textContent,'0');

 h.run("addAlert('Quote rejected <img src=x onerror=alert(1)>')");
 assert.match(h.el('alertsList').innerHTML,/class="alert-item"/);
 assert.match(h.el('alertsList').innerHTML,/&lt;img src=x onerror=alert\(1\)&gt;/,'alert text is escaped');
 assert.equal(/<img/.test(h.el('alertsList').innerHTML),false,'no raw markup reaches the drawer');
 assert.equal(h.el('alertCount').textContent,'1','the top-bar count follows the list');
 assert.equal(h.el('alertsSummary').textContent,'1 in this tab');

 h.run("addAlert('second notice')");
 assert.equal(h.el('alertCount').textContent,'2');
 assert.ok(h.el('alertsList').innerHTML.indexOf('second notice')<h.el('alertsList').innerHTML.indexOf('Quote rejected'),'newest alert comes first');

 h.run('clearAlerts()');
 assert.match(h.el('alertsList').innerHTML,/No alerts yet/,'clearing returns the empty state');
 assert.equal(h.el('alertCount').textContent,'0');
 assert.equal(h.el('alertsSummary').textContent,'None in this tab');
 assert.match(h.el('toast').textContent,/Alerts cleared in this tab/);

 h.run('for(let i=0;i<40;i++) addAlert("notice "+i)');
 assert.equal(h.el('alertCount').textContent,'30','the list stays capped at 30 notices');
 assert.equal(h.run('S.alerts.length'),30);
}
{
 const h=harness();
 h.run('toggleAlerts()');
 assert.equal(h.el('alertsDrawer').classList.contains('open'),true);
 assert.equal(h.el('alertsToggle').getAttribute('aria-expanded'),'true');
 h.run('toggleAlerts()');
 assert.equal(h.el('alertsDrawer').classList.contains('open'),false);
 assert.equal(h.el('alertsToggle').getAttribute('aria-expanded'),'false');
 h.run("toggleAlerts(); closeAlerts(true)");
 assert.equal(h.el('alertsDrawer').classList.contains('open'),false,'Escape closes the drawer');
 assert.equal(h.el('alertsToggle').getAttribute('aria-expanded'),'false');
}
console.log('Alert drawer, count and escaping checks passed');
