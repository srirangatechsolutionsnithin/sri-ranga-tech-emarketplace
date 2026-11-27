import { config } from './config.js';
// The template lives in mailTemplate.js (no configuration needed, so it can be tested on its own).
export { renderEmail, mailKind, safeLink } from './mailTemplate.js';
export const mailFrom = () => config.mailFrom;
