'use strict';
// The entry point's last uncovered region was the code that runs only when the
// process is launched: the storage stage table, the listener, the prune timer, the
// bind failure and the signal handlers. Storage itself needs PostgreSQL, so the
// success paths here run the real entry point with its storage module stubbed —
// these checks prove the process wires up and shuts down, not that storage opens.
const assert=require('node:assert/strict'),http=require('node:http'),net=require('node:net'),path=require('node:path');
const {spawn}=require('node:child_process');

const BACKEND='https://oauth.derivbot.geekyacedigitalhub.com',UI='https://derivbot.geekyacedigitalhub.com';
const storageKey=Buffer.alloc(32,17).toString('base64url');
const baseEnv={
  // Passed through only so this suite can be measured with NODE_V8_COVERAGE like
  // the others: the interesting code runs in the children, not in this process.
  ...(process.env.NODE_V8_COVERAGE?{NODE_V8_COVERAGE:process.env.NODE_V8_COVERAGE}:{}),
  PATH:process.env.PATH||'',OAUTH_MAIN_ENABLE:'1',OAUTH_MAIN_ORIGIN:BACKEND,OAUTH_MAIN_UI_ORIGIN:UI,
  OAUTH_MAIN_RETURN_URL:UI+'/',OAUTH_MAIN_CLIENT_ID:'oauth-client-test',
  OAUTH_MAIN_DATABASE_URL:'postgresql://derivbot_main_oauth_runtime:synthetic-password@db.invalid:5432/main_oauth',
  OAUTH_MAIN_STORAGE_KEY:storageKey,OAUTH_MAIN_STORAGE_KEY_ID:'v1',OAUTH_MAIN_DERIV_APP_ID:'3537r7fsf72xi3NPXfIaH'
};
const preload=path.resolve('tests/support/preload-fake-storage.cjs');
function freePort(){
  return new Promise((resolve,reject)=>{
    const probe=net.createServer();
    probe.once('error',reject);
    probe.listen(0,'127.0.0.1',()=>{const {port}=probe.address();probe.close(()=>resolve(port));});
  });
}
function launch(env,{stubStorage=false}={}){
  const args=stubStorage?['--require',preload,'server/main-trading-entry.cjs']:['server/main-trading-entry.cjs'];
  const child=spawn(process.execPath,args,{env,cwd:process.cwd()});
  const state={stdout:'',stderr:'',code:null,signal:null};
  child.stdout.on('data',chunk=>{state.stdout+=chunk;});
  child.stderr.on('data',chunk=>{state.stderr+=chunk;});
  const done=new Promise(resolve=>child.once('exit',(code,signal)=>{state.code=code;state.signal=signal;resolve(state);}));
  return {child,state,done};
}
async function waitFor(predicate,label,timeout=20000){
  const started=Date.now();
  while(Date.now()-started<timeout){
    if(predicate())return;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  throw Error(`timed out waiting for ${label}`);
}
function health(port){
  return new Promise((resolve,reject)=>{
    const request=http.request({hostname:'127.0.0.1',port,path:'/health',method:'GET',headers:{Host:new URL(BACKEND).host},agent:false},res=>{
      const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks).toString()}));
    });
    request.once('error',reject);request.end();
  });
}
const running=[];
(async()=>{
  // 1. A database that never answers is named at the storage stage, not as a
  //    generic startup failure, and the password is never printed.
  const unreachable=launch({...baseEnv,PORT:String(await freePort())});
  running.push(unreachable.child);
  const failed=await unreachable.done;
  assert.equal(failed.code,1,'a startup that cannot reach storage exits non-zero');
  assert.match(failed.stderr,/Main OAuth startup failed during database connection\./,'the operator is told which stage failed');
  assert.doesNotMatch(failed.stdout,/started with durable storage/,'nothing claims the service started');
  assert.doesNotMatch(failed.stderr,/durable database initialization|configuration validation/,'the failure is not the generic stage');
  assert.equal(failed.stderr.includes('synthetic-password'),false,'the database password is never printed');
  assert.equal(failed.stderr.includes(storageKey),false,'the storage key is never printed');

  // 2. A port that is already taken is a named failure too, and storage is closed
  //    instead of being left open behind a process that cannot serve.
  const blocker=net.createServer();
  await new Promise(resolve=>blocker.listen(0,'127.0.0.1',resolve));
  const busyPort=blocker.address().port;
  try{
    const occupied=launch({...baseEnv,PORT:String(busyPort)},{stubStorage:true});
    running.push(occupied.child);
    const blocked=await occupied.done;
    assert.equal(blocked.code,1,'an address in use exits non-zero');
    assert.match(blocked.stderr,/Main OAuth service could not start\./);
    assert.match(blocked.stderr,/fake-storage-closed/,'the storage handle is closed when the listener fails');
    assert.match(blocked.stderr,/fake-storage-pruned/,'startup prunes durable state before listening');
    assert.doesNotMatch(blocked.stdout,/started with durable storage/);
  }finally{
    await new Promise(resolve=>blocker.close(resolve));
  }

  // 3 and 4. A successful start announces itself, answers, and stops on either
  //    signal without leaving the socket or the storage open.
  for(const signal of ['SIGTERM','SIGINT']){
    const port=await freePort();
    const started=launch({...baseEnv,PORT:String(port)},{stubStorage:true});
    running.push(started.child);
    try{
      await waitFor(()=>/started with durable storage/.test(started.state.stdout),`the ${signal} run to listen`);
      assert.match(started.state.stderr,/fake-storage-pruned/,'the prune timer starts with the service');
      const live=await health(port);
      assert.equal(live.status,200,'the listener answers health once storage is open');
      assert.equal(started.state.code,null,'the service stays up until it is told to stop');
      started.child.kill(signal);
      const stopped=await started.done;
      assert.equal(stopped.code,0,`${signal} stops the service cleanly`);
      assert.match(stopped.stderr,/fake-storage-closed/,`${signal} closes the storage handle`);
      assert.doesNotMatch(stopped.stderr,/Main OAuth service could not start|startup failed/);
    }finally{
      if(started.state.code===null)started.child.kill('SIGKILL');
    }
  }
  console.log('Main OAuth startup, listen and shutdown checks passed');
})().catch(error=>{for(const child of running)if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');console.error(error);process.exitCode=1;});
