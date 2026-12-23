'use strict';
// The Google sign-in smoke entry has three pieces: a configuration parser, a
// service factory, and a starter that binds a port. Only the parser had a test;
// the two functions that decide what is created and what a caller is told when it
// fails had no coverage at all. Everything here is injected, so nothing listens
// on a real port and no provider is contacted.
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createGoogleLoginSmokeService,startGoogleLoginSmoke}=require('../server/google-login-smoke-entry.cjs');

const origin='https://smoke.example';
const env={ENABLE_GOOGLE_LOGIN_SMOKE:'1',SHARED_ORIGIN:origin,SHARED_GOOGLE_CLIENT_ID:'123-test.apps.googleusercontent.com',SHARED_GOOGLE_CLIENT_SECRET:'synthetic-secret',PORT:'3000',SHARED_BIND_ADDRESS:'0.0.0.0'};

(async()=>{
  // The factory passes the configured identity through and nothing else.
  {
    const seen={};
    const server=new EventEmitter();
    const built=await createGoogleLoginSmokeService({env,
      loginFactory:async options=>{Object.assign(seen,options);return {begin(){},complete(){},cancel(){}};},
      serverFactory:options=>{seen.servered=options;return server;}});
    assert.equal(built,server,'the factory returns what the server factory built');
    assert.deepEqual(Object.keys(seen).sort(),['clientId','clientSecret','origin','servered'],'the login factory receives only the configured identity');
    assert.equal(seen.origin,origin);
    assert.equal(seen.clientId,env.SHARED_GOOGLE_CLIENT_ID);
    assert.equal(seen.clientSecret,env.SHARED_GOOGLE_CLIENT_SECRET);
    assert.equal(seen.servered.origin,origin);
    assert.equal(typeof seen.servered.login.begin,'function','the server factory receives the built login');
  }
  // A factory that throws is reported as unavailable, without the secret in the message.
  for(const [label,loginFactory] of [
    ['a rejected login factory',async()=>{throw Error('provider said synthetic-secret is wrong');}],
    ['a login factory that throws synchronously',()=>{throw Error('synthetic-secret');}],
    ['a server factory that throws',()=>{throw Error('synthetic-secret');}],
  ]){
    const serverFactory=label==='a server factory that throws'?()=>{throw Error('synthetic-secret');}:(()=>({}));
    await assert.rejects(
      ()=>createGoogleLoginSmokeService({env,loginFactory,serverFactory}),
      error=>error.message==='Google login smoke service unavailable'&&!/synthetic-secret/.test(error.message),
      label);
  }
  // A non-function factory is refused before anything is built, and configuration
  // is still read first: a bad environment fails as configuration, not as a factory.
  {
    let built=0;
    await assert.rejects(()=>createGoogleLoginSmokeService({env:{},loginFactory:async()=>{built++;},serverFactory:()=>({})}),/Invalid Google smoke configuration/);
    // undefined selects the default factory, so a wrong factory is passed as null.
    await assert.rejects(()=>createGoogleLoginSmokeService({env,loginFactory:async()=>{built++;},serverFactory:null}),/Invalid Google smoke service factory/);
    await assert.rejects(()=>createGoogleLoginSmokeService({env,loginFactory:'not a function',serverFactory:()=>({})}),/Invalid Google smoke service factory/);
    assert.equal(built,0,'no login is built when the configuration or the factories are refused');
  }
  // The starter binds the configured port and host, resolves with the server, and
  // drops its error listener once listening so a later failure is not swallowed.
  {
    const server=new EventEmitter();
    let bound=null;
    server.listen=(port,host,callback)=>{bound={port,host};callback();};
    const started=await startGoogleLoginSmoke({env,loginFactory:async()=>({}),serverFactory:()=>server});
    assert.equal(started,server);
    assert.deepEqual(bound,{port:3000,host:'0.0.0.0'});
    assert.equal(server.listenerCount('error'),0,'the temporary listen listener is removed');
  }
  // A listen that fails rejects with a fixed message instead of resolving or hanging.
  {
    const server=new EventEmitter();
    server.listen=()=>{server.emit('error',Error('EADDRINUSE synthetic-secret'));};
    await assert.rejects(()=>startGoogleLoginSmoke({env,loginFactory:async()=>({}),serverFactory:()=>server}),error=>error.message==='Listen failed');
  }
  // A service that cannot be built never reaches listen.
  {
    let listened=0;
    const server=new EventEmitter();
    server.listen=()=>{listened++;};
    await assert.rejects(()=>startGoogleLoginSmoke({env,loginFactory:async()=>{throw Error('synthetic-secret');},serverFactory:()=>server}),/Google login smoke service unavailable/);
    assert.equal(listened,0,'nothing listens when the service was not built');
  }
  // Run as a program with no opt-in flag, the entry must refuse and say so instead
  // of starting. This exercises the process entry's rejection path; its success
  // path needs a real provider and stays unverified offline.
  {
    const {spawnSync}=require('node:child_process');
    const run=spawnSync(process.execPath,['server/google-login-smoke-entry.cjs'],{env:{PATH:process.env.PATH||''},encoding:'utf8',timeout:20000});
    assert.equal(run.status,1,'the entry exits non-zero when it is not opted in');
    assert.match(`${run.stdout}${run.stderr}`,/Google login smoke configuration rejected\./);
    assert.doesNotMatch(`${run.stdout}${run.stderr}`,/started/,'nothing claims the service started');
  }
  console.log('Google login smoke service wiring checks passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
