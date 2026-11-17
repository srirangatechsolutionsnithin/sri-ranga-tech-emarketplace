import { parseKey } from '../crypto.js';
// Reads and validates integration settings from the environment. Pure function (testable). Error messages name the variable, never its value.
const json = (env, name, fallback) => { const v = env[name]; if (!v) return fallback; try { return JSON.parse(v); } catch { throw new Error(`${name} must be valid JSON`); } };
const list = v => String(v || '').split(',').map(s => s.trim()).filter(Boolean);
const host = u => { try { return new URL(u).hostname; } catch { return null; } };
const key = (env, name, required) => { if (!env[name]) { if (required) throw new Error(`${name} is required`); return null; } return parseKey(env[name], name); };
export function loadIntegrationConfig(env = process.env) {
  const prod = (env.NODE_ENV || 'development') === 'production';
  const retention = +(env.LOG_RETENTION_DAYS || 180);
  if (!(retention >= 1)) throw new Error('LOG_RETENTION_DAYS must be a positive number');
  if (prod && retention < 180) throw new Error('LOG_RETENTION_DAYS must be at least 180 in production (CERT-In direction: rolling 180 days)');
  const gstMap = json(env, 'GST_RESPONSE_MAP', null), dlMap = json(env, 'DIGILOCKER_RESPONSE_MAP', null), dlDocs = json(env, 'DIGILOCKER_DOCUMENTS_CONFIG', null);
  const gst = { provider: env.GST_API_PROVIDER || '', providerName: env.GST_API_NAME || undefined, apiVersion: env.GST_API_VERSION || undefined, baseUrl: env.GST_API_BASE_URL || '', pathTemplate: env.GST_API_PATH_TEMPLATE || '', apiKey: env.GST_API_KEY || '', authHeader: env.GST_API_AUTH_HEADER || undefined, map: gstMap || {} };
  const dl = { provider: env.DIGILOCKER_PROVIDER || '', providerName: env.DIGILOCKER_NAME || undefined, authorizeUrl: env.DIGILOCKER_AUTHORIZE_URL || '', tokenUrl: env.DIGILOCKER_TOKEN_URL || '', userinfoUrl: env.DIGILOCKER_USERINFO_URL || '', revokeUrl: env.DIGILOCKER_REVOKE_URL || '',
    clientId: env.DIGILOCKER_CLIENT_ID || '', clientSecret: env.DIGILOCKER_CLIENT_SECRET || '', redirectUri: env.DIGILOCKER_REDIRECT_URI || '', scope: env.DIGILOCKER_SCOPE || '', sendNonce: env.DIGILOCKER_SEND_NONCE === 'true', map: dlMap || {}, documents: dlDocs || undefined };
  const es = { provider: env.ESIGN_PROVIDER || '', providerName: env.ESIGN_PROVIDER_ID || undefined, baseUrl: env.ESIGN_API_BASE_URL || '', initiatePath: env.ESIGN_INITIATE_PATH || '', fetchSignedPathTemplate: env.ESIGN_FETCH_SIGNED_PATH || '', apiKey: env.ESIGN_API_KEY || '', authHeader: env.ESIGN_AUTH_HEADER || undefined,
    callbackSecret: env.ESIGN_CALLBACK_SECRET || '', callbackUrl: env.ESIGN_CALLBACK_URL || '', callbackSignatureHeader: env.ESIGN_CALLBACK_SIGNATURE_HEADER || undefined, callbackSignatureEncoding: env.ESIGN_CALLBACK_SIGNATURE_ENCODING || undefined, callbackTimestampHeader: env.ESIGN_CALLBACK_TIMESTAMP_HEADER || undefined,
    initiateBodyTemplate: env.ESIGN_INITIATE_BODY_TEMPLATE || '', map: json(env, 'ESIGN_RESPONSE_MAP', {}), callbackMap: json(env, 'ESIGN_CALLBACK_MAP', {}), redirectHosts: list(env.ESIGN_REDIRECT_HOSTS) };
  const hosts = (...urls) => [...new Set(urls.map(host).filter(Boolean))];
  const out = {
    log: { retentionDays: retention, exportSlaHours: +(env.LOG_EXPORT_SLA_HOURS || 4), exportAlertMinutes: +(env.LOG_EXPORT_ALERT_MINUTES || 60), exportDir: env.LOG_EXPORT_DIR || 'data/log-exports', exportKeyId: +(env.LOG_EXPORT_KEY_ID || 1), recordIp: env.LOG_RECORD_IP !== 'false', requireSecondApprover: env.LOG_EXPORT_REQUIRE_SECOND_APPROVER === 'true', exportKey: key(env, 'LOG_EXPORT_KEY', false) },
    dataKey: key(env, 'APP_DATA_KEY', false), subjectKey: key(env, 'DIGILOCKER_SUBJECT_KEY', false),
    gst: { ...gst, activeValues: list(env.GST_ACTIVE_VALUES || 'Active'), dailyLimit: +(env.GST_DAILY_LIMIT || 10), allowedHosts: [...hosts(gst.baseUrl), ...list(env.GST_ALLOWED_HOSTS)] },
    digilocker: { ...dl, trustedIssuers: json(env, 'DIGILOCKER_TRUSTED_ISSUERS', {}), allowedHosts: [...hosts(dl.authorizeUrl, dl.tokenUrl, dl.userinfoUrl, dl.revokeUrl, dl.documents?.listUrl), ...list(env.DIGILOCKER_ALLOWED_HOSTS)] },
    esign: { ...es, allowedKinds: list(env.ESIGN_ALLOWED_AGREEMENT_KINDS), ttlSeconds: +(env.ESIGN_TTL_SECONDS || 86400), allowedHosts: [...hosts(es.baseUrl), ...list(env.ESIGN_ALLOWED_HOSTS)] },
  };
  if (!(out.log.exportSlaHours > 0)) throw new Error('LOG_EXPORT_SLA_HOURS must be positive');
  for (const [name, c] of [['GST', out.gst], ['DIGILOCKER', out.digilocker], ['ESIGN', out.esign]]) if (prod && c.provider === 'mock') throw new Error(`${name} provider "mock" is not allowed in production`);
  if ((out.digilocker.provider || out.digilocker.clientId) && (!out.dataKey || !out.subjectKey)) throw new Error('APP_DATA_KEY and DIGILOCKER_SUBJECT_KEY are required when DigiLocker is configured');
  if (out.digilocker.redirectUri && prod && !out.digilocker.redirectUri.startsWith('https://')) throw new Error('DIGILOCKER_REDIRECT_URI must be https in production');
  return out;
}
