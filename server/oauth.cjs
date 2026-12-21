'use strict';

// Server-side OAuth building block only. No HTTP routes or trading integration are
// exposed here. Keep this module server-side: session records contain access tokens.
const crypto = require('node:crypto');
const AUTH_ENDPOINT = 'https://oauth.deriv.com/oauth2/authorize';
const TOKEN_ENDPOINT = 'https://oauth.deriv.com/oauth2/token';
const PENDING_MS = 5 * 60 * 1000;
const MAX_SESSION_MS = 8 * 60 * 60 * 1000;
const MAX_RECORDS = 1000;
const MAX_TOKEN_RESPONSE_BYTES = 16 * 1024;
const random = () => crypto.randomBytes(32).toString('base64url');
const challenge = value => crypto.createHash('sha256').update(value, 'ascii').digest('base64url');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Enforce the limit while reading rather than buffering an unbounded body first.
async function readTokenJson(response) {
  if (!response.body || typeof response.body.getReader !== 'function') throw new Error('Invalid response');
  const reader = response.body.getReader(), chunks = []; let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) throw new Error('Invalid response chunk');
      bytes += value.byteLength;
      if (bytes > MAX_TOKEN_RESPONSE_BYTES) { void reader.cancel().catch(() => {}); throw new Error('Response too large'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes)));
}

function createOAuthManager({ clientId, origin, fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  if (typeof clientId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(clientId)) throw new Error('Invalid OAuth client ID');
  let base;
  try { base = new URL(origin); } catch { throw new Error('Invalid public origin'); }
  const local = base.hostname === 'localhost' || base.hostname === '127.0.0.1';
  if ((base.protocol !== 'https:' && !(local && base.protocol === 'http:')) || base.username || base.password || base.pathname !== '/' || base.search || base.hash) throw new Error('Invalid public origin');
  if (typeof fetchImpl !== 'function' || typeof now !== 'function') throw new Error('Invalid OAuth configuration');
  const redirectUri = base.origin + '/auth/callback';
  const pending = new Map(), inFlight = new Map(), sessions = new Map();
  const time = () => { const n = now(); if (!Number.isSafeInteger(n) || n < 0) throw new Error('Invalid server clock'); return n; };
  const prune = t => {
    for (const [key, value] of pending) if (t < value.created || t >= value.expires) pending.delete(key);
    for (const [key, value] of sessions) if (t < value.created || t >= value.expires) sessions.delete(key);
  };

  function begin() {
    const t = time(); prune(t);
    if (pending.size + inFlight.size >= MAX_RECORDS) throw new Error('Login capacity reached');
    const handle = random(), state = random(), verifier = random();
    pending.set(handle, { state, verifier, created: t, expires: t + PENDING_MS });
    const url = new URL(AUTH_ENDPOINT);
    url.search = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, scope: 'trade', state, code_challenge: challenge(verifier), code_challenge_method: 'S256' }).toString();
    // The route must put the handle in a short-lived HttpOnly, Secure, SameSite=Lax
    // host-only cookie. Never put the verifier in a URL or browser-readable storage.
    return { handle, authorizationUrl: url.href };
  }

  async function complete({ handle, state, code, error } = {}) {
    const t = time(); prune(t);
    const record = typeof handle === 'string' ? pending.get(handle) : null;
    if (!record || !same(state, record.state)) return { ok: false };
    // Consume before awaiting any network request; callbacks cannot race or replay.
    pending.delete(handle);
    if (error || typeof code !== 'string' || code.length < 1 || code.length > 4096 || !/^[\x21-\x7e]+$/.test(code)) return { ok: false };
    inFlight.set(handle, record);
    try {
      const body = new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: record.verifier, redirect_uri: redirectUri });
      const response = await fetchImpl(TOKEN_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, redirect: 'error', signal: AbortSignal.timeout(12000) });
      if (!response.ok) return { ok: false };
      const data = await readTokenJson(response);
      if (typeof data.access_token !== 'string' || data.access_token.length < 1 || data.access_token.length > 8192 || !/^[\x21-\x7e]+$/.test(data.access_token) || typeof data.token_type !== 'string' || data.token_type.toLowerCase() !== 'bearer' || !Number.isSafeInteger(data.expires_in) || data.expires_in <= 0) return { ok: false };
      const received = time(); prune(received);
      // Do not establish a session after the login transaction expired or capacity filled.
      if (record.cancelled || received < record.created || received >= record.expires || sessions.size >= MAX_RECORDS) return { ok: false };
      const expires = received + Math.min(data.expires_in * 1000, MAX_SESSION_MS);
      const session = random();
      sessions.set(session, { token: data.access_token, created: received, expires });
      // The route must rotate the session cookie and must never return the token.
      return { ok: true, session, expires };
    } catch { return { ok: false }; }
    finally { inFlight.delete(handle); }
  }

  function cancel(handle) {
    if (typeof handle !== 'string') return;
    pending.delete(handle);
    const record = inFlight.get(handle); if (record) record.cancelled = true;
  }
  function getSession(session) {
    const t = time(); prune(t);
    const value = typeof session === 'string' ? sessions.get(session) : null;
    return value ? { expires: value.expires } : null;
  }
  // Explicitly server-only: callers must never serialize the token to a browser.
  async function withAccessToken(session, callback) {
    const t = time(); prune(t);
    const value = typeof session === 'string' ? sessions.get(session) : null;
    if (!value || typeof callback !== 'function') return false;
    await callback(value.token);
    return true;
  }
  function logout(session) { return typeof session === 'string' && sessions.delete(session); }
  return { begin, complete, cancel, getSession, withAccessToken, logout, redirectUri };
}
module.exports = { createOAuthManager, readTokenJson };
