# Payments by UPI QR and bank transfer

No payment gateway is needed. Razorpay stays in the code but is off unless its keys are set; with no keys the pay button opens the UPI / bank screen instead.

## One-time setup (super admin)
Admin console > Sales > **Payments** > *Receiving details*: payee name, UPI ID, and the bank account (holder, bank, account number, IFSC, branch). Changing these asks for your password again, is audited and alerts the operator. The QR is generated from the UPI ID with the exact order amount, so nothing is typed by hand.

## Money in
1. Customer opens **Orders** > *Pay now*, scans the QR (or uses the bank details) and pays in their own app.
2. They enter the bank reference (UTR) and payment date > *I have paid*. One reference can only back one live submission.
3. Finance sees it under **Payments** (also emailed to the support address), compares it with the bank statement and either
   - **Approves**: enter the amount received (must equal the order total). The order becomes *paid / confirmed*, the customer is emailed and the GST invoice can be issued in the same step; or
   - **Rejects** with a reason: the customer is emailed and can submit again.

## Money out (credit note and refund)
1. Finance issues a credit note from **Orders & invoices** as before.
2. *Refund* on the credit note creates a pending refund (nothing moves yet).
3. Finance sends the money from the bank, then clicks *Record refund sent* with the transfer reference and date. The order moves to *partially refunded / refunded* and the customer is emailed. A pending refund can be cancelled and requested again.

## Permissions
`payment:verify` (approve / reject) is held by finance managers and super admins; receiving details can only be changed by a super admin. Approvals, refunds and settings changes require the password to be re-entered.
