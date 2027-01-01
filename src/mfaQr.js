// Local QR generation for MFA enrollment, never normal sign-in. The source
// secret is already disclosed to the reauthenticated user as a manual key.
import QRCode from './vendor/qrcode/index.cjs';
import QRErrorCorrectLevel from './vendor/qrcode/QRErrorCorrectLevel.cjs';

const encode = encodeURIComponent;
const QUIET = 4;

export function authenticatorUri({ issuer, account, setup_key: key }) {
  if (typeof issuer !== 'string' || !issuer || issuer.length > 80 ||
      typeof account !== 'string' || !account || account.length > 200 ||
      typeof key !== 'string' || !/^[A-Z2-7]{32}$/.test(key))
    throw new Error('Invalid authenticator setup details');
  return `otpauth://totp/${encode(issuer)}:${encode(account)}?secret=${key}&issuer=${encode(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function authenticatorQrMatrix(details) {
  const qr = new QRCode(-1, QRErrorCorrectLevel.M);
  qr.addData(authenticatorUri(details)); // URL encoding keeps byte-mode data ASCII.
  qr.make();
  return qr.modules;
}

// Only drawing commands and integers enter the SVG, not the URI, email or key.
export function authenticatorQrImage(details) {
  const matrix = authenticatorQrMatrix(details);
  const size = matrix.length + QUIET * 2;
  const commands = [];
  for (const [y, row] of matrix.entries()) {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) { x++; continue; }
      const start = x;
      while (x < row.length && row[x]) x++;
      const run = x - start;
      commands.push(`M${start + QUIET} ${y + QUIET}h${run}v1h-${run}z`);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="white"/><path d="${commands.join('')}" fill="black"/></svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}

// Optional trusted-operator terminal output. Explicit black and white colors
// make it independent of the terminal theme. Each cell represents two rows.
export function authenticatorQrTerminal(details) {
  const matrix = authenticatorQrMatrix(details);
  const size = matrix.length + QUIET * 2;
  const dark = (y, x) => matrix[y - QUIET]?.[x - QUIET] === true;
  const lines = [];
  for (let y = 0; y < size; y += 2) {
    let line = '';
    for (let x = 0; x < size; x++) {
      const fg = dark(y, x) ? 30 : 97;
      const bg = dark(y+1, x) ? 40 : 107;
      line += `\x1b[${fg};${bg}m▀`;
    }
    lines.push(line + '\x1b[0m');
  }
  return lines.join('\n');
}
