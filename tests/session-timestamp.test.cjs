'use strict';
// A running session has no end time, so it stores null. Number(null) is 0, which
// is finite and formats as the epoch — the deployed report said
// "Started: 12/23/2026, 4:14:59 PM · ended: 12/31/1969, 4:00:00 PM" one line
// above "Stop reason: still running". These checks pin every way a session time
// can be reported, so a missing time is never shown as a 1969 date.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const elements=new Map(),store=new Map();
const el=id=>{if(!elements.has(id))elements.set(id,{value:'',textContent:'',innerHTML:'',hidden:false,style:{},classList:{add(){},remove(){}},title:''});return elements.get(id)};
const document={getElementById:el,addEventListener(){},createElement(){return {click(){},style:{}}},querySelectorAll:()=>[],documentElement:{style:{}}};
const localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
const ctx=vm.createContext({console,document,localStorage,window:{},navigator:{},setTimeout(){},clearTimeout(){},setInterval(){},clearInterval(){},location:{href:'https://example.test/',search:''},URL:{createObjectURL(){return 'blob:test'},revokeObjectURL(){}}});
vm.runInContext(fs.readFileSync('app.js','utf8'),ctx);
const run=code=>vm.runInContext(code,ctx);
const report=()=>run('sessionReportText()');

// 1. The trap itself, so the fix cannot look arbitrary.
assert.equal(Number(null),0,'Number(null) is 0: a null end time must never be converted');
assert.equal(Number.isFinite(Number(null)),true,'0 is finite, which is how the epoch leaked in');

// 2. A running session reports an unknown end time, never the epoch.
run("S.auto={...S.auto,sessionId:'session-one',mode:'simulation',running:true,startedAt:1766512499000,endedAt:null,stopReason:''}");
let text=report();
assert.match(text,/^Started: /m,'the report names the start');
assert.match(text,/ended: —/,'an unfinished session has no end time');
assert.doesNotMatch(text,/1969|1970/,'no epoch date survives into the report');
assert.match(text,/Stop reason: still running/,'the stop reason agrees the session is running');
assert.doesNotMatch(text,/\(0 s\)/,'no duration is invented for a running session');

// 3. A stopped session reports both times and the elapsed seconds.
run("S.auto={...S.auto,running:false,endedAt:1766512559000,stopReason:'Stopped by the operator.'}");
text=report();
assert.match(text,/ended: (?!—)/,'a stopped session has an end time');
assert.match(text,/ \(60 s\)/,'the elapsed seconds come from the two real times');
assert.match(text,/Stop reason: Stopped by the operator\./);

// 4. Missing or non-numeric times are unknown, not the epoch.
for(const value of ['undefined','null','"1766512499000"','NaN','{}','""']){
  run(`S.auto={...S.auto,sessionId:'session-one',startedAt:1766512499000,endedAt:${value}}`);
  assert.match(report(),/ended: —/,`endedAt=${value} is unknown`);
  assert.doesNotMatch(report(),/1969|1970/,`endedAt=${value} prints no epoch date`);
}

// 5. The start guide counts a session only when one actually ran: the same null
//    conversion used to mark "start a session" done for a session that never
//    started, because null is finite once converted.
run("S.connected=true; S.feed='deriv'; S.selected='R_75'; S.ticks={R_75:[1,2]}; S.auto={...S.auto,endedAt:null,running:false}");
let steps=run('startGuideState()');
assert.equal(steps[2].done,false,'a never-ended, never-running session does not count as started');
assert.equal(steps[2].hint.startsWith('Start on Demo first.'),true,'the guide still asks for a session');
run("S.auto={...S.auto,endedAt:null,running:true}");
assert.equal(run('startGuideState()')[2].done,true,'a running session counts as started');
run("S.auto={...S.auto,running:false,endedAt:1766512559000}");
assert.equal(run('startGuideState()')[2].done,true,'a finished session counts as started');

// 6. The report stays plain text: no markup, no tab characters, one line per fact.
run("S.auto={...S.auto,sessionId:'session-one',endedAt:null}");
text=report();
assert.equal(/[<>]/.test(text),false,'the report carries no markup');
assert.equal(text.includes('\t'),false,'the report is not tab-separated');
assert.equal(text.split('\n')[0],'Auto-Trader session report','the report keeps its heading');
console.log('Session timestamp reporting checks passed');
