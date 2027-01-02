// Reuse the existing invoice issuer record; don't duplicate tax or bank details.
import { INVOICE_ISSUER } from './issuer.js';

const legalName = 'Sri Ranga Enterprises', tradeName = 'Sri Ranga Tech Solutions';
const gstin = INVOICE_ISSUER.ids.match(/\bGSTIN:\s*([A-Z0-9]{15})\b/)?.[1];
const pan = INVOICE_ISSUER.ids.match(/\bPAN:\s*([A-Z]{5}\d{4}[A-Z])\b/)?.[1];
if (!gstin || !pan || gstin.slice(2, 12) !== pan) throw new Error('Invalid document issuer tax identifiers');
export const DOCUMENT_ISSUER = Object.freeze({ legalName, tradeName, displayName: `${legalName}, trading as ${tradeName}`, gstin, pan });
export const issuerTaxIds = `GSTIN: ${gstin}   |   PAN: ${pan}`;
export const issuerRows = () => [['Issued by', DOCUMENT_ISSUER.displayName], ['Issuer GSTIN', gstin], ['Issuer PAN', pan]];
