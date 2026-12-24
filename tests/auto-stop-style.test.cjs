'use strict';
// One button starts the Auto-Trader and stops it, so its label and its colour both
// have to follow the action. The markup shipped it permanently green, which left a
// running session's only way out styled like the call to begin; these checks keep
// the two states in sync and keep every label write inside one function.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('app.js','utf8');
const html=fs.readFileSync('index.html','utf8');
const css=fs.readFileSync('style.css','utf8');

const elements=new Map(),store=new Map();
function element(id){
  if(!elements.has(id)){
    const classes=new Set();
    elements.set(id,{id,value:'',textContent:'',innerHTML:'',hidden:false,style:{},title:'',
      classList:{add(...names){names.forEach(name=>classes.add(name));},remove(...names){names.forEach(name=>classes.delete(name));},contains:name=>classes.has(name),names:()=>[...classes].sort()}});
  }
  return elements.get(id);
}
const document={getElementById:element,addEventListener(){},createElement(){return {click(){},style:{}}},querySelectorAll:()=>[],documentElement:{style:{}}};
const ctx=vm.createContext({console,document,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)},window:{},navigator:{},setTimeout(){},clearTimeout(){},setInterval(){},clearInterval(){},location:{href:'https://example.test/',search:''},URL:{createObjectURL(){return 'blob:test'},revokeObjectURL(){}}});
vm.runInContext(src,ctx);
const run=code=>vm.runInContext(code,ctx);
const button=()=>element('autoStartBtn');

// 1. The shipped markup is the stopped state: it says start and it is green.
assert.match(html,/<button class="btn btn-green btn-lg" id="autoStartBtn"[^>]*>▶ START AUTO-TRADER<\/button>/,'the idle markup pairs the start label with the green style');

// 2. Running: stop label, danger style, no green left over.
for(const name of ['btn','btn-lg','btn-green'])button().classList.add(name);
run('setAutoStartAffordance(true)');
assert.equal(button().textContent,'■ STOP AUTO-TRADER','a running session offers stop');
assert.equal(button().classList.contains('btn-red'),true,'a running session uses the danger style');
assert.equal(button().classList.contains('btn-green'),false,'no green remains on a running session');
assert.deepEqual(button().classList.names(),['btn','btn-lg','btn-red'],'only the colour class changed');

// 3. Stopping restores exactly the shipped state, and repeats change nothing.
run('setAutoStartAffordance(false)');
assert.equal(button().textContent,'▶ START AUTO-TRADER');
assert.deepEqual(button().classList.names(),['btn','btn-green','btn-lg'],'the idle classes come back');
for(let i=0;i<3;i++){run('setAutoStartAffordance(true)');run('setAutoStartAffordance(false)');}
assert.deepEqual(button().classList.names(),['btn','btn-green','btn-lg'],'repeated toggles do not accumulate classes');
assert.equal(button().textContent,'▶ START AUTO-TRADER');

// 4. Both real paths go through the one function, and no other code writes the
//    label: a second writer is how the text and the colour drift apart again.
assert.equal([...src.matchAll(/\$\(\s*'autoStartBtn'\s*\)\.textContent\s*=/g)].length,0,'nothing outside the helper writes the button label');
assert.equal([...src.matchAll(/setAutoStartAffordance\(true\)/g)].length,1,'the start path marks the running state');
assert.equal([...src.matchAll(/setAutoStartAffordance\(false\)/g)].length,1,'the stop path marks the stopped state');
assert.ok(/function setAutoStartAffordance\(running\)\{[\s\S]{0,400}classList\.remove\(running\?'btn-green':'btn-red'\)/.test(src),'the helper swaps the colour class with the label');

// 5. The swap is visible: both classes are styled and they are not the same colour.
const rule=name=>{
  const matches=[...css.matchAll(new RegExp(`\\${name}\\{([^}]*)\\}`, 'g'))].map(match=>match[1]).filter(body=>/background/.test(body));
  assert.ok(matches.length>0,`${name} must be styled`);
  return matches[matches.length-1];
};
const green=rule('.btn-green'),red=rule('.btn-red');
assert.notEqual(green,red,'the two states cannot look identical');

// 6. The label alone still carries the action for anyone who cannot see colour.
assert.match(src,/running\?'■ STOP AUTO-TRADER':'▶ START AUTO-TRADER'/,'the label states the action without colour');
console.log('Auto-Trader start/stop affordance checks passed');
