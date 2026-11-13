// Decrypts one file of an evidence export for the authorised recipient. Usage: LOG_EXPORT_KEY=<base64> node scripts/log-export-decrypt.js <export-dir> <file-name> [out-file]
import fs from 'node:fs';
import { parseKey } from '../src/crypto.js';
import { readManifest, readExportFile } from '../src/logging/exportManifest.js';
const [dir, name, out] = process.argv.slice(2);
if (!dir || !name || !process.env.LOG_EXPORT_KEY) { console.error('usage: LOG_EXPORT_KEY=<base64 key> node scripts/log-export-decrypt.js <export-dir> <file-name> [out-file]'); process.exit(2); }
const key = parseKey(process.env.LOG_EXPORT_KEY, 'LOG_EXPORT_KEY');
const manifest = readManifest(dir, key);
const buf = readExportFile(dir, manifest, name, key); // verifies the stored and plaintext SHA-256 against the manifest
if (out) fs.writeFileSync(out, buf, { mode: 0o600 }); else process.stdout.write(buf);
