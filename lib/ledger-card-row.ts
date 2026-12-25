/**
 * Which stored row a ledger card image may draw, shared by the 1200×630 card
 * (app/ledger/[entryId]/opengraph-image.tsx) and the 9:16 Shorts card
 * (app/ledger/[entryId]/vertical/route.tsx) so both refuse the same rows.
 *
 * The latest PUBLISHED version, and only when its stored row_hash re-derives
 * with the twin (lib/ledger-row-hash.ts). A row that fails renders nothing: a
 * card with numbers the hash does not vouch for is worse than no card.
 */
import { getLedgerEntry } from './mcp';
import { isPublishedForecast, type LedgerForecast, type PublishedLedgerForecast } from './ledger-types';
import { ledgerRowHash } from './ledger-row-hash';

export const LEDGER_ENTRY_ID_RE = /^PT-\d{4}-\d{3,}$/;

/** Pure: the latest published version whose hash re-derives, else null. */
export function pickCardRow(versions: readonly LedgerForecast[]): PublishedLedgerForecast | null {
  const published = versions.filter(isPublishedForecast).sort((a, b) => a.version - b.version);
  const row = published[published.length - 1];
  if (!row) return null;
  let derived: string | null = null;
  try {
    derived = ledgerRowHash(row);
  } catch {
    derived = null;
  }
  if (derived !== row.row_hash) {
    console.error(`[Ledger] card refused for ${row.entry_id} v${row.version}: stored row_hash does not re-derive`);
    return null;
  }
  return row;
}

export async function loadCardRow(entryId: string): Promise<PublishedLedgerForecast | null> {
  if (!LEDGER_ENTRY_ID_RE.test(entryId)) return null;
  // getLedgerEntry is null for "not found" and throws on a failed read. Let it
  // throw: a 404 drawn from an outage would be cached as the card.
  const detail = await getLedgerEntry(entryId);
  return pickCardRow(detail?.versions ?? []);
}
