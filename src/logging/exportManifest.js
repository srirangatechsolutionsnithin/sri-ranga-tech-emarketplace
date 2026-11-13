import fs from 'node:fs'; import path from 'node:path';
import { decrypt } from '../crypto.js';
export function readManifest(dir, key) {
  if (key) return JSON.parse(decrypt(fs.readFileSync(path.join(dir, 'MANIFEST.json.enc')), key).toString('utf8'));
  return JSON.parse(fs.readFileSync(path.join(dir, 'MANIFEST.json'), 'utf8'));
}
export function readExportFile(dir, manifest, plaintextName, key) {
  const f = manifest.files.find(x => x.plaintext_name === plaintextName); if (!f) throw new Error('not_in_manifest');
  const b = fs.readFileSync(path.join(dir, f.file)); return f.encrypted ? decrypt(b, key) : b;
}
