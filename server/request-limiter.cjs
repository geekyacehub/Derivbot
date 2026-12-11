'use strict';

// Local defense-in-depth only. Peer addresses are not end-user identities behind
// a reverse proxy; never trust client-supplied forwarding headers here.
const { performance } = require('node:perf_hooks');
function createRequestLimiter({now=()=>performance.now(), maxPeers=1024, windowMs=60000, limits={login:8,accounts:30}}={}) {
  if(typeof now!=='function' || !Number.isSafeInteger(maxPeers) || maxPeers<1 || !Number.isSafeInteger(windowMs) || windowMs<1 || !limits || Object.keys(limits).length===0 || Object.values(limits).some(n=>!Number.isSafeInteger(n) || n<1)) throw Error('Invalid limiter configuration');
  const peers=new Map();
  return function allow(peer,kind){
    const time=now();
    if(typeof peer!=='string' || !peer || peer.length>128 || !Object.hasOwn(limits,kind) || !Number.isFinite(time) || time<0) return false;
    // Prune expired peers before checking capacity. A backward clock must not
    // produce free requests or retain entries indefinitely.
    for(const [key,entry] of peers) if(time<entry.start || time-entry.start>=windowMs)peers.delete(key);
    let entry=peers.get(peer);
    if(!entry){if(peers.size>=maxPeers)return false;entry={start:time,counts:Object.create(null)};peers.set(peer,entry);}
    const count=entry.counts[kind]||0;
    if(count>=limits[kind])return false;
    entry.counts[kind]=count+1;return true;
  };
}
module.exports={createRequestLimiter};
