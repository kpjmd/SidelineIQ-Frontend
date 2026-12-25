import { sitemapEntries } from '@/lib/sitemap';
import { sitemapXml } from '@/lib/sitemap-xml';

/**
 * A plain route handler, not the app/sitemap.ts convention. Vercel served that
 * one as a STATIC file: on 2026-12-25 production still returned the copy built on
 * Dec 21, despite `revalidate = 3600`. A CDN header on a dynamic response is
 * honoured, so freshness no longer depends on the deploy.
 *
 * The max-age is SITEMAP_MAX_AGE_SECONDS. A failed read is a 503 that is never
 * cached, so a crawler keeps its last good copy.
 */
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  try {
    return new Response(sitemapXml(await sitemapEntries()), {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=0, s-maxage=21600, stale-while-revalidate=86400',
      },
    });
  } catch (err) {
    console.error('sitemap load error:', err);
    return new Response('Sitemap unavailable\n', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
