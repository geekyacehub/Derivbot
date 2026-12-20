'use strict';

// Unmounted same-origin OAuth-session trading protocol gate.
// OAuth access tokens and OTP WebSocket URLs stay on the server. This module
// requires already-open, account-bound sockets; it is not an upgrade route, a
// complete trading integration, an account-wide risk engine or a reconciler.
const MAX_CLIENT = 16 * 1024;
const MAX_BROKER = 256 * 1024;
const MAX_BUFFER = 1024 * 1024;
const MAX_MESSAGES_PER_MINUTE = 300;
const MAX_BUYS_PER_MINUTE = 20;
const MAX_QUOTES = 128;
const MAX_PENDING_PROPOSALS = 128;
const MAX_PROPOSAL_AGE_MS = 15_000;
const MAX_QUOTE_AGE_MS = 60_000;
const MAX_PROPOSAL_AMOUNT = 1_000_000;
const SYMBOL = /^[A-Za-z0-9_.-]{1,64}$/;
const CURRENCY = /^[A-Z0-9]{2,12}$/;
const CONTRACTS = new Set(['DIGITOVER','DIGITUNDER','DIGITEVEN','DIGITODD','DIGITMATCH','DIGITDIFF','CALL','PUT']);
const BARRIER_CONTRACTS = new Set(['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF']);
const int = (value,min,max) => Number.isSafeInteger(value) && value >= min && value <= max;
const quoteId = value => typeof value === 'string' && /^[\x21-\x7e]{1,256}$/.test(value);

function validRequest(message, {currency,quotes,now=Date.now()}={}) {
  if (typeof currency !== 'string' || !CURRENCY.test(currency) || !message || typeof message !== 'object' || Array.isArray(message)) return false;
  if (message.req_id !== undefined && !int(message.req_id,1,Number.MAX_SAFE_INTEGER)) return false;
  const keys = Object.keys(message);
  const commands = ['active_symbols','time','ticks','contracts_for','balance','portfolio','statement','proposal','proposal_open_contract','forget','ping','buy'];
  const present = commands.filter(key => Object.hasOwn(message,key));
  if (present.length !== 1) return false;
  const command = present[0];
  const spec = {
    active_symbols:['active_symbols','req_id'],
    time:['time','req_id'],
    ticks:['ticks','subscribe','req_id'],
    contracts_for:['contracts_for','req_id'],
    balance:['balance','subscribe','req_id'],
    portfolio:['portfolio','req_id'],
    statement:['statement','limit','offset','date_from','date_to','req_id'],
    proposal:['proposal','amount','basis','contract_type','currency','duration','duration_unit','underlying_symbol','barrier','req_id'],
    proposal_open_contract:['proposal_open_contract','contract_id','subscribe','req_id'],
    forget:['forget','req_id'],
    ping:['ping','req_id'],
    buy:['buy','price','req_id']
  };
  if (keys.some(key => !spec[command].includes(key))) return false;
  if (command === 'active_symbols') return message.active_symbols === 'brief';
  if (command === 'time') return message.time === 1;
  if (command === 'ticks') return typeof message.ticks === 'string' && SYMBOL.test(message.ticks) && message.subscribe === 1;
  if (command === 'contracts_for') return typeof message.contracts_for === 'string' && SYMBOL.test(message.contracts_for);
  if (command === 'balance') return message.balance === 1 && (message.subscribe === undefined || message.subscribe === 1);
  if (command === 'portfolio') return message.portfolio === 1;
  if (command === 'statement') return message.statement === 1 && int(message.limit,1,100) && int(message.offset,0,1_000_000) && int(message.date_to,1,Number.MAX_SAFE_INTEGER) && (message.date_from === undefined || (int(message.date_from,1,Number.MAX_SAFE_INTEGER) && message.date_from <= message.date_to));
  if (command === 'proposal') {
    const hasBarrier = BARRIER_CONTRACTS.has(message.contract_type);
    return int(message.req_id,1,Number.MAX_SAFE_INTEGER) && message.proposal === 1 && typeof message.amount === 'number' && Number.isFinite(message.amount) && message.amount > 0 && message.amount <= MAX_PROPOSAL_AMOUNT && message.basis === 'stake' && CONTRACTS.has(message.contract_type) && typeof message.currency === 'string' && message.currency === currency && int(message.duration,1,1000) && message.duration_unit === 't' && typeof message.underlying_symbol === 'string' && SYMBOL.test(message.underlying_symbol) && (hasBarrier ? typeof message.barrier === 'string' && /^[0-9]$/.test(message.barrier) : message.barrier === undefined);
  }
  if (command === 'proposal_open_contract') return message.proposal_open_contract === 1 && int(message.contract_id,1,Number.MAX_SAFE_INTEGER) && (message.subscribe === undefined || message.subscribe === 1);
  if (command === 'forget') return typeof message.forget === 'string' && /^[\x21-\x7e]{1,256}$/.test(message.forget);
  if (command === 'ping') return message.ping === 1;
  if (command === 'buy') {
    if (!quoteId(message.buy) || typeof message.price !== 'number' || !Number.isFinite(message.price) || message.price <= 0 || !quotes || !int(message.req_id,1,Number.MAX_SAFE_INTEGER)) return false;
    const id = String(message.buy), quote = quotes.get(id);
    if (!quote || now < quote.createdAt || now >= quote.expiresAt || message.price !== quote.askPrice) return false;
    // A quote is single-use. Remove it before forwarding so retries cannot
    // submit a second purchase with the same proposal ID.
    quotes.delete(id);
    return true;
  }
  return false;
}

function proposalEchoMatches(message,request,reqId) {
  const echo = message?.echo_req;
  if (echo === undefined) return true;
  if (!echo || typeof echo !== 'object' || Array.isArray(echo)) return false;
  const sameText = (key,value) => echo[key] === undefined || (typeof echo[key] === 'string' && echo[key] === value);
  const sameNumber = (key,value) => {
    if (echo[key] === undefined) return true;
    const raw = echo[key];
    return (typeof raw === 'number' || (typeof raw === 'string' && raw.trim() !== '')) && Number.isFinite(Number(raw)) && Number(raw) === value;
  };
  const sameBarrier = request.barrier === undefined ? echo.barrier === undefined : sameNumber('barrier',Number(request.barrier));
  return sameNumber('req_id',reqId) && sameNumber('proposal',1) && sameNumber('amount',request.amount) && sameText('basis','stake') && sameText('contract_type',request.contractType) && sameText('currency',request.currency) && sameNumber('duration',request.duration) && sameText('duration_unit','t') && sameText('symbol',request.symbol) && sameText('underlying_symbol',request.symbol) && sameBarrier;
}

function containsSensitive(value, depth=0) {
  if (depth > 30) return true;
  if (typeof value === 'string') return /\bBearer\s+|access[_-]?token\s*[:=]|refresh[_-]?token\s*[:=]|client[_-]?secret\s*[:=]|otp\s*[:=]|wss?:\/\/[^\s]*[?&]otp=/i.test(value);
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(item => containsSensitive(item,depth+1));
  return Object.entries(value).some(([key,item]) => /(?:token|secret|password|authorization|^otp$|code_verifier)/i.test(key) || containsSensitive(item,depth+1));
}

function createTradingBridge({browser,upstream,session,manager,currency,now=Date.now,interval=setInterval,clear=clearInterval}={}) {
  if (!browser || !upstream || !manager || typeof manager.getSession !== 'function' || typeof session !== 'string' || typeof now !== 'function' || typeof interval !== 'function' || typeof clear !== 'function' || browser.readyState !== 1 || upstream.readyState !== 1 || !manager.getSession(session) || typeof currency !== 'string' || !CURRENCY.test(currency)) throw Error('Trading bridge unavailable');
  let closed = false, count = 0, buyCount = 0, windowStart = now(), lastTime = windowStart, timer;
  if (!Number.isSafeInteger(windowStart) || windowStart < 0) throw Error('Trading bridge unavailable');
  const quotes = new Map();
  const pendingProposals = new Map();
  const close = () => {
    if (closed) return;
    closed = true;
    if (timer !== undefined) clear(timer);
    quotes.clear();
    pendingProposals.clear();
    for (const socket of [browser,upstream]) try {
      if (typeof socket.terminate === 'function') socket.terminate();
      else socket.close(1000,'Connection closed');
    } catch {}
  };
  const allowed = () => {
    try { return !closed && !!manager.getSession(session) && browser.readyState === 1 && upstream.readyState === 1 && (browser.bufferedAmount || 0) <= MAX_BUFFER && (upstream.bufferedAmount || 0) <= MAX_BUFFER; }
    catch { return false; }
  };
  const reject = reqId => {
    try { browser.send(JSON.stringify({error:{code:'RequestRejected'},...(int(reqId,1,Number.MAX_SAFE_INTEGER)?{req_id:reqId}:{})})); }
    catch { close(); }
  };
  const currentTime = () => {
    let value;
    try { value = now(); } catch { return null; }
    if (!Number.isSafeInteger(value) || value < lastTime) return null;
    lastTime = value;
    if (value - windowStart >= 60_000) { count = 0; buyCount = 0; windowStart = value; }
    return value;
  };
  const prunePending = time => {
    for (const [reqId,record] of pendingProposals) if (time < record.createdAt || time >= record.expiresAt) pendingProposals.delete(reqId);
  };
  const rememberQuote = (message,request,time) => {
    const proposal = message?.proposal;
    if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal) || !quoteId(proposal.id)) return false;
    const askPrice = typeof proposal.ask_price === 'number' ? proposal.ask_price : Number(proposal.ask_price);
    if (!Number.isFinite(askPrice) || askPrice <= 0 || askPrice > request.amount) return false;
    const brokerExpiry = Number(proposal.date_expiry);
    const expiresAt = Number.isSafeInteger(brokerExpiry) && brokerExpiry > 0 ? Math.min(brokerExpiry * 1000,time + MAX_QUOTE_AGE_MS) : time + MAX_QUOTE_AGE_MS;
    if (expiresAt <= time || quotes.has(String(proposal.id))) return false;
    while (quotes.size >= MAX_QUOTES) quotes.delete(quotes.keys().next().value);
    quotes.set(String(proposal.id),{askPrice,createdAt:time,expiresAt});
    return true;
  };

  browser.on('message',(data,isBinary)=>{
    if (!allowed()) { close(); return; }
    const time = currentTime();
    if (time === null) { close(); return; }
    prunePending(time);
    if (++count > MAX_MESSAGES_PER_MINUTE) { close(); return; }
    const raw = isBinary ? null : (typeof data === 'string' ? Buffer.byteLength(data) <= MAX_CLIENT ? data : null : Buffer.isBuffer(data) && data.length <= MAX_CLIENT ? data.toString('utf8') : null);
    if (raw === null) { close(); return; }
    let message;
    try { message = JSON.parse(raw); } catch { reject(); return; }
    const hasBuy = message && typeof message === 'object' && !Array.isArray(message) && Object.hasOwn(message,'buy');
    if (hasBuy && ++buyCount > MAX_BUYS_PER_MINUTE) { close(); return; }
    if (!validRequest(message,{currency,quotes,now:time})) { reject(message?.req_id); return; }
    if (Object.hasOwn(message,'proposal')) {
      if (pendingProposals.has(message.req_id) || pendingProposals.size >= MAX_PENDING_PROPOSALS) { reject(message.req_id); return; }
      const proposalRequest = {amount:message.amount,contractType:message.contract_type,currency:message.currency,duration:message.duration,symbol:message.underlying_symbol,barrier:message.barrier,createdAt:time,expiresAt:time+MAX_PROPOSAL_AGE_MS};
      pendingProposals.set(message.req_id,proposalRequest);
    }
    try { upstream.send(JSON.stringify(message)); }
    catch { close(); }
  });

  upstream.on('message',(data,isBinary)=>{
    if (!allowed()) { close(); return; }
    const raw = isBinary ? null : (typeof data === 'string' ? Buffer.byteLength(data) <= MAX_BROKER ? data : null : Buffer.isBuffer(data) && data.length <= MAX_BROKER ? data.toString('utf8') : null);
    if (raw === null) { close(); return; }
    let message;
    try { message = JSON.parse(raw); } catch { close(); return; }
    if (!message || typeof message !== 'object' || Array.isArray(message) || containsSensitive(message)) { close(); return; }
    // The browser must never see account authorization or broker credentials.
    if (message.authorize || message.msg_type === 'authorize') return;
    const time = currentTime();
    if (time === null) { close(); return; }
    const reqId = message.req_id;
    if (message.proposal !== undefined) {
      if (!int(reqId,1,Number.MAX_SAFE_INTEGER)) return;
      const request = pendingProposals.get(reqId);
      if (!request || time < request.createdAt || time >= request.expiresAt) { pendingProposals.delete(reqId); return; }
      pendingProposals.delete(reqId);
      if (!proposalEchoMatches(message,request,reqId) || !rememberQuote(message,request,time)) { reject(reqId); return; }
    } else if (message.error && int(reqId,1,Number.MAX_SAFE_INTEGER)) {
      pendingProposals.delete(reqId);
    }
    if (message.error) message.error = {code:'BrokerError'};
    try { browser.send(JSON.stringify(message)); } catch { close(); }
  });
  for (const socket of [browser,upstream]) { socket.on('close',close); socket.on('error',close); }
  timer = interval(()=>{ if (!allowed()) close(); },1000);
  if (timer && typeof timer.unref === 'function') timer.unref();
  return {close};
}
module.exports = {createTradingBridge,validRequest,containsSensitive};
