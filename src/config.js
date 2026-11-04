import 'dotenv/config';

const e = process.env;
export const config = {
  env: e.NODE_ENV || 'development',
  port: +(e.PORT || 4000),
  databaseUrl: e.DATABASE_URL,
  corsOrigins: (e.CORS_ORIGINS || '').split(',').filter(Boolean),
  webhookSecret: e.PAYMENT_WEBHOOK_SECRET,
  extraGstBps: +(e.EXTRA_GST_BPS || 1800),
  authRateMax: +(e.AUTH_RATE_MAX || 10),
  supplierState: '29',
};
if (!config.databaseUrl) throw new Error('DATABASE_URL is required');
if (config.env === 'production' && (!config.webhookSecret || config.webhookSecret.length < 24)) throw new Error('PAYMENT_WEBHOOK_SECRET (24+ chars) is required in production');
