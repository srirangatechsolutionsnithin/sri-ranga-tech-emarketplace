// Search and sharing metadata, added when a page is served so the host always comes from PUBLIC_URL (never hard-coded) and no content file is edited.
// Only facts already shown publicly on the site are used. No ratings, reviews, prices, awards or social profiles are ever generated here.
export const BUSINESS = { name: 'Sri Ranga Tech Solutions', phone: '+91 81477 19129', street: '#2470, 3rd Floor, E Block, 10th Cross, 13th Main, Sahakaranagar', locality: 'Bengaluru', region: 'Karnataka', postal: '560092', country: 'IN' }; // must match the storefront footer (a test checks)
export const attr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pick = (html, re) => { const m = re.exec(html); return m ? m[1] : ''; };
const unesc = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

export const organizationLd = base => ({ '@context': 'https://schema.org', '@graph': [
  { '@type': 'Organization', '@id': `${base}/#org`, name: BUSINESS.name, url: `${base}/`, logo: `${base}/assets/logo.png`, telephone: BUSINESS.phone,
    address: { '@type': 'PostalAddress', streetAddress: BUSINESS.street, addressLocality: BUSINESS.locality, addressRegion: BUSINESS.region, postalCode: BUSINESS.postal, addressCountry: BUSINESS.country } },
  { '@type': 'WebSite', '@id': `${base}/#site`, url: `${base}/`, name: 'Sri Ranga Tech Emarket', publisher: { '@id': `${base}/#org` }, inLanguage: 'en-IN' },
] });
export const ldScript = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

// Canonical URL, Open Graph and Twitter card tags. Title and description are read from the page itself so they cannot drift apart.
export function seoTags(html, { base, path, ld = false }) {
  const title = unesc(pick(html, /<title>([^<]*)<\/title>/)), description = unesc(pick(html, /<meta name="description" content="([^"]*)"/)), url = `${base}${path}`;
  return `\n<link rel="canonical" href="${attr(url)}">` +
    `\n<meta property="og:type" content="website"><meta property="og:site_name" content="Sri Ranga Tech Emarket"><meta property="og:locale" content="en_IN"><meta property="og:url" content="${attr(url)}">` +
    (title ? `<meta property="og:title" content="${attr(title)}">` : '') + (description ? `<meta property="og:description" content="${attr(description)}">` : '') +
    `<meta property="og:image" content="${attr(base + '/assets/logo.png')}"><meta name="twitter:card" content="summary">` + (ld ? '\n' + ldScript(organizationLd(base)) : '') + '\n';
}
// Idempotent: a page that already declares a canonical URL is left alone.
export const withSeo = (html, opts) => /rel="canonical"/.test(html) || !html.includes('</head>') ? html : html.replace('</head>', seoTags(html, opts) + '</head>');

export const robotsTxt = (robots, base) => robots + (base ? `Sitemap: ${base}/sitemap.xml\n` : '');
export const sitemapXml = (base, pages) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map(p => `  <url><loc>${attr(base + p.path)}</loc>${p.lastmod ? `<lastmod>${p.lastmod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
