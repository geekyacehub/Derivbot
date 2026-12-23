'use strict';

// Deriv has echoed request IDs as either JSON numbers or decimal strings. Both
// forms identify the same request, so compare them canonically. Nothing else
// matches: another number, a leading zero, a fraction, an exponent, whitespace
// or padding, or a non-string non-number, is a different request. This rule is
// shared so the trading path and the public smoke test cannot drift apart.
function sameRequestId(value, reqId) {
  return value === reqId || (typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value) && value === String(reqId));
}

module.exports = { sameRequestId };
