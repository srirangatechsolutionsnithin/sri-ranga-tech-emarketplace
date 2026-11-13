// The only states the UI and APIs may report for an external verification. VERIFIED means the provider positively validated it; nothing else may produce it.
export const STATUS = Object.freeze({ VERIFIED: 'VERIFIED', PENDING: 'PENDING', FAILED: 'FAILED', REQUIRES_MANUAL_REVIEW: 'REQUIRES_MANUAL_REVIEW', EXPIRED: 'EXPIRED', CANCELLED: 'CANCELLED' });
export const isStatus = s => Object.values(STATUS).includes(s);
export class ProviderError extends Error {
  constructor(code, { retryable = false, httpStatus = null, detail = null } = {}) { super(code); this.code = code; this.retryable = retryable; this.httpStatus = httpStatus; this.detail = detail; }
}
export const NOT_CONFIGURED = () => new ProviderError('provider_not_configured');
