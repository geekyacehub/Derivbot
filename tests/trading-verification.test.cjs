'use strict';
// Before the trading terminal reports a verified account it asks Deriv for the
// balance over the freshly opened OTP socket and refuses anything that does not
// clearly belong to the selected account. Those two rules decide whether a Real
// terminal is handed a balance, so they are asserted here directly instead of
// only through the socket-level upgrade test. No network: the upstream is an
// emitter, and every message below is a fixture.
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {balanceFromMessage,verifyBrokerAccount}=require('../server/trading-upgrade.cjs');

const account={accountId:'REAL1',mode:'real',currency:'EUR'};
const other={accountId:'REAL2',mode:'real',currency:'EUR'};
const good=(overrides={})=>({msg_type:'balance',req_id:7,balance:{balance:198.25,currency:'EUR',loginid:'REAL1'},...overrides});

// A message is a balance for this account only when the request it echoes, the
// account it names and the currency it reports all agree.
assert.equal(balanceFromMessage(good(),account,7),198.25);
assert.equal(balanceFromMessage(good({req_id:'7'}),account,7),198.25,'a decimal-string echo is the same request');
assert.equal(balanceFromMessage(good({balance:{amount:4.5,currency:'EUR',loginid:'REAL1'}}),account,7),4.5,'amount is accepted where balance is absent');
assert.equal(balanceFromMessage(good({balance:{balance:'12.50',currency:'EUR',loginid:'REAL1'}}),account,7),12.5,'a decimal string is read as a number');
assert.equal(balanceFromMessage(good({balance:{balance:'1.5e2',currency:'EUR',loginid:'REAL1'}}),account,7),150,'an exponent string is read as a number');
assert.equal(balanceFromMessage(good({balance:{balance:0,currency:'EUR',loginid:'REAL1'}}),account,7),0,'a zero balance is a balance');
assert.equal(balanceFromMessage(good({balance:{balance:5,currency:'EUR',account_id:'REAL1'}}),account,7),5,'account_id identifies the account');
assert.equal(balanceFromMessage(good({balance:{balance:5,currency:'EUR'},loginid:'REAL1'}),account,7),5,'a top-level loginid identifies the account');

for(const [label,message,expected] of [
  ['another request',good({req_id:8}),null],
  ['a request id that only resembles it',good({req_id:'07'}),null],
  ['another account',good({balance:{balance:198.25,currency:'EUR',loginid:'REAL2'}}),null],
  ['no account identity',good({balance:{balance:198.25,currency:'EUR'}}),null],
  ['another currency',good({balance:{balance:198.25,currency:'USD',loginid:'REAL1'}}),null],
  ['a lower-case currency',good({balance:{balance:198.25,currency:'eur',loginid:'REAL1'}}),null],
  ['a numeric but non-decimal balance',good({balance:{balance:'12,50',currency:'EUR',loginid:'REAL1'}}),null],
  ['an infinite balance',good({balance:{balance:Infinity,currency:'EUR',loginid:'REAL1'}}),null],
  ['a NaN balance',good({balance:{balance:NaN,currency:'EUR',loginid:'REAL1'}}),null],
  ['a balance that is an object',good({balance:{balance:{},currency:'EUR',loginid:'REAL1'}}),null],
  ['a balance that is a boolean',good({balance:{balance:true,currency:'EUR',loginid:'REAL1'}}),null],
  ['a balance list',good({balance:[198.25]}),null],
  ['a balance without a currency',good({balance:{balance:198.25,loginid:'REAL1'}}),null],
  ['a numeric currency',good({balance:{balance:198.25,currency:978,loginid:'REAL1'}}),null],
  ['a message list',[good()],null],
  ['a string message','not json',null],
  ['nothing',null,null],
]){
  assert.equal(balanceFromMessage(message,account,7),expected,label);
}
assert.equal(balanceFromMessage(good(),other,7),null,'a different selected account is not satisfied by this message');
assert.equal(balanceFromMessage(good(),{...account,currency:'USD'},7),null,'a different selected currency is not satisfied by this message');

function upstream(){
  const emitter=new EventEmitter();
  emitter.sent=[];
  emitter.readyState=1;
  emitter.send=payload=>{emitter.sent.push(payload);};
  return emitter;
}
const reqIdOf=socket=>JSON.parse(socket.sent[0]).req_id;
const settle=promise=>promise.then(value=>({value}),error=>({error:error.message}));
// Every timer inside verifyBrokerAccount is unref'd, so a verification that never
// settles would let this process exit quietly and the file would pass. This one
// keeps the loop alive and fails instead.
const guard=setTimeout(()=>{console.error('Trading account verification checks timed out');process.exit(1);},15000);

(async()=>{
  // A matching message resolves with the balance and leaves no listeners behind.
  {
    const socket=upstream();
    const pending=verifyBrokerAccount(socket,account,async()=>true);
    const reqId=reqIdOf(socket);
    assert.deepEqual(Object.keys(JSON.parse(socket.sent[0])).sort(),['balance','req_id'],'the probe asks only for a balance');
    socket.emit('message',Buffer.from(JSON.stringify({msg_type:'balance',req_id:reqId,balance:{balance:198.25,currency:'EUR',loginid:'REAL1'}})),false);
    assert.deepEqual(await settle(pending),{value:198.25});
    assert.equal(socket.listenerCount('message'),0,'the message listener is removed once verification settles');
    assert.equal(socket.listenerCount('error'),0,'the error listener is removed too, so later failures cannot crash the process');
    assert.equal(socket.listenerCount('close'),0);
  }
  // A live session check that says no turns a good balance into a refusal.
  {
    const socket=upstream();
    const pending=verifyBrokerAccount(socket,account,async()=>false);
    socket.emit('message',Buffer.from(JSON.stringify({msg_type:'balance',req_id:reqIdOf(socket),balance:{balance:1,currency:'EUR',loginid:'REAL1'}})),false);
    assert.deepEqual(await settle(pending),{error:'Account session unavailable'});
  }
  // A session check that throws is also a refusal.
  {
    const socket=upstream();
    const pending=verifyBrokerAccount(socket,account,async()=>{throw Error('logout raced the check');});
    socket.emit('message',Buffer.from(JSON.stringify({msg_type:'balance',req_id:reqIdOf(socket),balance:{balance:1,currency:'EUR',loginid:'REAL1'}})),false);
    assert.deepEqual(await settle(pending),{error:'Account session unavailable'});
  }
  // Anything the probe cannot read as this account's balance ends verification.
  const refused=async(label,emit)=>{
    const socket=upstream();
    const pending=verifyBrokerAccount(socket,account,async()=>true);
    emit(socket,reqIdOf(socket));
    assert.deepEqual(await settle(pending),{error:'Account verification unavailable'},label);
    assert.equal(socket.listenerCount('message'),0,`${label}: listeners are released`);
  };
  await refused('binary frame',(socket)=>socket.emit('message',Buffer.from([1,2,3]),true));
  await refused('invalid utf-8',(socket)=>socket.emit('message',Buffer.from([0xff,0xfe]),false));
  await refused('invalid json',(socket)=>socket.emit('message','{',false));
  await refused('an oversized payload',(socket)=>socket.emit('message',Buffer.alloc(256*1024+1,0x20),false));
  await refused('an error envelope',(socket,reqId)=>socket.emit('message',JSON.stringify({error:{code:'AuthorizationRequired'},req_id:reqId}),false));
  await refused('a balance for another account',(socket,reqId)=>socket.emit('message',JSON.stringify({req_id:reqId,balance:{balance:1,currency:'EUR',loginid:'REAL2'}}),false));
  await refused('a reply that is not a balance',(socket,reqId)=>socket.emit('message',JSON.stringify({msg_type:'ping',req_id:reqId}),false));
  await refused('a message carrying a token',(socket,reqId)=>socket.emit('message',JSON.stringify({req_id:reqId,balance:{balance:1,currency:'EUR',loginid:'REAL1'},note:'Bearer abc'}),false));
  // Frames that echo no request id — including a JSON array — are ignored, not
  // treated as an answer, so verification keeps waiting for its own reply.
  {
    const socket=upstream();
    const pending=verifyBrokerAccount(socket,account,async()=>true);
    const reqId=reqIdOf(socket);
    socket.emit('message',JSON.stringify({req_id:reqId+1,balance:{balance:1,currency:'EUR',loginid:'REAL1'}}),false);
    socket.emit('message','[1,2]',false);
    assert.equal(socket.listenerCount('message'),1,'an unrelated message leaves verification waiting');
    socket.emit('message',JSON.stringify({req_id:reqId,balance:{balance:2,currency:'EUR',loginid:'REAL1'}}),false);
    assert.deepEqual(await settle(pending),{value:2});
  }
  // The socket failing or closing while waiting is a refusal, not a hang.
  {
    const socket=upstream();
    const pending=verifyBrokerAccount(socket,account,async()=>true);
    socket.emit('close');
    assert.deepEqual(await settle(pending),{error:'Account verification unavailable'});
    assert.equal(socket.listenerCount('error'),0);
  }
  {
    const socket=upstream();
    const pending=verifyBrokerAccount(socket,account,async()=>true);
    socket.emit('error',Error('socket reset'));
    assert.deepEqual(await settle(pending),{error:'Account verification unavailable'});
  }
  // A probe that cannot even be sent refuses immediately.
  {
    const socket=upstream();
    socket.send=()=>{throw Error('socket already closing');};
    assert.deepEqual(await settle(verifyBrokerAccount(socket,account,async()=>true)),{error:'Account verification unavailable'});
    assert.equal(socket.listenerCount('error'),0,'a refused probe leaves no listener that could throw later');
  }
  clearTimeout(guard);
  console.log('Trading account verification checks passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
