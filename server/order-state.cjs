'use strict';

// Unmounted domain model for a future durable, account-bound order ledger.
// This does not provide persistence, locking, authentication or broker access.
// Callers MUST perform transitions inside a serializable database transaction
// with a unique active-order constraint for the broker account, and validate
// all evidence/authorization outside this model. Never use it to send orders.
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const CONTRACT = /^[1-9][0-9]{0,19}$/;
const validId = v => typeof v === 'string' && ID.test(v);
const contractId = v => typeof v === 'string' && CONTRACT.test(v);

function createOrder({accountId, orderId, mode} = {}) {
  if (!validId(accountId) || !validId(orderId) || !['demo','real'].includes(mode)) throw Error('Invalid order identity');
  return Object.freeze({accountId, orderId, mode, state:'prepared', contractId:null});
}

// The reducer deliberately does not handle timeouts by resetting an order.
// The caller must persist 'sending' before the buy attempt; on a crash after
// that point recovery must assume the buy may have reached the broker.
function transitionOrder(order, event = {}) {
  if (!order || !validId(order.accountId) || !validId(order.orderId) || !['demo','real'].includes(order.mode) || !['prepared','sending','uncertain','open','settled','cancelled','resolved'].includes(order.state)) throw Error('Invalid order');
  if (!event || event.accountId !== order.accountId || event.orderId !== order.orderId) throw Error('Order identity mismatch');
  let next;
  switch (event.type) {
    case 'cancel-before-send':
      if (order.state !== 'prepared') throw Error('Cannot cancel after sending');
      next={...order,state:'cancelled'}; break;
    case 'mark-sending':
      if (order.state !== 'prepared') throw Error('Cannot send again');
      next={...order,state:'sending'}; break;
    case 'outcome-unknown':
      if (order.state !== 'sending') throw Error('Invalid unknown outcome');
      next={...order,state:'uncertain'}; break;
    case 'broker-accepted':
      if (!['sending','uncertain'].includes(order.state) || !contractId(event.contractId)) throw Error('Invalid acceptance');
      next={...order,state:'open',contractId:event.contractId}; break;
    case 'broker-settled':
      if (order.state !== 'open' || !contractId(event.contractId) || event.contractId !== order.contractId) throw Error('Invalid settlement');
      next={...order,state:'settled'}; break;
    case 'manual-reconciled':
      // A future authenticated operator workflow must independently verify and
      // audit the evidence. This flag is NOT a substitute for that workflow.
      if (!['sending','uncertain'].includes(order.state) || event.evidenceVerified !== true) throw Error('Reconciliation required');
      next={...order,state:'resolved'}; break;
    default: throw Error('Invalid transition');
  }
  return Object.freeze(next);
}

// Only terminal orders may cease to block a new order. A prepared record also
// blocks until an authorized cancellation is durably committed.
function blocksNewOrder(order) {
  if (!order || !['prepared','sending','uncertain','open','settled','cancelled','resolved'].includes(order.state)) throw Error('Invalid order');
  return !['settled','cancelled','resolved'].includes(order.state);
}
module.exports={createOrder, transitionOrder, blocksNewOrder};
