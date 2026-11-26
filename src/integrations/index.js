import { createLogger } from '../logging/logger.js';
import { createAudit } from '../logging/audit.js';
import { createExportRequests } from '../logging/exportRequests.js';
import { createConsentService } from '../compliance/consent.js';
import { createHttpClient } from './http.js';
import { selectGstProvider } from './gst/provider.js';
import { createGstService } from './gst/service.js';
import { selectDigilockerProvider } from './digilocker/provider.js';
import { createDigilockerService } from './digilocker/service.js';
import { selectEsignProvider } from './esign/provider.js';
import { createEsignService } from './esign/service.js';
// Composition root: builds every service from configuration. Nothing here makes a network call; providers stay disabled until fully configured.
export function createIntegrations({ db, cfg, env = 'development', files, supportEmail, signatureVerifier = null, fetchImpl = globalThis.fetch, component = 'api' }) {
  const logger = createLogger({ component, environment: env });
  const audit = createAudit({ db, environment: env, component, logger, recordIp: cfg.log.recordIp });
  const consent = createConsentService({ db, audit });
  const client = (name, c) => createHttpClient({ name, allowedHosts: c.allowedHosts, fetchImpl });
  const gstProvider = selectGstProvider({ env, cfg: cfg.gst, http: client('gst', cfg.gst) });
  const dlProvider = selectDigilockerProvider({ env, cfg: cfg.digilocker, http: client('digilocker', cfg.digilocker) });
  const esProvider = selectEsignProvider({ env, cfg: cfg.esign, http: client('esign', cfg.esign) });
  const gst = createGstService({ db, audit, provider: gstProvider, logger, activeValues: cfg.gst.activeValues, dailyLimit: cfg.gst.dailyLimit });
  const digilocker = dlProvider.enabled && cfg.dataKey && cfg.subjectKey
    ? createDigilockerService({ db, audit, consent, provider: dlProvider, dataKey: cfg.dataKey, subjectKey: cfg.subjectKey, trustedIssuers: cfg.digilocker.trustedIssuers, logger })
    : createDigilockerService({ db, audit, consent, provider: { ...dlProvider, enabled: false }, dataKey: cfg.dataKey || Buffer.alloc(32), subjectKey: cfg.subjectKey || Buffer.alloc(32), trustedIssuers: {}, logger });
  const esign = createEsignService({ db, audit, consent, provider: esProvider, files, signatureVerifier, ttlSeconds: cfg.esign.ttlSeconds, logger });
  const exportRequests = createExportRequests({ db, audit, logger, outDir: cfg.log.exportDir, key: cfg.log.exportKey, keyId: cfg.log.exportKeyId, slaHours: cfg.log.exportSlaHours, alertMinutes: cfg.log.exportAlertMinutes, requireSecondApprover: cfg.log.requireSecondApprover, requireEncryption: true, supportEmail });
  const status = () => ({ gst: { enabled: gstProvider.enabled !== false, provider: gstProvider.name }, digilocker: { enabled: dlProvider.enabled !== false && !!cfg.dataKey, provider: dlProvider.name }, esign: { enabled: esProvider.enabled !== false, provider: esProvider.name, signatureVerifier: !!signatureVerifier } });
  return { logger, audit, consent, gst, digilocker, esign, exportRequests, status, cfg };
}
