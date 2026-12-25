import type { MetadataRoute } from 'next';

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function sitemapXml(entries: MetadataRoute.Sitemap): string {
  const urls = entries.map((e) => {
    const lastmod = e.lastModified ? `<lastmod>${new Date(e.lastModified).toISOString()}</lastmod>` : '';
    const freq = e.changeFrequency ? `<changefreq>${e.changeFrequency}</changefreq>` : '';
    const priority = e.priority !== undefined ? `<priority>${e.priority}</priority>` : '';
    return `<url><loc>${escapeXml(e.url)}</loc>${lastmod}${freq}${priority}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}
