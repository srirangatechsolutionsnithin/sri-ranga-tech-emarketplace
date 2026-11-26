# Payment security

Razorpay stays in **test mode**; nothing in this audit activates live payments.

- Card data never touches the server (Razorpay Checkout handles it): PCI scope is SAQ-A style, to be confirmed with the acquirer.
- Order amounts are computed server-side; the gateway order is created from the stored total, not a client value.
- Checkout verification: HMAC of order id and payment id with the key secret, constant-time compare; `markPaid` requires an exact amount match and `payment_status='unpaid'`; gateway payment ids are unique (idempotent).
- Webhook: raw-body HMAC, duplicate event ids ignored, secret from env (production refuses a placeholder).
- Refunds require `refund:write` and are audited; invoices/credit notes are immutable.
- Gaps: no step-up for refunds (F-08), no webhook timestamp window, no alert on webhook signature failures or refund spikes (F-15), reconciliation job against the gateway not present.
- Not tested: live gateway round trip, duplicate/replayed webhook against a running instance, race between webhook and browser callback.

Status: PARTIAL.
