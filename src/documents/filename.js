// Human-readable download names are separate from database references, uploaded
// file paths, and document contents. Use header-safe ASCII and bounded segments.
const part = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '')
  .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/g, '');
export const documentDate = (date = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(date);
export function downloadFilename(purpose, references, extension) {
  // All callers supply a known content type; never let untrusted data choose it.
  if (!/^(pdf|csv|json|png|jpg)$/.test(extension)) throw Error('Unsupported document extension');
  const clean = [part(purpose) || 'Document', ...references.map(part).filter(Boolean)];
  return ['Sri-Ranga-Tech-Emarket', ...clean].join('_').slice(0, 220).replace(/[-_]+$/g, '') + '.' + extension;
}
const purposes = Object.freeze({
  datasheet: 'Manufacturer-Datasheet', po: 'Customer-Purchase-Order',
  ticket: 'Support-Attachment', requirement: 'Requirement-Attachment', warranty_claim: 'Warranty-Claim-Evidence'
});
const extensions = Object.freeze({ 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg' });
export function attachmentFilename(file, reference) {
  const ext = extensions[file.mime];
  if (!ext) return null; // leave existing behavior for any future file type
  const purpose = Object.hasOwn(purposes, file.kind) ? purposes[file.kind] : 'Document-Attachment';
  return downloadFilename(purpose, [reference, String(file.name || '').replace(/\.[A-Za-z0-9]{1,5}$/, ''), file.id?.slice(0, 8)], ext);
}
