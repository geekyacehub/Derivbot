'use strict';

// Main-site OAuth/API service. Demo and Real account sessions use the same
// server-side terminal adapter, durable order ledger, and risk limits. The
// service never receives a browser-held OAuth token or exposes an OTP URL.
const http=require('node:http');
const {createOAuthRoutes,parseCookie,SESSION_COOKIE}=require('./oauth-routes.cjs');
const {createDerivAccounts,validDerivAppId}=require('./deriv-accounts.cjs');
const {createRequestLimiter}=require('./request-limiter.cjs');
const {readMainOAuthStorageConfig,openMainOAuthDatabase,createMainOAuthManager}=require('./main-oauth-pg.cjs');
const {createDerivOrderStore}=require('./deriv-order-store.cjs');
const {createTradingUpgrade}=require('./trading-upgrade.cjs');

const UI_ORIGIN_DEFAULT='https://derivbot.geekyacedigitalhub.com';
function exactOrigin(value,{production=false}={}){
  try{
    const url=new URL(value);
    return url.origin===value&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash&&
      (production?url.protocol==='https:':url.protocol==='https:'||(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))?url:null;
  }catch{return null;}
}
function configError(field,message){const error=Error(message);error.code=`MAIN_OAUTH_CONFIG_${field}`;return error;}
function readConfig(env){
  if(!env)throw configError('ENVIRONMENT','Main OAuth configuration is invalid');
  if(env.OAUTH_MAIN_ENABLE!=='1')throw configError('ENABLE','Main OAuth service is not enabled');
  const origin=env.OAUTH_MAIN_ORIGIN,uiOrigin=env.OAUTH_MAIN_UI_ORIGIN||UI_ORIGIN_DEFAULT;
  const backend=exactOrigin(origin,{production:true});
  if(!backend||backend.hostname!=='oauth.derivbot.geekyacedigitalhub.com')throw configError('ORIGIN','Invalid OAUTH_MAIN_ORIGIN');
  const ui=exactOrigin(uiOrigin,{production:true});
  if(!ui||ui.origin!==UI_ORIGIN_DEFAULT)throw configError('UI_ORIGIN','Invalid OAUTH_MAIN_UI_ORIGIN');
  const clientId=env.OAUTH_MAIN_CLIENT_ID;
  if(typeof clientId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(clientId))throw configError('CLIENT_ID','Invalid OAUTH_MAIN_CLIENT_ID');
  const returnUrl=env.OAUTH_MAIN_RETURN_URL||uiOrigin+'/';
  let returnTarget;try{returnTarget=new URL(returnUrl);}catch{throw configError('RETURN_URL','Invalid main OAuth return URL');}
  if(returnTarget.href!==uiOrigin+'/'||returnTarget.origin!==uiOrigin||returnTarget.pathname!=='/'||returnTarget.search||returnTarget.hash||returnTarget.username||returnTarget.password)throw configError('RETURN_URL','Invalid main OAuth return URL');
  const rawPort=env.PORT||'3000';
  if(!/^[0-9]{1,5}$/.test(rawPort)||Number(rawPort)<1||Number(rawPort)>65535)throw configError('PORT','Invalid main OAuth port');
  const host=env.OAUTH_MAIN_LISTEN||'127.0.0.1';
  if(!['127.0.0.1','0.0.0.0'].includes(host))throw configError('LISTEN_ADDRESS','Invalid main OAuth listen address');
  // Required. Deriv's account list answers without the app-id header, but the
  // one-time ticket call returned 401 until it was sent, so a deployment without
  // it signs in and lists accounts yet can never connect a terminal. Refusing to
  // start is the honest failure: nothing about the terminal would work.
  const derivAppId=env.OAUTH_MAIN_DERIV_APP_ID;
  if(typeof derivAppId!=='string'||!validDerivAppId(derivAppId))throw configError('DERIV_APP_ID','Invalid OAUTH_MAIN_DERIV_APP_ID');
  const storage=readMainOAuthStorageConfig(env);
  // Optional, operator-set daily gross-buy cap. Unset means no daily cap: the request
  // was to trade without one on both account modes, so the ledger applies only the
  // per-order cap unless this is set to an amount (for example 10.00) to restore one.
  const rawCap=env.OAUTH_MAIN_DAILY_GROSS_CAP;
  let dailyCap=null;
  if(rawCap!==undefined&&rawCap!==null&&String(rawCap).trim()!==''){
    if(!/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,8})?$/.test(String(rawCap).trim()))throw configError('DAILY_GROSS_CAP','Invalid OAUTH_MAIN_DAILY_GROSS_CAP');
    dailyCap=String(rawCap).trim();
  }
  const config={origin,uiOrigin,returnUrl,clientId,port:Number(rawPort),host,tradingEnabled:true,derivAppId,dailyCap};
  Object.defineProperty(config,'storage',{value:storage,enumerable:false});
  return config;
}
// Kept separate so the optional header wiring is unit-testable without a server.
function accountServiceOptions(config){
  return config&&typeof config.derivAppId==='string'?{derivAppId:config.derivAppId}:{};
}
function createMainTradingService(config,{fetchImpl=globalThis.fetch,now=Date.now,manager,orderDb}={}){
  if(!config||!exactOrigin(config.origin,{production:true})||config.origin!=='https://oauth.derivbot.geekyacedigitalhub.com'||
    config.uiOrigin!==UI_ORIGIN_DEFAULT||config.returnUrl!==UI_ORIGIN_DEFAULT+'/'||
    typeof config.clientId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(config.clientId)||
    config.tradingEnabled!==true||typeof fetchImpl!=='function'||typeof now!=='function'||!orderDb||typeof orderDb.query!=='function'||typeof orderDb.connect!=='function'||
    !manager||manager.durable!==true||typeof manager.health!=='function'||manager.redirectUri!==config.origin+'/auth/callback'||
    ['begin','complete','cancel','getSession','withAccessToken','logout'].some(method=>typeof manager[method]!=='function'))throw Error('Invalid main OAuth service configuration');
  const accounts=createDerivAccounts({manager,fetchImpl,...accountServiceOptions(config),onDiagnostic:({kind,status,field})=>{
    const statusText=Number.isInteger(status)?` (upstream HTTP ${status})`:'';
    const fieldText=typeof field==='string'?` (field ${field})`:'';
    console.error(`Main OAuth Deriv account request failed: ${kind}${fieldText}${statusText}.`);
  }});
  // The daily gross-buy cap is off unless the operator asks for one. It is an
  // environment amount (for example 10.00), never a client value: nothing the page
  // sends can raise or remove a limit the ledger applies (audit 149).
  const orderStore=createDerivOrderStore({db:orderDb,dailyCap:config.dailyCap});
  // Render sets RENDER_GIT_COMMIT for a service deployed from a repository. It is
  // validated inside the upgrade and reported to the page as the server build, so an
  // owner can see whether the backend has been redeployed on the same commit as the
  // page (audit 152). Unset or malformed means 'unknown', never an echoed value.
  const trading=createTradingUpgrade({origin:config.origin,clientOrigins:[config.uiOrigin],manager,accounts,orderStore,now,build:process.env.RENDER_GIT_COMMIT,
    // Fixed stage/tag only: never account data, cookies, URLs or broker text.
    report:({stage,tag})=>console.error(`Main OAuth terminal upgrade failed: ${stage}${tag?` (${tag})`:''}.`),
    // Fixed reason only: 'session', 'client-rate', 'socket', 'ledger' and so on.
    reportClose:reason=>console.error(`Main OAuth terminal socket closed: ${reason}.`)});
  const oauth=createOAuthRoutes({manager,origin:config.origin,resultPath:'/auth/result',clientOrigins:[config.uiOrigin],returnUrls:{[config.uiOrigin]:config.returnUrl},fallbackReturnUrl:config.returnUrl,now});
  const allowRequest=createRequestLimiter({limits:{login:8,accounts:30}});
  const safeFetchSite=req=>!req.headers['sec-fetch-site']||['same-origin','same-site'].includes(req.headers['sec-fetch-site']);
  const headers={
    'Cache-Control':'no-store','Pragma':'no-cache','Referrer-Policy':'no-referrer',
    'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"
  };
  const send=(res,status,body)=>{
    res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'});
    res.end(JSON.stringify(body));
  };
  const apiPaths=new Set(['/auth/start','/auth/session','/auth/accounts','/auth/logout']);
  const handler=async(req,res)=>{
    try{
      if(req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0')){
        res.setHeader('Connection','close');send(res,413,{error:'Request body not accepted.'});return;
      }
      if(req.method==='GET'&&req.url==='/health'){
        if(typeof manager.health==='function'&&!await manager.health()){send(res,503,{error:'Storage unavailable.'});return;}
        res.writeHead(200,{...headers,'Content-Length':'0'});res.end();return;
      }
      if(req.headers.host!==new URL(config.origin).host||typeof req.url!=='string'||req.url.length>8192||!req.url.startsWith('/')||req.url.startsWith('//')){send(res,403,{error:'Request rejected.'});return;}
      const path=req.url.split('?')[0],requestOrigin=req.headers.origin;
      if(req.method==='OPTIONS'){
        const method=req.headers['access-control-request-method'];
        const requested=(req.headers['access-control-request-headers']||'').split(',').map(value=>value.trim().toLowerCase()).filter(Boolean);
        if(requestOrigin!==config.uiOrigin||!apiPaths.has(path)||!['GET','POST'].includes(method)||requested.some(value=>!['accept','content-type'].includes(value))){send(res,403,{error:'Request rejected.'});return;}
        res.writeHead(204,{...headers,'Access-Control-Allow-Origin':config.uiOrigin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Accept, Content-Type','Access-Control-Max-Age':'300','Vary':'Origin'});res.end();return;
      }
      if(requestOrigin&&requestOrigin!==config.uiOrigin){send(res,403,{error:'Request rejected.'});return;}
      if(requestOrigin===config.uiOrigin){
        res.setHeader('Access-Control-Allow-Origin',config.uiOrigin);
        res.setHeader('Access-Control-Allow-Credentials','true');
        res.setHeader('Vary','Origin');
      }
      if(path!=='/auth/callback'&&!safeFetchSite(req)){send(res,403,{error:'Request rejected.'});return;}
      if(req.url==='/auth/start'&&req.method==='POST'&&!allowRequest(req.socket.remoteAddress,'login')){send(res,429,{error:'Too many requests. Try again later.'});return;}
      if(await oauth(req,res))return;
      if(req.url==='/auth/accounts'){
        if(req.method!=='GET'||(requestOrigin&&requestOrigin!==config.uiOrigin)||!safeFetchSite(req)){send(res,403,{error:'Request rejected.'});return;}
        const session=parseCookie(req.headers.cookie,SESSION_COOKIE);
        if(!session||!await manager.getSession(session)){send(res,401,{error:'Authentication required.'});return;}
        if(!allowRequest(req.socket.remoteAddress,'accounts')){send(res,429,{error:'Too many requests. Try again later.'});return;}
        const result=await accounts.list(session);
        if(!await manager.getSession(session)){send(res,401,{error:'Authentication required.'});return;}
        if(!result.ok){send(res,result.error==='session'?401:503,{error:result.error==='session'?'Authentication required.':'Accounts unavailable.'});return;}
        send(res,200,{accounts:result.accounts});return;
      }
      send(res,404,{error:'Not found.'});
    }catch{
      if(!res.headersSent)send(res,503,{error:'Service unavailable.'});else res.destroy();
    }
  };
  const server=http.createServer({maxHeaderSize:8192},handler);
  server.on('upgrade',(req,socket,head)=>{void trading.accept(req,socket,head);});
  server.on('checkContinue',(_req,res)=>{res.setHeader('Connection','close');send(res,417,{error:'Expectation not supported.'});});
  server.headersTimeout=15000;server.requestTimeout=30000;server.keepAliveTimeout=5000;server.maxHeadersCount=64;
  return server;
}
if(require.main===module){
  (async()=>{
    let storage,server,pruneTimer,failureStage='configuration validation';
    const storageStages={
      MAIN_OAUTH_STORAGE_POOL_SETUP:'database pool setup',
      MAIN_OAUTH_STORAGE_CONNECTION:'database connection',
      MAIN_OAUTH_STORAGE_TLS:'database TLS verification',
      MAIN_OAUTH_STORAGE_SCHEMA_ROLE_PRIVILEGES:'database schema/runtime-role verification',
      MAIN_OAUTH_STORAGE_SCHEMA_RUNTIME_ROLE:'database runtime-role safety verification',
      MAIN_OAUTH_STORAGE_SCHEMA_TABLES:'OAuth storage table/migration verification',
      MAIN_OAUTH_STORAGE_SCHEMA_SCHEMA_PRIVILEGES:'OAuth storage schema privilege verification',
      MAIN_OAUTH_STORAGE_SCHEMA_TABLE_PRIVILEGES:'OAuth storage table privilege verification',
      MAIN_OAUTH_STORAGE_SCHEMA_COLUMNS:'OAuth storage column verification',
      MAIN_OAUTH_STORAGE_SCHEMA_CONSTRAINTS:'OAuth storage constraint verification',
      MAIN_OAUTH_STORAGE_SCHEMA_TRADING_INDEXES:'trading order safety index verification',
      MAIN_OAUTH_STORAGE_SCHEMA_PUBLIC_ACCESS:'OAuth storage public-access verification',
      MAIN_OAUTH_STORAGE_POOL_HEALTH:'database health verification'
    };
    const configurationStages={
      MAIN_OAUTH_CONFIG_ENVIRONMENT:'environment validation',
      MAIN_OAUTH_CONFIG_ENABLE:'OAUTH_MAIN_ENABLE validation',
      MAIN_OAUTH_CONFIG_ORIGIN:'OAUTH_MAIN_ORIGIN validation',
      MAIN_OAUTH_CONFIG_UI_ORIGIN:'OAUTH_MAIN_UI_ORIGIN validation',
      MAIN_OAUTH_CONFIG_CLIENT_ID:'OAUTH_MAIN_CLIENT_ID validation',
      MAIN_OAUTH_CONFIG_DERIV_APP_ID:'OAUTH_MAIN_DERIV_APP_ID validation',
      MAIN_OAUTH_CONFIG_RETURN_URL:'OAUTH_MAIN_RETURN_URL validation',
      MAIN_OAUTH_CONFIG_PORT:'PORT validation',
      MAIN_OAUTH_CONFIG_DAILY_GROSS_CAP:'OAUTH_MAIN_DAILY_GROSS_CAP validation',
      MAIN_OAUTH_CONFIG_LISTEN_ADDRESS:'OAUTH_MAIN_LISTEN validation',
      MAIN_OAUTH_CONFIG_DATABASE_URL:'OAUTH_MAIN_DATABASE_URL validation',
      MAIN_OAUTH_CONFIG_DATABASE_URL_FORMAT:'OAUTH_MAIN_DATABASE_URL format validation',
      MAIN_OAUTH_CONFIG_DATABASE_URL_SCHEME:'OAUTH_MAIN_DATABASE_URL scheme validation',
      MAIN_OAUTH_CONFIG_DATABASE_URL_HOST:'OAUTH_MAIN_DATABASE_URL host validation',
      MAIN_OAUTH_CONFIG_DATABASE_URL_ROLE:'OAUTH_MAIN_DATABASE_URL runtime-role username validation',
      MAIN_OAUTH_CONFIG_DATABASE_URL_PASSWORD:'OAUTH_MAIN_DATABASE_URL password validation',
      MAIN_OAUTH_CONFIG_DATABASE_URL_DATABASE:'OAUTH_MAIN_DATABASE_URL database-name validation',
      MAIN_OAUTH_CONFIG_DATABASE_URL_FRAGMENT:'OAUTH_MAIN_DATABASE_URL fragment validation',
      MAIN_OAUTH_CONFIG_DATABASE_URL_OPTIONS:'OAUTH_MAIN_DATABASE_URL connection-options validation',
      MAIN_OAUTH_CONFIG_STORAGE_KEY:'OAUTH_MAIN_STORAGE_KEY validation',
      MAIN_OAUTH_CONFIG_STORAGE_KEY_ID:'OAUTH_MAIN_STORAGE_KEY_ID validation'
    };
    try{
      const config=readConfig(process.env);
      failureStage='durable database initialization';
      storage=await openMainOAuthDatabase({storage:config.storage});
      failureStage='OAuth manager initialization';
      const manager=createMainOAuthManager({clientId:config.clientId,origin:config.origin,db:storage.pool,key:config.storage.key,keyId:config.storage.keyId});
      failureStage='durable state cleanup';
      await manager.prune();
      failureStage='service initialization';
      server=createMainTradingService(config,{manager,orderDb:storage.pool});
      pruneTimer=setInterval(()=>{void manager.prune().catch(()=>{});},30*60*1000);pruneTimer.unref();
      server.on('error',()=>{console.error('Main OAuth service could not start.');process.exitCode=1;void storage.close();});
      server.listen(config.port,config.host,()=>console.log('Main OAuth service started with durable storage.'));
      let closing=false;
      const shutdown=()=>{
        if(closing)return;closing=true;clearInterval(pruneTimer);
        server.close(()=>{void storage.close();});server.closeIdleConnections();
        const timer=setTimeout(()=>{void storage.close().finally(()=>process.exit(0));},5000);timer.unref();
      };
      process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
    }catch(error){
      clearInterval(pruneTimer);await storage?.close();
      const safeStage=storageStages[error?.code]||configurationStages[error?.code]||failureStage;
      console.error(`Main OAuth startup failed during ${safeStage}.`);process.exitCode=1;
    }
  })();
}
module.exports={readConfig,createMainTradingService,accountServiceOptions};
