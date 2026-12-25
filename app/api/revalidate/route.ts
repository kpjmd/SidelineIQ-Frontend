import { createHash, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isPostSlug, refreshAllPosts, refreshLedger, refreshPosts } from '../../../lib/public-cache';

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

/**
 * Called by the MCP server after it writes a post or a ledger row. Authenticated
 * with MCP_AUTH_SECRET, which both services already hold. It can only clear
 * caches: it reads and writes no data.
 */
export async function POST(request: NextRequest) {
  const expected = process.env.MCP_AUTH_SECRET;
  // Fails closed: an unset secret must never open the route.
  if (!expected) return NextResponse.json({ error: 'Not configured' }, { status: 503 });
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!timingSafeEqual(digest(token), digest(expected))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { slugs?: unknown; ledger?: unknown; all_posts?: unknown } | null;
  const slugs = body?.slugs ?? [];
  if (!body || !Array.isArray(slugs) || slugs.length > 100 || !slugs.every(isPostSlug)) {
    return NextResponse.json({ error: 'slugs must be an array of at most 100 post slugs' }, { status: 400 });
  }

  refreshPosts(slugs);
  if (body.all_posts === true) refreshAllPosts();
  if (body.ledger === true) refreshLedger();
  return NextResponse.json({ refreshed: { slugs, all_posts: body.all_posts === true, ledger: body.ledger === true } });
}
