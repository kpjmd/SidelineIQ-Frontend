import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('../lib/mcp', () => ({ getLedgerEntry: vi.fn() }));

import { getLedgerEntry } from '../lib/mcp';
import { loadCardRow, pickCardRow } from '../lib/ledger-card-row';
import { ledgerRowHash } from '../lib/ledger-row-hash';
import type { LedgerForecast, PublishedLedgerForecast } from '../lib/ledger-types';
import hashFixture from './fixtures/ledger-hash-cases.json' with { type: 'json' };

function row(overrides: Partial<PublishedLedgerForecast> = {}): PublishedLedgerForecast {
  const input = hashFixture.cases[0].input as Record<string, unknown>;
  const base = { id: 'f1', status: 'published', ...input, confirmed_by: 'u', confirmed_at: '2026-10-06T18:04:05.123Z', ...overrides } as unknown as PublishedLedgerForecast;
  if (!overrides.row_hash) base.row_hash = ledgerRowHash(base);
  return base;
}

describe('pickCardRow (both ledger card images)', () => {
  it('draws the latest published version whose hash re-derives', () => {
    const v1 = row();
    const v2 = row({ version: 2, trigger: 'Placed on IR', f1_ir: 0.95 } as Partial<PublishedLedgerForecast>);
    expect(pickCardRow([v2, v1] as LedgerForecast[])?.version).toBe(2);
  });

  it('refuses a row whose stored hash does not re-derive', () => {
    const tampered = { ...row(), f4_point: 9 } as LedgerForecast;
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(pickCardRow([tampered])).toBeNull();
    expect(err).toHaveBeenCalledWith(expect.stringMatching(/card refused .* does not re-derive/));
    err.mockRestore();
  });

  it('refuses when nothing is published', () => {
    expect(pickCardRow([{ ...row(), status: 'draft' } as unknown as LedgerForecast])).toBeNull();
    expect(pickCardRow([])).toBeNull();
  });

  it('loadCardRow rejects a malformed id without reading', async () => {
    expect(await loadCardRow('../etc')).toBeNull();
    expect(getLedgerEntry).not.toHaveBeenCalled();
  });
});

describe('the 9:16 route', () => {
  const src = readFileSync(join(__dirname, '..', 'app/ledger/[entryId]/vertical/route.tsx'), 'utf8');
  it('uses the shared row selection, renders Tier 1 only, at 1080×1920', () => {
    expect(src).toContain("from '@/lib/ledger-card-row'");
    expect(src).toMatch(/row\.tier !== 1\) return new Response\('Not found', \{ status: 404 \}\)/);
    expect(src).toContain('width: 1080, height: 1920');
    expect(src).not.toContain('ledgerRowHash'); // never a second, drifting copy of the check
  });
  it('carries the disclaimer, credit, AI line and provenance from the card model', () => {
    for (const k of ['card.disclaimer', 'card.credit', 'card.aiDisclosure', 'card.provenance']) expect(src).toContain(k);
  });
});
