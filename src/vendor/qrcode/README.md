# QR encoder provenance

These are the upstream QRCode for JavaScript (Kazuhiko Arase) encoder files from
the vendored `vendor/QRCode` directory of the published `qrcode-terminal@0.12.0`
package (https://github.com/gtanner/qrcode-terminal). The encoder is MIT licensed;
the package includes Apache-2.0 terms and upstream notices in LICENSE.

Local changes: only the file suffix and relative imports are changed to .cjs to
preserve CommonJS behavior inside this ESM application. No network requests,
runtime package downloads or third-party QR service are used. The application
wrapper in src/mfaQr.js supplies ASCII-encoded otpauth URIs, error correction M,
a four-module quiet zone and private in-memory output.
