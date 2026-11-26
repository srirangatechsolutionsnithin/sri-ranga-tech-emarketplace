// Step-up re-authentication for sensitive staff actions (OWASP A07/A06, finding F-08).
// A stolen session cookie is not enough to issue a credit note or a refund: the person must have re-entered their password in the last few minutes.
export const REAUTH_WINDOW_MINUTES = 5;
// STEP_UP_REAUTH=1 forces it on, =0 forces it off; unset means on in production only, so development and the test suite keep working unchanged.
export function stepUpEnabled(value, nodeEnv) {
  if (value === '1') return true; if (value === '0') return false;
  return nodeEnv === 'production';
}
// isFresh(req) -> Promise<boolean> is supplied by the app (a database check on the session row).
export function makeStepUpGuard({ enabled, isFresh, fail }) {
  return async (req, res, next) => {
    if (!enabled) return next();
    try { if (await isFresh(req)) return next(); } catch (e) { return next(e); } // a failed check never lets the request through
    return fail(res, 403, 'reauth_required');
  };
}
