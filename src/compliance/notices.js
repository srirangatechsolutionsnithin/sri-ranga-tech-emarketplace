import crypto from 'node:crypto';
// Purpose-specific notice wording. Each purpose has its own text and version; a consent record stores the version and SHA-256 of exactly the wording shown.
// The wording below is a DRAFT placeholder for counsel to replace before launch (DPDP notice content must be approved by Sri Ranga's legal adviser).
export const PURPOSES = ['digilocker_authentication', 'digilocker_document_retrieval', 'personal_data_processing', 'esign', 'marketing'];
export const NOTICES = {
  digilocker_authentication: { version: '0-draft', text: 'DRAFT - pending legal review. I allow Sri Ranga Tech Solutions to sign me in using DigiLocker and to receive only the identity details DigiLocker shares for this sign-in.' },
  digilocker_document_retrieval: { version: '0-draft', text: 'DRAFT - pending legal review. I allow Sri Ranga Tech Solutions to request the business documents I select from my DigiLocker, to check them, and to keep only their type, issuer, a fingerprint and the result of the check.' },
  personal_data_processing: { version: '0-draft', text: 'DRAFT - pending legal review. I allow Sri Ranga Tech Solutions to process my personal data to provide quotations, orders, invoices, support and account security.' },
  esign: { version: '0-draft', text: 'DRAFT - pending legal review. I have read this agreement and I consent to sign it electronically through an authorised eSign service provider.' },
  marketing: { version: '0-draft', text: 'DRAFT - pending legal review. I would like to receive optional product and service updates from Sri Ranga Tech Solutions. I can withdraw this at any time.' },
};
export const noticeFor = purpose => { const n = NOTICES[purpose]; if (!n) return null; return { purpose, version: n.version, text: n.text, sha256: crypto.createHash('sha256').update(n.text).digest('hex') }; };
