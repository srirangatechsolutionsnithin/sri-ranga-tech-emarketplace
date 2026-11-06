import crypto from 'node:crypto';
import { config } from './config.js';
import { safeEq } from './security.js';
// Razorpay adapter. Card, UPI and net banking details are entered inside Razorpay's own checkout; this server never sees or stores them.
const rz = () => config.razorpay;
export const enabled = () => !!(rz().keyId && rz().keySecret);
export const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');
export async function createOrder({ amountPaise, receipt, notes }) {
  const r = await fetch(`${rz().apiBase}/v1/orders`, { method: 'POST', signal: AbortSignal.timeout(10_000),
    headers: { 'content-type': 'application/json', authorization: 'Basic ' + Buffer.from(`${rz().keyId}:${rz().keySecret}`).toString('base64') },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) throw Object.assign(new Error('gateway_error'), { gateway: true });
  return j;
}
// Checkout signature = HMAC_SHA256(key_secret, "<razorpay_order_id>|<razorpay_payment_id>")
export const verifyCheckout = (orderId, paymentId, sig) => enabled() && safeEq(hmac(rz().keySecret, `${orderId}|${paymentId}`), String(sig || ''));
// Webhook signature = HMAC_SHA256(webhook_secret, raw request body)
export const verifyWebhook = (raw, sig) => !!rz().webhookSecret && safeEq(hmac(rz().webhookSecret, raw), String(sig || ''));
export async function refundPayment({ paymentId, amountPaise, notes }) {
  const r = await fetch(`${rz().apiBase}/v1/payments/${encodeURIComponent(paymentId)}/refund`, { method: 'POST', signal: AbortSignal.timeout(10_000),
    headers: { 'content-type': 'application/json', authorization: 'Basic ' + Buffer.from(`${rz().keyId}:${rz().keySecret}`).toString('base64') }, body: JSON.stringify({ amount: amountPaise, notes }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) throw Object.assign(new Error('gateway_error'), { gateway: true });
  return j; // { id, status: 'processed' | 'pending' }
}
