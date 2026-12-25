/**
 * The public pages must actually be cached, and a change must actually clear
 * them. Both failed silently before 2026-12-25: `revalidate = 60` read like
 * caching while every request rendered from scratch.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));

import { PAGE_REVALIDATE_SECONDS, SITEMAP_MAX_AGE_SECONDS, isPostSlug, refreshLedger, refreshPosts } from '../lib/public-cache';
import { sitemapXml } from '../lib/sitemap-xml';

const ROOT = join(__dirname, '..');
const src = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

beforeEach(() => revalidatePath.mockReset());

const CACHED = [
  'app/post/[slug]/page.tsx',
  'app/post/[slug]/opengraph-image.tsx',
  'app/post/[slug]/twitter-image.tsx',
  'app/ledger/[entryId]/page.tsx',
  'app/ledger/[entryId]/opengraph-image.tsx',
  'app/ledger/[entryId]/twitter-image.tsx',
  'app/ledger/[entryId]/vertical/route.tsx',
  'app/ledger/injury/[rowKey]/page.tsx',
];

describe('dynamic public routes are cached', () => {
  it.each(CACHED)('%s declares generateStaticParams and the shared lifetime', (p) => {
    // Without generateStaticParams, `revalidate` on a dynamic segment does nothing.
    expect(src(p)).toMatch(/export function generateStaticParams\(\)/);
    expect(src(p)).toContain(`export const revalidate = ${PAGE_REVALIDATE_SECONDS};`);
  });

  it('no other dynamic public route sets a revalidate it will not get', () => {
    for (const abs of walk(join(ROOT, 'app')).filter((f) => /\[/.test(f) && /\.tsx?$/.test(f))) {
      const s = readFileSync(abs, 'utf8');
      if (/export const revalidate/.test(s)) expect(s, abs).toMatch(/generateStaticParams/);
    }
  });

  it('a cached page prints no text that depends on when it was rendered', () => {
    expect(src('components/post/DeepDivePost.tsx')).not.toContain('formatDistanceToNow');
  });

  it('the sitemap is a CDN-cached route handler, not the metadata file', () => {
    expect(src('app/sitemap.xml/route.ts')).toContain(`s-maxage=${SITEMAP_MAX_AGE_SECONDS}`);
  });
});

describe('an outage is never cached as a 404', () => {
  it('a failed read throws, and only "not found" is null', () => {
    const fn = src('lib/mcp.ts').split('export async function getPostBySlug')[1].split('\n}')[0];
    expect(fn).toContain('throw err');
    for (const p of ['lib/ledger-card-row.ts', 'app/ledger/[entryId]/page.tsx', 'app/ledger/injury/[rowKey]/page.tsx']) {
      expect(src(p), p).not.toContain('.catch(() => null)');
    }
  });
});

describe('refresh on change', () => {
  it('clears the page and both card images of only the changed post', () => {
    refreshPosts(['a-b-2026-12-25']);
    expect(revalidatePath.mock.calls).toEqual([
      ['/post/a-b-2026-12-25'],
      ['/post/a-b-2026-12-25/opengraph-image'],
      ['/post/a-b-2026-12-25/twitter-image'],
    ]);
  });

  it('clears everything under /ledger', () => {
    refreshLedger();
    expect(revalidatePath).toHaveBeenCalledWith('/ledger', 'layout');
  });

  it('no route empties the whole post archive for one change', () => {
    for (const abs of walk(join(ROOT, 'app/api')).filter((f) => f.endsWith('.ts'))) {
      expect(readFileSync(abs, 'utf8'), abs).not.toContain("revalidatePath(");
    }
  });

  it.each(['../admin', 'a/b', '', 'A-b', 'a?x=1', 7, null])('refuses %j as a slug', (v) => {
    expect(isPostSlug(v)).toBe(false);
  });
});

describe('POST /api/revalidate', () => {
  const load = async () => (await import('../app/api/revalidate/route')).POST;
  const call = async (body: unknown, token?: string) => {
    const POST = await load();
    const req = new Request('https://x.test/api/revalidate', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
    });
    return POST(req as never);
  };

  it('fails closed with no secret configured', async () => {
    vi.stubEnv('MCP_AUTH_SECRET', '');
    expect((await call({ ledger: true }, '')).status).toBe(503);
    vi.unstubAllEnvs();
  });

  it('refuses a wrong or missing token, and clears nothing', async () => {
    vi.stubEnv('MCP_AUTH_SECRET', 'right');
    expect((await call({ ledger: true }, 'wrong')).status).toBe(401);
    expect((await call({ ledger: true })).status).toBe(401);
    expect(revalidatePath).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('clears what it is told to, and rejects a bad slug whole', async () => {
    vi.stubEnv('MCP_AUTH_SECRET', 'right');
    expect((await call({ slugs: ['ok-1', '../x'] }, 'right')).status).toBe(400);
    expect(revalidatePath).not.toHaveBeenCalled();
    expect((await call({ slugs: ['ok-1'] }, 'right')).status).toBe(200);
    expect(revalidatePath).toHaveBeenCalledTimes(3);
    vi.unstubAllEnvs();
  });
});

describe('sitemapXml', () => {
  it('writes escaped, dated entries', () => {
    const xml = sitemapXml([{ url: 'https://p.test/a?b&c', lastModified: new Date('2026-12-25T00:00:00Z'), changeFrequency: 'daily', priority: 0.8 }]);
    expect(xml).toContain('<loc>https://p.test/a?b&amp;c</loc><lastmod>2026-12-25T00:00:00.000Z</lastmod><changefreq>daily</changefreq><priority>0.8</priority>');
  });
});
