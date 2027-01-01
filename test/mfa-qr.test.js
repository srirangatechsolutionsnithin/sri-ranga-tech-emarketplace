import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { authenticatorUri, authenticatorQrMatrix, authenticatorQrImage, authenticatorQrTerminal } from '../src/mfaQr.js';

const fixture = () => ({ issuer: 'Sri Ranga Tech Emarket', account: 'fixture+translation@example.invalid', setup_key: Array.from(randomBytes(32), b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[b % 32]).join('') });
test('authenticator URI has correct label, pending key, algorithm, digits and period', () => {
  const details = fixture(), uri = new URL(authenticatorUri(details));
  assert.equal(uri.protocol, 'otpauth:'); assert.equal(uri.hostname, 'totp');
  assert.equal(decodeURIComponent(uri.pathname.slice(1)), details.issuer + ':' + details.account);
  assert.equal(uri.searchParams.get('issuer'), details.issuer);
  assert.equal(uri.searchParams.get('secret'), details.setup_key);
  assert.equal(uri.searchParams.get('algorithm'), 'SHA1');
  assert.equal(uri.searchParams.get('digits'), '6');
  assert.equal(uri.searchParams.get('period'), '30');
});
test('QR encoder creates a square finder pattern and white quiet zone; SVG has no external references', () => {
  const details=fixture(), matrix=authenticatorQrMatrix(details), n=matrix.length;
  assert.ok(n>=21 && n<=177 && (n-17)%4===0);
  assert.ok(matrix.every(row=>row.length===n && row.every(v=>typeof v==='boolean')));
  for(let y=0;y<7;y++)for(let x=0;x<7;x++){
    const outer=y===0||y===6||x===0||x===6, inner=y>=2&&y<=4&&x>=2&&x<=4;
    assert.equal(matrix[y][x],outer||inner);
  }
  const uri=authenticatorQrImage(details);
  assert.match(uri,/^data:image\/svg\+xml;base64,/);
  const svg=Buffer.from(uri.split(',')[1],'base64').toString();
  assert.ok(svg.includes(`viewBox="0 0 ${n+8} ${n+8}"`));
  assert.ok(svg.includes(`<rect width="${n+8}" height="${n+8}" fill="white"/>`));
  assert.match(svg,/<path d="M4 4h7v1h-7z/);
  assert.doesNotMatch(svg,/<script|href=|<image|<foreignObject/i);
  assert.ok(!svg.includes(details.setup_key)&&!svg.includes(details.account));
});
test('QR handles long / escaped account labels and staff terminal output without network requests',()=>{
  const details=fixture(); details.account='ü+%&'.repeat(38)+'@example.invalid';
  const uri=new URL(authenticatorUri(details));assert.equal(decodeURIComponent(uri.pathname.slice(1)),details.issuer+':'+details.account);
  assert.ok(authenticatorQrMatrix(details).length<=177);
  const staff={...fixture(),issuer:'SriRangaEMarket'};
  const terminal=authenticatorQrTerminal(staff);assert.match(terminal,/\x1b\[(?:30|97);(?:40|107)m▀/);
  assert.ok(!terminal.includes(staff.setup_key));
  assert.throws(()=>authenticatorQrImage({...details,setup_key:'invalid'}),/Invalid authenticator setup details/);
});
