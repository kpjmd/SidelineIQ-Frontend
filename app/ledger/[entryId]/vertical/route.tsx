import { ImageResponse } from 'next/og';
import { loadCardRow } from '@/lib/ledger-card-row';
import { cardModelFor } from '@/lib/ledger-card';
import { BRAND_COLORS } from '@/lib/brand-visual';
import { brandFonts, OgMark, OgWordmark } from '@/lib/og-render';

/**
 * The 9:16 ledger card for YouTube Shorts (spec "Vertical video (9:16, 12–20 s)").
 * The 8-week review (agents docs/ledger-gate-review-2026-12-01.md) moved the
 * vertical channel up because X card impressions were flat. agents
 * `src/scripts/ledger-short.ts` wraps this PNG into the clip.
 *
 * Layout per the spec:
 * - top third is the hook, with the player and F4 in the largest type;
 * - the middle is the forecast block, same fields in the same order as the X card;
 * - the disclaimer is a lower third that stays on screen for the whole clip.
 * There is no film still, so mechanism and "what would move this" take the bottom.
 * The bottom ~240px and right edge are left clear of content because YouTube
 * draws its own title and controls there.
 *
 * Shares row selection with the X card (lib/ledger-card-row.ts): latest
 * published version, hash re-derived, else 404. Tier 1 only, because a Tier 2
 * entry is ledger-only and has no card anywhere; promoting it is a v2 at tier 1.
 */
export const revalidate = 604800;

// Without this the route is never cached at all, whatever `revalidate` says. An
// empty list means "render on first visit, then keep". See lib/public-cache.ts.
export function generateStaticParams() {
  return [];
}

const SIZE = { width: 1080, height: 1920 } as const;

export async function GET(_req: Request, { params }: { params: Promise<{ entryId: string }> }) {
  const { entryId } = await params;
  const row = await loadCardRow(entryId);
  if (!row || row.tier !== 1) return new Response('Not found', { status: 404 });

  const card = cardModelFor(row);
  const fonts = await brandFonts();
  const f4 = card.tiles.find((t) => t.field === 'F4')!;
  const others = card.tiles.filter((t) => t.field !== 'F4');

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          background: BRAND_COLORS.navy,
          color: BRAND_COLORS.bone,
          fontFamily: 'Archivo',
          padding: '72px 64px 240px',
          borderTop: `18px solid ${card.tier.fill}`,
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 64, height: 64, borderRadius: 32, background: BRAND_COLORS.panel }}>
            <OgMark size={44} />
          </div>
          <OgWordmark name="ParatrOs" fontSize={36} />
          <div style={{ display: 'flex', marginLeft: 'auto', fontFamily: 'IBM Plex Mono', fontSize: 24, letterSpacing: 2.4, background: card.tier.fill, color: card.tier.ink, borderRadius: 2, padding: '10px 16px' }}>
            {card.tier.label}
          </div>
        </div>
        <div style={{ display: 'flex', fontFamily: 'IBM Plex Mono', fontSize: 24, letterSpacing: 3, color: BRAND_COLORS.mutedLabel, marginTop: 14 }}>PROGNOSIS LEDGER</div>

        {/* Hook: player and F4 */}
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 44 }}>
          <div style={{ display: 'flex', fontSize: 92, fontWeight: 700, letterSpacing: -2, lineHeight: 1.02 }}>{row.player}</div>
          <div style={{ display: 'flex', fontSize: 40, fontWeight: 500, color: BRAND_COLORS.bodySecondary, marginTop: 10 }}>
            {row.position} · {row.team}
          </div>
          <div style={{ display: 'flex', fontSize: 32, color: BRAND_COLORS.bodySecondary, marginTop: 10 }}>{card.reported}</div>
          {card.revision ? <div style={{ display: 'flex', fontSize: 30, color: BRAND_COLORS.alertAmber, marginTop: 8 }}>{card.revision}</div> : null}
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            marginTop: 36,
            background: BRAND_COLORS.panel,
            border: `2px solid ${card.tier.fill}`,
            borderRadius: 6,
            padding: '28px 36px',
          }}
        >
          <div style={{ display: 'flex', fontFamily: 'IBM Plex Mono', fontSize: 26, letterSpacing: 2.4, color: BRAND_COLORS.mutedLabel }}>
            {f4.field} · {f4.label.toUpperCase()}
          </div>
          <div style={{ display: 'flex', fontSize: 168, fontWeight: 700, letterSpacing: -4, lineHeight: 1 }}>{f4.value}</div>
          <div style={{ display: 'flex', fontSize: 24, fontFamily: 'IBM Plex Mono', color: BRAND_COLORS.mutedLabel }}>point (80% interval), games</div>
        </div>

        {/* Forecast block: the other four fields, in card order */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginTop: 16 }}>
          {others.map((t) => (
            <div
              key={t.field}
              style={{
                display: 'flex',
                flexDirection: 'column',
                width: 468,
                background: BRAND_COLORS.inset,
                border: `1px solid ${BRAND_COLORS.cardBorder}`,
                borderRadius: 4,
                padding: '18px 22px',
              }}
            >
              <div style={{ display: 'flex', fontFamily: 'IBM Plex Mono', fontSize: 21, letterSpacing: 1.8, color: BRAND_COLORS.mutedLabel }}>
                {t.field} · {t.label.toUpperCase()}
              </div>
              <div style={{ display: 'flex', fontSize: 72, fontWeight: 700, letterSpacing: -1.5, lineHeight: 1.05, marginTop: 4 }}>{t.value}</div>
            </div>
          ))}
        </div>

        {/* Mechanism + what would move this */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 24 }}>
          <div style={{ display: 'flex', fontSize: 28, lineHeight: 1.3, color: BRAND_COLORS.bodyInk }}>{card.mechanism}</div>
          <div style={{ display: 'flex', fontSize: 28, lineHeight: 1.3, color: BRAND_COLORS.bodySecondary }}>{card.whatMovesThis}</div>
        </div>

        {/* Lower third: credit, provenance, disclaimer — on screen for the whole clip */}
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 'auto', borderTop: `1px solid ${BRAND_COLORS.cardBorder}`, paddingTop: 18, gap: 10 }}>
          <div style={{ display: 'flex', whiteSpace: 'nowrap', fontFamily: 'IBM Plex Mono', fontSize: 28, letterSpacing: 1.4, color: BRAND_COLORS.monoMeta }}>
            {card.provenance}
          </div>
          <div style={{ display: 'flex', fontSize: 30, fontWeight: 700 }}>{card.credit}</div>
          <div style={{ display: 'flex', fontSize: 20, lineHeight: 1.3, color: BRAND_COLORS.mutedLabel }}>
            {card.publisher} · {card.aiDisclosure}
          </div>
          <div style={{ display: 'flex', fontSize: 21, lineHeight: 1.35, color: BRAND_COLORS.mutedLabel }}>{card.disclaimer}</div>
        </div>
      </div>
    ),
    { ...SIZE, fonts },
  );
}
