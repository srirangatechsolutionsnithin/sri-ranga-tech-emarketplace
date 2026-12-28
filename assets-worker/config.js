// Validated configuration for the assets worker. Everything is optional: with nothing set the worker only does local work in the default folders
// and the website is unaffected. No secret is ever read from or written to the repository (Drive credentials are a mounted file or the VM identity).
import path from 'node:path';

const int = (v, d, min, max) => { const n = v === undefined || v === '' ? d : Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : d; };
const bool = (v, d = false) => v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(String(v));

export function loadConfig(env = process.env) {
  const errors = [];
  const root = env.ASSET_DATA_DIR || '/var/lib/sri-ranga-emarket/assets';
  const dir = (k, d) => path.resolve(env[k] || path.join(root, d));
  const cfg = {
    root: path.resolve(root),
    originalsDir: dir('ASSET_ORIGINALS_DIR', 'originals'),
    stagingDir: dir('ASSET_STAGING_DIR', 'staging'),
    quarantineDir: dir('ASSET_QUARANTINE_DIR', 'quarantine'),
    stateDir: dir('ASSET_STATE_DIR', 'state'),
    publishedDir: dir('ASSET_PUBLISHED_DIR', 'published'),
    requestsDir: dir('ASSET_REQUESTS_DIR', 'requests'),            // approve/reject/accept/publish requests queued by the admin portal (docs/assets/ADMIN_APPROVALS.md)
    approvalsFile: path.resolve(env.ASSET_APPROVALS_FILE || path.join(dir('ASSET_STATE_DIR', 'state'), 'approvals.json')),
    extrasFile: path.resolve(env.ASSET_EXTRAS_FILE || path.join(dir('ASSET_STATE_DIR', 'state'), 'extras.json')),
    driveItemsFile: path.join(dir('ASSET_STATE_DIR', 'state'), 'drive-items.json'),
    overridesFile: path.join(dir('ASSET_STATE_DIR', 'state'), 'overrides.json'),
    productsFile: path.resolve(env.ASSET_PRODUCTS_FILE || path.join(import.meta.dirname, '..', 'db', 'catalogue.json')),
    catalogueFile: path.resolve(env.ASSET_CATALOGUE_FILE || path.join(import.meta.dirname, '..', 'db', 'product-images.json')),
    bundledDir: path.resolve(env.ASSET_BUNDLED_DIR || path.join(import.meta.dirname, '..', 'assets', 'store', 'product-images')),
    sync: {
      enabled: bool(env.ASSET_SYNC_ENABLED),
      authMode: env.ASSET_DRIVE_AUTH_MODE || '',                 // service_account_file | metadata
      credentialsFile: env.ASSET_DRIVE_CREDENTIALS_FILE || '',   // path of a mounted file, never a value
      folderId: env.ASSET_DRIVE_FOLDER_ID || '',
      recursive: bool(env.ASSET_DRIVE_RECURSIVE, true),
      concurrency: int(env.ASSET_SYNC_CONCURRENCY, 4, 1, 16),
      intervalMinutes: int(env.ASSET_SYNC_INTERVAL_MINUTES, 15, 5, 1440),
      fullReconcileHours: int(env.ASSET_SYNC_FULL_RECONCILE_HOURS, 24, 1, 720),   // a complete listing at least this often, even when the changes feed reports nothing
    },
    cdnBase: env.ASSET_CDN_BASE || '',                           // only used by `doctor --online` to check the CDN serves the live release
    mirror: {                                                    // optional copy of each published release into a Google Cloud Storage bucket (served through the CDN domain)
      bucket: env.ASSET_GCS_BUCKET || '',
      prefix: env.ASSET_GCS_PREFIX === undefined || env.ASSET_GCS_PREFIX === '' ? 'product-images/' : env.ASSET_GCS_PREFIX,
      authMode: env.ASSET_GCS_AUTH_MODE || 'metadata',            // metadata (the VM's service account) | service_account_file
      credentialsFile: env.ASSET_GCS_CREDENTIALS_FILE || '',     // path of a mounted file, never a value
      concurrency: int(env.ASSET_GCS_CONCURRENCY, 6, 1, 16),
    },
    limits: {
      maxFileBytes: int(env.ASSET_MAX_FILE_SIZE_MB, 25, 1, 200) * 1048576,
      maxPixels: int(env.ASSET_MAX_IMAGE_PIXELS, 50_000_000, 1_000_000, 200_000_000),
      minFreeBytes: int(env.ASSET_MIN_FREE_MB, 512, 16, 1_000_000) * 1048576,
      timeoutMs: int(env.ASSET_PROCESS_TIMEOUT_SECONDS, 120, 10, 3600) * 1000,
    },
    process: {
      provider: env.ASSET_BG_PROVIDER || 'none',                 // none | edge-flood | rembg
      model: env.ASSET_BG_MODEL || 'birefnet-general',           // rembg model name
      sizes: (env.ASSET_VARIANT_SIZES || '320,640,960,1280').split(',').map(Number).filter(n => n >= 64 && n <= 4096).sort((a, b) => a - b),
      padPercent: int(env.ASSET_PADDING_PERCENT, 8, 0, 25),
      quality: int(env.ASSET_WEBP_QUALITY, 86, 50, 100),
      concurrency: int(env.ASSET_PROCESS_CONCURRENCY, 2, 1, 8),
      autoPublish: bool(env.ASSET_AUTO_PUBLISH, false),          // approval is manual unless this is switched on; flagged images are never auto-approved
    },
    retention: { releases: int(env.ASSET_RETAIN_RELEASES, 10, 2, 200), days: int(env.ASSET_RETENTION_DAYS, 30, 1, 3650) },
    python: env.ASSET_PYTHON || 'python3',
  };
  if (!['none', 'edge-flood', 'rembg'].includes(cfg.process.provider)) errors.push(`ASSET_BG_PROVIDER must be none, edge-flood or rembg (got ${cfg.process.provider})`);
  if (!cfg.process.sizes.length) errors.push('ASSET_VARIANT_SIZES has no valid size');
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(cfg.process.model)) errors.push('ASSET_BG_MODEL has unsafe characters');
  if (cfg.mirror.bucket) {
    if (!/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/.test(cfg.mirror.bucket)) errors.push('ASSET_GCS_BUCKET is not a valid bucket name');
    if (!/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*\/$/.test(cfg.mirror.prefix) || cfg.mirror.prefix.includes('..')) errors.push('ASSET_GCS_PREFIX must look like product-images/ (letters, digits . _ - and / ; ending with /)');
    if (!['metadata', 'service_account_file'].includes(cfg.mirror.authMode)) errors.push('ASSET_GCS_AUTH_MODE must be metadata or service_account_file');
    if (cfg.mirror.authMode === 'service_account_file' && !cfg.mirror.credentialsFile) errors.push('ASSET_GCS_CREDENTIALS_FILE is required for service_account_file');
  }
  if (cfg.sync.enabled) {
    if (!['service_account_file', 'metadata'].includes(cfg.sync.authMode)) errors.push('ASSET_DRIVE_AUTH_MODE must be service_account_file or metadata when ASSET_SYNC_ENABLED=true');
    if (cfg.sync.authMode === 'service_account_file' && !cfg.sync.credentialsFile) errors.push('ASSET_DRIVE_CREDENTIALS_FILE is required for service_account_file');
    if (!/^[A-Za-z0-9_-]{10,}$/.test(cfg.sync.folderId)) errors.push('ASSET_DRIVE_FOLDER_ID is missing or malformed');
  }
  return { cfg, errors };
}

// Changing any of these re-processes an image; nothing else does.
export const processFingerprint = p => JSON.stringify({ v: 1, provider: p.provider, model: p.provider === 'rembg' ? p.model : '', sizes: p.sizes, pad: p.padPercent, q: p.quality, ...(p.scene ? { scene: true } : {}) });
