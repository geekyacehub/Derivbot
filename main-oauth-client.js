'use strict';
// Main-site Authorization Code + PKCE client. OAuth tokens and the verifier
// remain server-side; selected Demo and Real accounts connect through the
// same-origin-protected trading WebSocket.
(()=>{
  const MAIN_ORIGIN='https://derivbot.geekyacedigitalhub.com';
  const API_ORIGIN='https://oauth.derivbot.geekyacedigitalhub.com';
  // Render's free web service can take 50 seconds or longer to wake after idle.
  // Do not abort the first session/start request before the backend has time to boot.
  const API_TIMEOUT_MS=90_000;
  const CONSENT_REQUIRED_MESSAGE='Confirm that you understand Deriv will grant trade-capable access before signing in.';
  const SIGNED_OUT_MESSAGE='Not signed in. Choose Sign in with Deriv to continue.';
  const SESSION_UNAVAILABLE_MESSAGE='The secure Deriv service could not verify this session. No account was connected. Retry the session check after the service responds.';
  if(location.origin!==MAIN_ORIGIN||!['/','/index.html'].includes(location.pathname)||window.__DERIV_OAUTH_STAGING_MODE===true)return;

  const callbackPage=new URL(location.href),statusValues=callbackPage.searchParams.getAll('status');
  const returned=statusValues.length===1&&['complete','failed'].includes(statusValues[0])?statusValues[0]:'';
  if(statusValues.length){
    callbackPage.searchParams.delete('status');
    try{history.replaceState(null,'',callbackPage.pathname+callbackPage.search+callbackPage.hash);}catch{}
  }

  const $=id=>document.getElementById(id);
  const startButton=$('oauthLink'),consent=$('mainOAuthConsent'),status=$('mainOAuthStatus'),retryButton=$('mainOAuthRetry');
  const accountPanel=$('mainOAuthAccountPanel'),accountSelect=$('mainOAuthAccount'),terminalStatus=$('mainOAuthTerminalStatus'),connectButton=$('mainOAuthConnect'),disconnectButton=$('mainOAuthDisconnect'),signOutButton=$('mainOAuthLogout');
  if([startButton,consent,status,retryButton,accountPanel,accountSelect,terminalStatus,connectButton,disconnectButton,signOutButton].some(value=>!value))return;
  // The OAuth callback returns to the site root. Open the connection view so
  // the session result is visible instead of leaving it on the dashboard.
  if(returned){
    const openConnectionView=()=>{try{window.showView?.('connect');}catch{}};
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',openConnectionView,{once:true});
    else openConnectionView();
  }

  const ACCOUNT=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
  const CURRENCY=/^[A-Z0-9]{2,12}$/;
  // A reload closes the terminal socket but keeps the server session cookie, so
  // the page reopens the same account instead of asking for a new connection.
  // Remembered per tab (sessionStorage): closing the tab forgets it, and an
  // explicit disconnect clears it. Only the account identity is stored.
  const RESTORE_KEY='dbx_oauth_last_account';
  let state='unknown',busy=false,connectBusy=false,revision=0,accounts=[];
  const api=(path,options={})=>{
    const {timeoutMs=API_TIMEOUT_MS,...fetchOptions}=options;
    const request={cache:'no-store',credentials:'include',redirect:'error',referrerPolicy:'no-referrer',...fetchOptions};
    if(!request.signal&&typeof AbortSignal==='function'&&typeof AbortSignal.timeout==='function')request.signal=AbortSignal.timeout(timeoutMs);
    return fetch(API_ORIGIN+path,request);
  };
  function controls(){
    startButton.disabled=busy||state==='signed-in'||state==='checking'||!consent.checked;
    startButton.textContent=state==='signed-in'?'OAuth session active':'Sign in with Deriv';
    consent.disabled=busy||state==='signed-in';
    accountPanel.hidden=state!=='signed-in';
    accountSelect.disabled=busy||connectBusy||state!=='signed-in'||!accounts.length;
    connectButton.disabled=busy||connectBusy||state!=='signed-in'||!accounts.some(row=>row.accountId===accountSelect.value);
    connectButton.textContent=connectBusy?'Connecting securely…':'Connect selected account';
    disconnectButton.hidden=window.__DERIV_OAUTH_TERMINAL_CONNECTED!==true;
    disconnectButton.disabled=busy;
    signOutButton.hidden=state==='signed-out';
    signOutButton.disabled=busy||state==='signed-out';
    retryButton.hidden=state!=='unknown';
    retryButton.disabled=busy||state==='checking';
  }
  function statusForCurrentState(){
    if(state==='checking')return 'Checking the secure Deriv session. Keep this tab open while the service responds.';
    if(state==='signed-out')return SIGNED_OUT_MESSAGE;
    if(state==='signed-in')return 'Signed in with Deriv. Choose either an active Demo or Real account to connect.';
    return SESSION_UNAVAILABLE_MESSAGE;
  }
  function consentChanged(){
    if(status.textContent===CONSENT_REQUIRED_MESSAGE)status.textContent=statusForCurrentState();
    controls();
  }
  function readRestore(){
    try{
      if(typeof sessionStorage==='undefined')return null;
      const raw=sessionStorage.getItem(RESTORE_KEY);
      if(!raw)return null;
      const value=JSON.parse(raw);
      if(!value||typeof value!=='object'||Array.isArray(value))return null;
      return typeof value.accountId==='string'&&ACCOUNT.test(value.accountId)&&['demo','real'].includes(value.mode)&&typeof value.currency==='string'&&CURRENCY.test(value.currency)
        ?{accountId:value.accountId,mode:value.mode,currency:value.currency}:null;
    }catch{return null;}
  }
  function writeRestore(account){
    try{if(typeof sessionStorage!=='undefined')sessionStorage.setItem(RESTORE_KEY,JSON.stringify({accountId:account.accountId,mode:account.mode,currency:account.currency}));}catch{}
  }
  function clearRestore(){
    try{if(typeof sessionStorage!=='undefined')sessionStorage.removeItem(RESTORE_KEY);}catch{}
  }
  function clearAccounts(){
    accounts=[];accountSelect.replaceChildren();accountPanel.hidden=true;
    terminalStatus.textContent='';
  }
  function formatBalance(balance,currency){
    try{return new Intl.NumberFormat(undefined,{style:'currency',currency}).format(balance);}
    catch{return `${currency} ${balance.toLocaleString()}`;}
  }
  function showAccounts(rows){
    if(!Array.isArray(rows)||rows.length>100)throw Error('Invalid account list');
    const seen=new Set(),safe=[];
    for(const row of rows){
      if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.accountId!=='string'||!ACCOUNT.test(row.accountId)||seen.has(row.accountId)||!['demo','real'].includes(row.mode)||typeof row.currency!=='string'||!CURRENCY.test(row.currency)||typeof row.balance!=='number'||!Number.isFinite(row.balance))throw Error('Invalid account list');
      seen.add(row.accountId);safe.push({accountId:row.accountId,mode:row.mode,currency:row.currency,balance:row.balance});
    }
    const previous=accountSelect.value;accounts=safe;accountSelect.replaceChildren();
    const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Select an account';placeholder.disabled=true;placeholder.selected=true;accountSelect.appendChild(placeholder);
    for(const row of accounts){
      const option=document.createElement('option');option.value=row.accountId;
      option.textContent=`${row.mode==='demo'?'Demo':'Real'} · ${row.accountId} · ${row.currency} · ${formatBalance(row.balance,row.currency)} (account list)`;
      accountSelect.appendChild(option);
    }
    if(accounts.some(row=>row.accountId===previous))accountSelect.value=previous;
    accountPanel.hidden=false;
    terminalStatus.textContent=accounts.length
      ?'Amounts in the list come from Deriv\'s account API. Select a Demo or Real account, then connect it: no terminal connection or terminal balance is reported until the server verifies the selected account with Deriv.'
      :'No active Deriv accounts were returned. Select a different account or verify account status with Deriv.';
  }
  async function connectSelected(){
    if(connectBusy||busy||state!=='signed-in')return false;
    const account=accounts.find(row=>row.accountId===accountSelect.value);
    if(!account){terminalStatus.textContent='Select an active Demo or Real account first.';return false;}
    if(typeof window.connectDerivOAuth!=='function'){
      terminalStatus.textContent='The OAuth terminal adapter is unavailable. Refresh the page before connecting.';return false;
    }
    connectBusy=true;controls();
    terminalStatus.textContent=`Connecting to the selected ${account.mode==='demo'?'Demo':'Real'} account. Waiting for the server to verify the broker connection…`;
    try{
      const connected=await window.connectDerivOAuth({...account});
      if(connected===true)writeRestore(account);
      if(connected!==true&&window.__DERIV_OAUTH_TERMINAL_CONNECTED!==true&&state==='signed-in')terminalStatus.textContent='The selected account did not connect. No broker account details were accepted; check the terminal log and try again.';
      return connected===true;
    }catch{
      if(state==='signed-in')terminalStatus.textContent='The selected account did not connect. No broker account details were accepted; check the terminal log and try again.';
      return false;
    }finally{connectBusy=false;controls();}
  }
  let restoreAttempted=false;
  async function restorePreviousAccount(){
    if(restoreAttempted)return;
    restoreAttempted=true;
    const stored=readRestore();
    if(!stored||state!=='signed-in'||connectBusy||busy||window.__DERIV_OAUTH_TERMINAL_CONNECTED===true||window.__DERIV_OAUTH_TERMINAL_CONNECTING===true)return;
    const account=accounts.find(row=>row.accountId===stored.accountId&&row.mode===stored.mode);
    if(!account){clearRestore();return;}
    accountSelect.value=account.accountId;
    const label=account.mode==='demo'?'Demo':'Real';
    terminalStatus.textContent=`Reopening your previous ${label} connection (${account.accountId}) after the page reload…`;
    controls();
    const connected=await connectSelected();
    if(state!=='signed-in')return;
    if(connected===true)terminalStatus.textContent=`Reconnected to the ${label} account ${account.accountId}; the server verified the broker connection. Disconnect when you want the next reload to stay disconnected.`;
    else{terminalStatus.textContent='Your previous account could not be reopened. Select an account and use Connect selected account, or sign in again if the session expired.';controls();}
  }
  function disconnectTerminal(){
    // An explicit disconnect must survive a reload.
    clearRestore();
    if(window.__DERIV_OAUTH_TERMINAL_CONNECTED!==true)return false;
    try{window.disconnectDeriv?.({preserveToken:true});return true;}catch{return false;}
  }
  function setTerminalStatus(value){
    if(typeof value==='string'&&value.length<=500)terminalStatus.textContent=value;
    controls();
  }
  async function loadSession(){
    const attempt=++revision;state='checking';busy=false;controls();
    const wakeHint='A sleeping service may take up to 90 seconds to wake; keep this tab open.';
    status.textContent=returned==='failed'?`Deriv sign-in was canceled or did not complete. Checking for an existing session… ${wakeHint}`:returned==='complete'?`Sign-in returned to the site. Verifying the secure session… ${wakeHint}`:`Checking the secure Deriv session… ${wakeHint}`;
    try{
      const response=await api('/auth/session');
      if(!response.ok)throw Error('Session unavailable');
      const session=await response.json();
      if(attempt!==revision)return;
      if(typeof session?.authenticated!=='boolean')throw Error('Invalid session');
      if(!session.authenticated){
        state='signed-out';clearAccounts();
        status.textContent=returned==='failed'?'Sign-in was not completed. No account was connected.':returned==='complete'?'The callback returned, but the backend session could not be verified. No account was connected.':SIGNED_OUT_MESSAGE;
        controls();return;
      }
      state='signed-in';status.textContent='Secure Deriv session verified. Loading account list…';controls();
      const responseAccounts=await api('/auth/accounts');
      if(!responseAccounts.ok)throw Error('Accounts unavailable');
      const result=await responseAccounts.json();
      if(attempt!==revision)return;
      showAccounts(result.accounts);
      status.textContent='Signed in with Deriv. OAuth credentials remain on the server.';controls();
      void restorePreviousAccount();
    }catch{
      if(attempt!==revision)return;
      state='unknown';clearAccounts();
      status.textContent=SESSION_UNAVAILABLE_MESSAGE;controls();
    }
  }
  function validAuthorizationUrl(value){
    let target;try{target=new URL(value);}catch{return false;}
    const params=target.searchParams,keys=['response_type','client_id','redirect_uri','scope','state','code_challenge','code_challenge_method'];
    return target.origin==='https://auth.deriv.com'&&target.pathname==='/oauth2/auth'&&!target.username&&!target.password&&!target.hash&&
      [...params.keys()].length===keys.length&&keys.every(key=>params.getAll(key).length===1)&&
      params.get('response_type')==='code'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(params.get('client_id')||'')&&
      params.get('redirect_uri')===API_ORIGIN+'/auth/callback'&&params.get('scope')==='trade'&&
      /^[A-Za-z0-9_-]{43}$/.test(params.get('state')||'')&&/^[A-Za-z0-9_-]{43}$/.test(params.get('code_challenge')||'')&&params.get('code_challenge_method')==='S256';
  }
  async function clearPending(){
    try{
      const response=await api('/auth/logout',{method:'POST',headers:{Accept:'application/json'}});
      return response.ok&&(await response.json())?.authenticated===false;
    }catch{return false;}
  }
  async function start(){
    if(busy)return false;
    if(state==='checking'){
      status.textContent='The secure session check is still running. Wait for it to finish before starting sign-in.';
      try{window.showView?.('connect');}catch{}
      return false;
    }
    if(state==='signed-in'){
      status.textContent='Your secure session is active. Select either a Demo or Real account and connect it to the terminal.';return false;
    }
    if(!consent.checked){
      status.textContent=CONSENT_REQUIRED_MESSAGE;
      try{window.showView?.('connect');}catch{}
      return false;
    }
    busy=true;++revision;controls();status.textContent='Starting secure Deriv sign-in. A sleeping service may take up to 90 seconds to wake; keep this tab open.';
    try{
      const response=await api('/auth/start',{method:'POST',headers:{Accept:'application/json'}});
      if(!response.ok)throw Error('Sign-in unavailable');
      const data=await response.json();
      if(!validAuthorizationUrl(data?.authorizationUrl))throw Error('Unexpected authorization request');
      location.assign(data.authorizationUrl);return true;
    }catch{
      const cleared=await clearPending();busy=false;state=cleared?'signed-out':'unknown';
      status.textContent=cleared?'Secure sign-in could not be started. The pending request was cleared. Retry after confirming the service is available.':'Secure sign-in could not be started or safely cleared. No account was connected. Retry the session check before trying again.';
      controls();return false;
    }
  }
  async function signOut(){
    if(busy||state==='signed-out')return false;
    clearRestore();
    try{window.cancelOAuthReconnect?.();}catch{}
    if(window.__DERIV_OAUTH_TERMINAL_CONNECTED===true||window.__DERIV_OAUTH_TERMINAL_CONNECTING===true)try{window.disconnectDeriv?.({preserveToken:true});}catch{}
    connectBusy=false;
    busy=true;++revision;clearAccounts();controls();status.textContent='Signing out of the secure Deriv session…';
    try{
      const response=await api('/auth/logout',{method:'POST',headers:{Accept:'application/json'}});
      if(!response.ok||(await response.json())?.authenticated!==false)throw Error('Sign-out unavailable');
      state='signed-out';status.textContent='Signed out of the secure Deriv session.';return true;
    }catch{
      state='unknown';status.textContent='Sign-out could not be confirmed. The server session may still be active.';return false;
    }finally{busy=false;controls();}
  }

  consent.addEventListener('change',consentChanged);
  accountSelect.addEventListener('change',()=>{
    if(window.__DERIV_OAUTH_TERMINAL_CONNECTED!==true&&accounts.some(row=>row.accountId===accountSelect.value))terminalStatus.textContent=`${accountSelect.selectedOptions?.[0]?.textContent||'Account selected'}. Connect this account to the terminal to verify the broker session.`;
    controls();
  });
  connectButton.addEventListener('click',()=>{void connectSelected();});
  disconnectButton.addEventListener('click',disconnectTerminal);
  retryButton.addEventListener('click',()=>{void loadSession();});
  signOutButton.addEventListener('click',()=>{void signOut();});
  window.__DERIV_MAIN_OAUTH={start,refresh:loadSession,signOut,connectSelected,setTerminalStatus};
  controls();void loadSession();
})();
