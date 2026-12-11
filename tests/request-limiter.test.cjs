'use strict';
const assert=require('node:assert/strict');
const {createRequestLimiter}=require('../server/request-limiter.cjs');
assert.throws(()=>createRequestLimiter({maxPeers:0}));
assert.throws(()=>createRequestLimiter({limits:{login:0}}));
let now=100;
const allow=createRequestLimiter({now:()=>now,maxPeers:2,windowMs:1000,limits:{login:2,accounts:1}});
assert.equal(allow('peer1','login'),true);assert.equal(allow('peer1','login'),true);assert.equal(allow('peer1','login'),false);
assert.equal(allow('peer1','accounts'),true);assert.equal(allow('peer1','accounts'),false);
assert.equal(allow('peer2','login'),true);assert.equal(allow('peer3','login'),false);
assert.equal(allow('', 'login'),false);assert.equal(allow('peer1','__proto__'),false);
now=1099;assert.equal(allow('peer1','login'),false);now=1100;assert.equal(allow('peer3','login'),true);assert.equal(allow('peer1','login'),true);
now=1;assert.equal(allow('peer2','login'),true); // clock reset discards stale windows
now=NaN;assert.equal(allow('peer2','login'),false);
console.log('Request limiter checks passed');
