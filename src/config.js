import 'dotenv/config';
import { loadIntegrationConfig } from './integrations/config.js';
import { parseKeyring } from './mfaSecret.js';
import { stepUpEnabled } from './stepUp.js';
const e = process.env;
export const config = {
  env: e.NODE_ENV || 'development',
  port: +(e.PORT || 4000),
  databaseUrl: e.DATABASE_URL,
  corsOrigins: (e.CORS_ORIGINS || '').split(',').filter(Boolean),
  webhookSecret: e.PAYMENT_WEBHOOK_SECRET,
  extraGstBps: +(e.EXTRA_GST_BPS || 1800),
  authRateMax: +(e.AUTH_RATE_MAX || 10),
  apiRateMax: +(e.API_RATE_MAX || 300),
  reauthRateMax: +(e.REAUTH_RATE_MAX || 30),
  razorpay: { keyId: e.RAZORPAY_KEY_ID, keySecret: e.RAZORPAY_KEY_SECRET, webhookSecret: e.RAZORPAY_WEBHOOK_SECRET, apiBase: (e.RAZORPAY_API_BASE || 'https://api.razorpay.com').replace(/\/$/, '') },
  uploadDir: e.UPLOAD_DIR || 'data/uploads',
  maxUploadBytes: +(e.MAX_UPLOAD_BYTES || 5 * 1024 * 1024),
  clam: { host: e.CLAMD_HOST, port: +(e.CLAMD_PORT || 3310) },
  supportEmail: e.SUPPORT_EMAIL || 'nithin@sri-ranga.com',
  supplierState: '29',
  publicUrl: (e.PUBLIC_URL || 'http://localhost:4000').replace(/\/$/, ''),
  sitemapProductPages: e.SITEMAP_PRODUCT_PAGES === 'true', // list /products pages in sitemap.xml only once the reverse proxy forwards /products to this app
  integrations: loadIntegrationConfig(e),
  mfaKeys: parseKeyring(e.MFA_ENCRYPTION_KEYS),
  stepUpReauth: stepUpEnabled(e.STEP_UP_REAUTH, e.NODE_ENV), // optional: encrypts staff TOTP secrets at rest; see docs/security
  mailFrom: e.MAIL_FROM || 'Sri Ranga Tech Solutions <nithin@sri-ranga.com>',
};
if (config.env === 'production' && e.MFA_REQUIRE_ENCRYPTION === '1' && !config.mfaKeys.size) throw new Error('MFA_ENCRYPTION_KEYS is required when MFA_REQUIRE_ENCRYPTION=1');
if (!config.databaseUrl) throw new Error('DATABASE_URL is required');
if (config.razorpay.keyId && (!config.razorpay.keySecret || !config.razorpay.webhookSecret)) throw new Error('RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET are required when RAZORPAY_KEY_ID is set');
if (config.env === 'production' && !/^https:\/\//.test(config.publicUrl)) throw new Error('PUBLIC_URL must be an https URL in production');
if (config.env === 'production' && (!config.webhookSecret || config.webhookSecret.length < 24)) throw new Error('PAYMENT_WEBHOOK_SECRET (24+ chars) is required in production');
