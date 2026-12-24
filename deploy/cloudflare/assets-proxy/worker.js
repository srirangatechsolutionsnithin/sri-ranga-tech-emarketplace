// Cloudflare Worker for assets.sri-ranga.com: a read-only, cached front for the public Cloud Storage bucket that holds the PUBLISHED product photos.
// It serves only GET/HEAD for <PREFIX><file name> and <PREFIX>manifest.json, forwards nothing from the visitor (no cookies, no query string) and never
// exposes the bucket listing. Bucket and prefix come from the Worker variables BUCKET and PREFIX (see wrangler.jsonc).
const FILE = /^[a-z0-9][a-z0-9._-]{0,150}\.(webp|png|jpg|avif)$/i;
const JSON_OK = /^(manifest\.json|releases\/\d{8}T\d{6}Z\.json)$/;

export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    const bucket = env.BUCKET, prefix = env.PREFIX || 'product-images/';
    if (!/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/.test(bucket || '')) return new Response('Not configured', { status: 500 });
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/' + prefix)) return new Response('Not found', { status: 404 });
    const rest = url.pathname.slice(prefix.length + 1);
    if (!FILE.test(rest) && !JSON_OK.test(rest)) return new Response('Not found', { status: 404 });
    const origin = `https://storage.googleapis.com/${bucket}/${prefix}${rest}`, isImage = FILE.test(rest);
    const up = await fetch(origin, { method: request.method, cf: { cacheEverything: true, cacheTtl: isImage ? 31536000 : 60, cacheTtlByStatus: { '200-299': isImage ? 31536000 : 60, '404': 30, '500-599': 0 } } });
    if (up.status !== 200) return new Response(up.status === 404 ? 'Not found' : 'Bad gateway', { status: up.status === 404 ? 404 : 502, headers: { 'Cache-Control': 'no-store' } });
    const h = new Headers();
    for (const k of ['Content-Type', 'Content-Length', 'ETag', 'Last-Modified']) if (up.headers.get(k)) h.set(k, up.headers.get(k));
    h.set('Cache-Control', isImage ? 'public, max-age=31536000, immutable' : 'public, max-age=60');
    h.set('X-Content-Type-Options', 'nosniff');
    h.set('Cross-Origin-Resource-Policy', 'cross-origin');
    return new Response(request.method === 'HEAD' ? null : up.body, { status: 200, headers: h });
  },
};
