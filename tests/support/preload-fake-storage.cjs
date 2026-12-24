'use strict';
// `node --require` hook: whenever the entry point requires its real storage module,
// hand it tests/support/fake-main-oauth-storage.cjs instead. Only the entry point's
// own specifier is redirected, so every other module resolves normally.
const Module=require('node:module');
const path=require('node:path');
const stub=path.join(__dirname,'fake-main-oauth-storage.cjs');
const resolve=Module._resolveFilename;
Module._resolveFilename=function(request,parent,...rest){
  if(request==='./main-oauth-pg.cjs')return stub;
  return resolve.call(this,request,parent,...rest);
};
