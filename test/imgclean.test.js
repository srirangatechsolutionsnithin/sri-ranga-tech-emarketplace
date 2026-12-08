import test from 'node:test'; import assert from 'node:assert/strict';
import { stripJpeg, stripPng, stripMetadata } from '../src/imgclean.js';
const seg = (m, p) => Buffer.concat([Buffer.from([0xff, m, (p.length + 2) >> 8, (p.length + 2) & 255]), p]);
const exif = o => Buffer.concat([Buffer.from('Exif\x00\x00', 'latin1'), Buffer.from([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 2, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, o, 0, 0, 0, 0x25, 0x88, 4, 0, 1, 0, 0, 0, 0x1a, 0, 0, 0, 0, 0, 0, 0]), Buffer.from('GPS-SECRET')]);
const jpg = o => Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00', 'latin1')), seg(0xe1, exif(o)), seg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\x00<xmp GPS/>', 'latin1')), seg(0xfe, Buffer.from('comment')), seg(0xdb, Buffer.alloc(65)), Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])]);
test('jpeg: GPS, XMP and comments are removed; picture data, tables and orientation are kept', () => {
  const o = stripJpeg(jpg(6)); assert.ok(!/GPS|xmp|comment/.test(o.toString('latin1'))); assert.ok(o.includes(Buffer.from('JFIF'))); assert.ok(o.subarray(-9).equals(Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])));
  assert.ok(o.includes(Buffer.from([0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, 0x06])), 'orientation 6 survives'); assert.ok(o.length < jpg(6).length);
  assert.ok(!stripJpeg(jpg(1)).includes(Buffer.from('Exif')), 'upright photos carry no Exif at all');
});
test('png: text and Exif chunks are removed', () => {
  const ch = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); return b; };
  const p = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xd, 0xa, 0x1a, 0xa]), ch('IHDR', Buffer.alloc(13)), ch('tEXt', Buffer.from('GPS=1')), ch('eXIf', Buffer.from('xx')), ch('IDAT', Buffer.from('ab')), ch('IEND', Buffer.alloc(0))]);
  const q = stripPng(p); assert.ok(!q.includes('tEXt') && !q.includes('eXIf')); assert.ok(q.includes('IDAT') && q.includes('IEND')); assert.equal(stripMetadata(p, 'png').length, q.length);
});
test('malformed or unknown input is returned unchanged', () => {
  const bad = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]); assert.ok(stripJpeg(bad).equals(bad));
  const pb = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xd, 0xa, 0x1a, 0xa]), Buffer.alloc(64, 1)]); assert.ok(stripPng(pb).equals(pb)); const pdf = Buffer.from('%PDF-1.4'); assert.ok(stripMetadata(pdf, 'pdf').equals(pdf));
});
