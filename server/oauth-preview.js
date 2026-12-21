'use strict';
// Isolated demo-only browser client. Tokens stay server-side; this client only requests market data.
(() => {
  const $=id=>document.getElementById(id);
  const SYMBOL=/^[A-Za-z0-9_.-]{1,64}$/;
  const ACCOUNT=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
  const resultStatus=new URLSearchParams(location.search).get('status');
  let accounts=[],socket=null,current=null,requestId=0,subscription=null,lastTickAt=null,revision=0,logoutInProgress=false;
  const notice=text=>{$('authStatus').textContent=text;};
  function stopFeed(message='No feed connected.'){
    const old=socket;socket=null;current=null;subscription=null;lastTickAt=null;
    if(old)try{old.close();}catch{}
    $('feedStatus').textContent=message;$('lastPrice').textContent='No recent tick received.';
  }
  function resetAccounts(){accounts=[];$('accountSelect').replaceChildren();$('accountPanel').hidden=true;}
  async function loadSession(){
    if(logoutInProgress || $('loginForm').querySelector('button').disabled)return;
    const attempt=++revision;
    try{
      const status=await fetch('/auth/session',{credentials:'same-origin',cache:'no-store'});
      if(!status.ok)throw Error();
      const session=await status.json();
      if(attempt!==revision)return;
      if(typeof session.authenticated!=='boolean')throw Error();
      if(!session.authenticated){stopFeed();resetAccounts();$('logout').hidden=true;$('loginForm').hidden=false;notice(resultStatus==='failed'?'Sign-in was canceled or not completed; no session was created.':'Sign in with a demo account to test account filtering and market data. Deriv will request trade-capable permission.');return;}
      $('logout').hidden=false;$('loginForm').hidden=true;notice('Signed in. Choose a demo account for market data; order requests are rejected here.');
      const response=await fetch('/auth/accounts',{credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(attempt!==revision)return;
      if(!Array.isArray(data.accounts) || data.accounts.length>100)throw Error();
      const seen=new Set();
      for(const a of data.accounts){
        if(!a || typeof a.accountId!=='string' || !ACCOUNT.test(a.accountId) || seen.has(a.accountId) || a.mode!=='demo' || typeof a.currency!=='string' || !/^[A-Z0-9]{2,12}$/.test(a.currency))throw Error();
        seen.add(a.accountId);
      }
      const oldValue=$('accountSelect').value,selected=oldValue?accounts[Number(oldValue)]:null;
      const nextAccounts=data.accounts.map(a=>({accountId:a.accountId,mode:a.mode,currency:a.currency}));
      if(current && !nextAccounts.some(a=>a.accountId===current.accountId && a.mode===current.mode && a.currency===current.currency))stopFeed('Account is no longer available.');
      accounts=nextAccounts;
      $('accountSelect').replaceChildren();
      const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Select an account';placeholder.disabled=true;placeholder.selected=true;$('accountSelect').appendChild(placeholder);
      accounts.forEach((a,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=`Demo · ${a.accountId} · ${a.currency}`;$('accountSelect').appendChild(option);});
      if(selected){const index=accounts.findIndex(a=>a.accountId===selected.accountId && a.mode===selected.mode && a.currency===selected.currency);if(index>=0)$('accountSelect').value=String(index);}
      $('accountPanel').hidden=false;$('connect').disabled=!accounts.length;
      if(!accounts.length)notice('No active accounts were returned.');
    }catch{if(attempt!==revision)return;stopFeed();resetAccounts();$('loginForm').hidden=false;notice('Session or account list unavailable. Refresh or sign in again.');}
  }
  function connect(){
    const value=$('accountSelect').value, index=Number(value), market=$('market').value.trim();
    if(!value || !Number.isInteger(index) || !accounts[index] || accounts[index].mode!=='demo' || !SYMBOL.test(market)){ $('feedStatus').textContent='Select a demo account and enter a valid market code.';return; }
    stopFeed('Connecting market data feed…');
    const account=accounts[index], protocol=location.protocol==='https:'?'wss:':'ws:';
    let ws;try{ws=new WebSocket(protocol+'//'+location.host+'/auth/stream');}catch{$('feedStatus').textContent='Could not open the market data feed.';return;}
    socket=ws;current={...account,market,req:++requestId,ready:false};
    ws.onopen=()=>{if(socket===ws)ws.send(JSON.stringify({accountId:account.accountId,mode:account.mode}));};
    ws.onmessage=event=>{
      if(socket!==ws || !current)return;
      let d;try{d=JSON.parse(event.data);}catch{return;}
      if(!d || typeof d!=='object' || Array.isArray(d))return;
      if(d.type==='ready'){
        if(current.ready)return;
        if(!d.account || d.account.accountId!==current.accountId || d.account.mode!==current.mode || d.account.currency!==current.currency){stopFeed('Account response did not match your selection.');return;}
        current.ready=true;
        ws.send(JSON.stringify({ticks:current.market,subscribe:1,req_id:current.req}));$('feedStatus').textContent='Connected. Waiting for a correlated tick.';return;
      }
      if(!current.ready)return;
      if(d.error && d.req_id===current.req){stopFeed('Market subscription was rejected or unavailable.');return;}
      if(!d.tick || d.tick.symbol!==current.market || typeof d.tick.quote!=='number' || !Number.isFinite(d.tick.quote) || d.tick.quote<=0)return;
      if(d.echo_req && d.echo_req.ticks!==undefined && d.echo_req.ticks!==current.market)return;
      const hasReq=d.req_id!==undefined && d.req_id!==null;
      if(hasReq && d.req_id!==current.req)return;
      const hasSub=d.subscription!==undefined && d.subscription!==null;
      const id=hasSub && typeof d.subscription?.id==='string' && d.subscription.id.length>0 && d.subscription.id.length<=256?d.subscription.id:null;
      if(hasSub && !id || id && subscription && id!==subscription || !hasReq && (!id || id!==subscription))return;
      if(id && !subscription)subscription=id;
      const pip=d.tick.pip_size, quote=d.tick.quote;
      const price=Number.isInteger(pip) && pip>=0 && pip<=10 && Number(quote.toFixed(pip))===quote?quote.toFixed(pip):String(quote);
      lastTickAt=Date.now();$('feedStatus').textContent='Market data feed connected; updates may be incomplete.';
      $('lastPrice').textContent=`Last browser-received ${current.market} price: ${price}. Not a guaranteed current or entry price.`;
    };
    ws.onclose=()=>{if(socket===ws){stopFeed('Feed disconnected.');loadSession();}};
    ws.onerror=()=>{if(socket===ws){stopFeed('Feed connection unavailable.');loadSession();}};
  }
  async function logout(){
    if(logoutInProgress)return;
    logoutInProgress=true;
    const attempt=++revision;
    stopFeed();resetAccounts();
    try{
      const response=await fetch('/auth/logout',{method:'POST',credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw Error();
      if(attempt!==revision)return;
      $('logout').hidden=true;$('loginForm').hidden=false;notice('Signed out.');
    }catch{if(attempt===revision)notice('Sign-out could not be confirmed. Retry or close this browser session.');}
    finally{logoutInProgress=false;}
  }
  $('loginForm').addEventListener('submit',async event=>{
    event.preventDefault();
    const button=$('loginForm').querySelector('button');
    if(button.disabled)return;
    button.disabled=true;notice('Starting sign-in…');
    try{
      const response=await fetch('/auth/start',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
      if(!response.ok)throw Error();
      const data=await response.json(), destination=new URL(data.authorizationUrl);
      if(destination.origin!=='https://oauth.deriv.com' || destination.pathname!=='/oauth2/authorize' || destination.username || destination.password || destination.hash)throw Error();
      location.assign(destination.href);
    }catch{button.disabled=false;notice('Could not start sign-in. Please try again.');}
  });
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')loadSession();});
  $('connect').addEventListener('click',connect);
  $('stop').addEventListener('click',()=>stopFeed());
  $('logout').addEventListener('click',logout);
  setInterval(()=>{if(lastTickAt!==null && (Date.now()-lastTickAt>10000 || Date.now()<lastTickAt)){$('lastPrice').textContent='No recent tick received; last price is stale.';}},1000);
  if(location.search)try{history.replaceState(null,'','/oauth-preview');}catch{}
  loadSession();
})();
