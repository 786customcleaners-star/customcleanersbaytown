// Builds /sitemap.xml from the indexable pages (noindex pages are left out).
import pages from '../data/pages.json';

const files = import.meta.glob('../fragments/*/head.html', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const SITE = 'https://customcleanersbaytown.com';

export function GET() {
  const today = new Date().toISOString().slice(0, 10);
  const urls = ['/'];
  for (const slug of Object.keys(pages)) {
    const head = files[`../fragments/${slug}/head.html`] ?? '';
    if (/name="robots" content="[^"]*noindex/.test(head)) continue;
    urls.push(`/${slug}.html`);
  }
  const body = urls.map((u) => `  <url>\n    <loc>${SITE}${u}</loc>\n    <lastmod>${today}</lastmod>\n  </url>`).join('\n');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`,
    { headers: { 'Content-Type': 'application/xml' } });
}
