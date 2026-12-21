'use strict';
// Feature-gated main-site OAuth test client. Tokens and the PKCE verifier stay
// on the isolated staging backend; this UI can request demo market data only.
(()=>{
  const UI_ORIGIN='https://derivbot.geekyacedigitalhub.com';
  const API_ORIGIN='https://oauth-preview.derivbot.geekyacedigitalhub.com';
  const TEST_KEY='dbx_oauth_staging_test',RETURN_KEY='dbx_oauth_staging_return_status';
  if(location.origin!==UI_ORIGIN||location.pathname!=='/')return;
  const page=new URL(location.href);
  let enabled=page.searchParams.getAll('deriv_oauth').length===1&&page.searchParams.get('deriv_oauth')==='staging';
  try{enabled=enabled||sessionStorage.getItem(TEST_KEY)==='1';}catch{}
  // A production backend also returns ?status=complete|failed. Do not mistake
  // that main-site callback for this isolated staging-only demo test.
  if(!enabled)return;
  const statusValues=page.searchParams.getAll('status');
  let returned=statusValues.length===1&&['complete','failed'].includes(statusValues[0])?statusValues[0]:'';
  let returnStatusStored=false;
  try{
    if(returned){sessionStorage.setItem(RETURN_KEY,returned);returnStatusStored=true;}
    else{const saved=sessionStorage.getItem(RETURN_KEY);if(['complete','failed'].includes(saved)){returned=saved;returnStatusStored=true;}}
  }catch{}
  window.__DERIV_OAUTH_STAGING_MODE=true;
  document.documentElement?.classList?.add('oauth-staging-mode');
  try{sessionStorage.setItem(TEST_KEY,'1');}catch{}
  if(returned){
    if(returnStatusStored)page.searchParams.delete('status');
    page.searchParams.set('deriv_oauth','staging');
    try{history.replaceState(null,'',page.pathname+page.search+page.hash);}catch{}
  }
  const $=id=>document.getElementById(id);
  const panel=$('serverOAuthTestPanel');
  if(!panel)return;
  const status=$('serverOAuthStatus'),accountPanel=$('serverOAuthAccountPanel'),accountSelect=$('serverOAuthAccount'),consent=$('serverOAuthConsent'),start=$('serverOAuthStart'),connect=$('serverOAuthConnect'),logout=$('serverOAuthLogout'),exit=$('serverOAuthExit'),feedStatus=$('serverOAuthFeedStatus'),lastTick=$('serverOAuthLastTick'),symbol=$('serverOAuthSymbol');
  if([status,accountPanel,accountSelect,consent,start,connect,logout,exit,feedStatus,lastTick,symbol].some(value=>!value))return;
  const ACCOUNT=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
  const SYMBOL=/^[A-Za-z0-9_.-]{1,64}$/;
  let accounts=[],socket=null,requestId=0,ready=false,busy=false,sessionState='unknown',revision=0;
  const api=(path,options={})=>{
    const request={cache:'no-store',credentials:'include',redirect:'error',referrerPolicy:'no-referrer',...options};
    if(!request.signal&&typeof AbortSignal==='function'&&typeof AbortSignal.timeout==='function')request.signal=AbortSignal.timeout(12000);
    return fetch(API_ORIGIN+path,request);
  };
  function controls(){
    const chosen=accounts.some(row=>row.accountId===accountSelect.value&&row.mode==='demo');
    start.disabled=busy||sessionState!=='signed-out'||!consent.checked||returned==='complete'||returned==='failed';
    accountSelect.disabled=busy||sessionState!=='signed-in'||!accounts.length;
    connect.disabled=busy||sessionState!=='signed-in'||!chosen||!SYMBOL.test(symbol.value.trim())||!!socket;
    logout.hidden=sessionState==='signed-out';
    logout.disabled=busy||sessionState==='signed-out';
    exit.disabled=busy;
  }
  function closeFeed(message='No market feed connected.'){
    const old=socket;socket=null;ready=false;
    if(old)try{old.close();}catch{}
    feedStatus.textContent=message;lastTick.textContent='No recent market tick received.';
  }
  function clearAccounts(){
    accounts=[];accountSelect.replaceChildren();accountPanel.hidden=true;
  }
  function showAccounts(rows){
    const seen=new Set(),safe=[];
    if(!Array.isArray(rows)||rows.length>100)throw Error('Invalid account list');
    for(const row of rows){
      if(!row||typeof row!=='object'||typeof row.accountId!=='string'||!ACCOUNT.test(row.accountId)||seen.has(row.accountId)||row.mode!=='demo'||typeof row.currency!=='string'||!/^[A-Z0-9]{2,12}$/.test(row.currency))throw Error('Unexpected account mode');
      seen.add(row.accountId);safe.push({accountId:row.accountId,mode:'demo',currency:row.currency});
    }
    const previous=accountSelect.value;
    accounts=safe;accountSelect.replaceChildren();
    const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Select a demo account';placeholder.disabled=true;placeholder.selected=true;accountSelect.appendChild(placeholder);
    for(const row of accounts){const option=document.createElement('option');option.value=row.accountId;option.textContent=`Demo · ${row.accountId} · ${row.currency}`;accountSelect.appendChild(option);}
    if(accounts.some(row=>row.accountId===previous))accountSelect.value=previous;
    accountPanel.hidden=false;
    status.textContent=accounts.length?'Signed in. Only demo accounts are available in this test.':'Signed in, but no active demo accounts were returned.';
  }
  async function loadSession(){
    if(busy)return;
    const attempt=++revision;
    try{
      const response=await api('/auth/session');
      if(!response.ok)throw Error('Session unavailable');
      const session=await response.json();
      if(attempt!==revision)return;
      if(typeof session?.authenticated!=='boolean')throw Error('Invalid session');
      if(!session.authenticated){
        closeFeed();sessionState='signed-out';clearAccounts();
        status.textContent=returned==='failed'?'Sign-in was canceled or not completed. No session was created, and no further request was started.':returned==='complete'?'The OAuth return arrived, but this browser could not verify a staging session. No account was connected; check the staging session before continuing.':'Not signed in. The staging test is idle; no Deriv sign-in request has been made.';
        controls();return;
      }
      sessionState='signed-in';logout.hidden=false;exit.hidden=false;
      status.textContent='Staging session verified. Checking for demo accounts…';controls();
    }catch{
      if(attempt!==revision)return;
      closeFeed();sessionState='unknown';clearAccounts();
      status.textContent='Could not verify the staging session. No account was connected to the trading terminal; sign-out remains available.';
      controls();return;
    }
    try{
      const response=await api('/auth/accounts');
      if(!response.ok)throw Error('Accounts unavailable');
      const result=await response.json();
      if(attempt!==revision)return;
      showAccounts(result.accounts);controls();
    }catch{
      if(attempt!==revision)return;
      clearAccounts();
      status.textContent='Signed in, but the demo account list is unavailable or failed validation. No account was connected; sign-out remains available.';
      controls();
    }
  }
  function validAuthorizationUrl(value){
    let target;try{target=new URL(value);}catch{return false;}
    const params=target.searchParams,keys=['response_type','client_id','redirect_uri','scope','state','code_challenge','code_challenge_method'];
    return target.origin==='https://oauth.deriv.com'&&target.pathname==='/oauth2/authorize'&&!target.username&&!target.password&&!target.hash&&
      [...params.keys()].length===keys.length&&keys.every(key=>params.getAll(key).length===1)&&
      params.get('response_type')==='code'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(params.get('client_id')||'')&&
      params.get('redirect_uri')===API_ORIGIN+'/auth/callback'&&params.get('scope')==='trade'&&
      /^[A-Za-z0-9_-]{43}$/.test(params.get('state')||'')&&/^[A-Za-z0-9_-]{43}$/.test(params.get('code_challenge')||'')&&params.get('code_challenge_method')==='S256';
  }
  async function clearPending(){
    try{
      const response=await api('/auth/logout',{method:'POST',headers:{Accept:'application/json'}});
      if(!response.ok)return false;
      return (await response.json())?.authenticated===false;
    }catch{return false;}
  }
  async function begin(){
    if(busy||!consent.checked||sessionState!=='signed-out')return;
    busy=true;++revision;controls();status.textContent='Starting the staging sign-in request…';
    try{
      const response=await api('/auth/start',{method:'POST',headers:{Accept:'application/json'}});
      if(!response.ok)throw Error('Sign-in unavailable');
      const data=await response.json();
      if(!validAuthorizationUrl(data?.authorizationUrl))throw Error('Unexpected authorization request');
      location.assign(data.authorizationUrl);
    }catch{
      const cleared=await clearPending();consent.checked=false;busy=false;sessionState=cleared?'signed-out':'unknown';
      status.textContent=cleared?'Staging sign-in could not be started. Check the staging configuration before continuing.':'Staging sign-in could not be started or safely cleared. Check the staging service before continuing.';
      controls();
    }
  }
  function connectFeed(){
    const account=accounts.find(row=>row.accountId===accountSelect.value&&row.mode==='demo'),market=symbol.value.trim();
    if(busy||sessionState!=='signed-in'||socket||!account||!SYMBOL.test(market)){feedStatus.textContent='Choose an available demo account and valid market code.';return;}
    closeFeed('Connecting demo market data…');
    const target=new URL('/auth/stream',API_ORIGIN);target.protocol='wss:';
    let ws;try{ws=new WebSocket(target.href);}catch{feedStatus.textContent='Could not open the demo market feed.';return;}
    socket=ws;requestId=requestId>=Number.MAX_SAFE_INTEGER?1:requestId+1;const req=requestId;
    ws.onopen=()=>{if(socket===ws)ws.send(JSON.stringify({accountId:account.accountId,mode:'demo'}));};
    ws.onmessage=event=>{
      if(socket!==ws)return;
      let message;try{message=JSON.parse(event.data);}catch{return;}
      if(!message||typeof message!=='object'||Array.isArray(message))return;
      if(message.type==='ready'){
        if(ready||message.account?.accountId!==account.accountId||message.account?.mode!=='demo'||message.account?.currency!==account.currency){closeFeed('The server account did not match the demo selection.');return;}
        ready=true;ws.send(JSON.stringify({ticks:market,subscribe:1,req_id:req}));feedStatus.textContent='Connected to demo market data. The staging server rejects order requests.';controls();return;
      }
      if(!ready)return;
      if(message.error&&message.req_id===req){closeFeed('The demo market-data request was rejected or unavailable.');controls();return;}
      if(message.req_id!==req||!message.tick||message.tick.symbol!==market||typeof message.tick.quote!=='number'||!Number.isFinite(message.tick.quote)||message.tick.quote<=0)return;
      lastTick.textContent=`Latest ${market} tick: ${message.tick.quote}. Feed may be incomplete; this is not a trade entry price.`;
    };
    ws.onerror=()=>{if(socket===ws){closeFeed('Demo market feed unavailable.');controls();}};
    ws.onclose=()=>{if(socket===ws){closeFeed('Demo market feed disconnected.');controls();}};
    controls();
  }
  async function signOut(force=false){
    if(busy||(!force&&sessionState==='signed-out'))return false;
    busy=true;++revision;closeFeed();controls();status.textContent='Signing out of the staging session…';
    try{
      const response=await api('/auth/logout',{method:'POST',headers:{Accept:'application/json'}});
      if(!response.ok)throw Error('Sign-out unavailable');
      const result=await response.json();if(result?.authenticated!==false)throw Error('Sign-out unconfirmed');
      sessionState='signed-out';clearAccounts();status.textContent='Signed out; the staging OAuth session was cleared.';return true;
    }catch{
      sessionState='unknown';clearAccounts();status.textContent='Sign-out could not be confirmed. The staging session may still be active; remain in test mode and check the service.';return false;
    }finally{busy=false;controls();}
  }
  async function exitMode(){
    if(busy)return;
    if(!await signOut(true))return;
    closeFeed();try{sessionStorage.removeItem(TEST_KEY);sessionStorage.removeItem(RETURN_KEY);}catch{}
    const target=new URL(location.href);target.searchParams.delete('deriv_oauth');target.searchParams.delete('status');
    location.assign(target.pathname+(target.search||'')+target.hash);
  }
  panel.hidden=false;exit.hidden=false;
  document.querySelectorAll('[data-oauth-legacy]').forEach(element=>{element.hidden=true;});
  const gate=$('loginGate');if(gate)gate.hidden=true;
  const gateButton=$('gateOAuthBtn');if(gateButton)gateButton.hidden=true;
  const topConnect=$('topConnectBtn');
  document.querySelectorAll('.view:not(#view-connect)').forEach(element=>{element.hidden=true;});
  controls();
  consent.addEventListener('change',controls);start.addEventListener('click',begin);connect.addEventListener('click',connectFeed);logout.addEventListener('click',()=>signOut());exit.addEventListener('click',()=>exitMode());symbol.addEventListener('input',controls);accountSelect.addEventListener('change',()=>{closeFeed();controls();});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')closeFeed('Demo market feed paused while this tab is hidden.');else void loadSession();});
  window.addEventListener('pagehide',()=>closeFeed());
  document.addEventListener('DOMContentLoaded',()=>{setTimeout(()=>{window.showView?.('connect');if(topConnect)topConnect.textContent='Open demo connection test';},0);void loadSession();});
})();
