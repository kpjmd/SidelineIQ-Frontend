/**
 * How long public pages stay cached, and how a change clears them early.
 *
 * WHY: until 2026-12-25 every post page, ledger page and card image was rendered
 * again on EVERY request. `export const revalidate = 60` did nothing, because a
 * dynamic segment without `generateStaticParams` is never written to the ISR
 * cache. With ~977 posts and two images each, crawlers alone used ~3 of the
 * Hobby plan's 4 Active CPU hours.
 *
 * The lifetime has to be long. A crawler visits a different post each time, and
 * one post is seen about every 1-2 days, so a 60-second or 1-day window would
 * still render on nearly every visit. Freshness therefore comes from
 * `refreshPosts` / `refreshLedger`, not from the clock:
 *  - our own approve and ledger routes call them directly;
 *  - every other writer (the agents, correction scripts) goes through the MCP
 *    server, which calls POST /api/revalidate after a write.
 * The lifetimes below are the backstop if one of those calls is lost.
 *
 * Route segment config is read STATICALLY, so routes repeat these as literals;
 * tests/public-cache.test.ts pins them to these constants.
 */
import { revalidatePath } from 'next/cache';

/** Seven days: the longest a lost refresh can leave a corrected article stale. */
export const PAGE_REVALIDATE_SECONDS = 604800;
/** The sitemap: one poll cycle. Served from the CDN, see app/sitemap.xml/route.ts. */
export const SITEMAP_MAX_AGE_SECONDS = 21600;

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,300}$/;
export const isPostSlug = (value: unknown): value is string => typeof value === 'string' && SLUG_RE.test(value);

/** Every cached URL that draws one post. */
export const postPaths = (slug: string): string[] => [
  `/post/${slug}`,
  `/post/${slug}/opengraph-image`,
  `/post/${slug}/twitter-image`,
];

/**
 * Clear only the posts that changed. Never `revalidatePath('/post/[slug]', 'page')`
 * on an ordinary approval: that empties the whole archive, and the crawlers then
 * pay to render all of it again.
 */
export function refreshPosts(slugs: readonly string[]): void {
  for (const slug of slugs) for (const path of postPaths(slug)) revalidatePath(path);
}

/** Every post at once. Only for a purge. */
export function refreshAllPosts(): void {
  revalidatePath('/post', 'layout');
}

/** Every ledger page and card: one entry's change also moves the index and its injury page. */
export function refreshLedger(): void {
  revalidatePath('/ledger', 'layout');
}
