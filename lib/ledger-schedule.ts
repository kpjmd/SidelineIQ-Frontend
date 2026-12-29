/**
 * The team's regular-season games after an injury date, for the draft form's
 * warnings only. Source: nflverse games.csv, the same game universe agents
 * src/ledger/rules.ts resolves F4 against (`game_type = 'REG'`, games dated
 * strictly after `injury_date`; byes are not rows).
 *
 * Server side. Every way of not knowing (fetch failure, changed header, a team
 * or season the file does not have) returns null, and null shows no warning.
 */
import type { LedgerForecast } from './ledger-types';

export const NFLVERSE_GAMES_URL = 'https://github.com/nflverse/nfldata/raw/master/data/games.csv';

const TTL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8_000;

export interface ScheduledGame {
  season: number;
  game_type: string;
  gameday: string;
  away_team: string;
  home_team: string;
}

export interface ScheduleContext {
  team: string;
  season: number;
  /** Regular-season games dated strictly after injury_date, played or not. */
  remaining: number;
  /** The first of them, or null when none remain. */
  next_gameday: string | null;
  /** The next game is dated on or before injury_date + 28, F3's window. */
  next_within_28_days: boolean;
}

/** nflverse abbreviation → club name, as printed on a card or typed in the form. */
const CLUBS: Readonly<Record<string, string>> = {
  ARI: 'Arizona Cardinals', ATL: 'Atlanta Falcons', BAL: 'Baltimore Ravens', BUF: 'Buffalo Bills',
  CAR: 'Carolina Panthers', CHI: 'Chicago Bears', CIN: 'Cincinnati Bengals', CLE: 'Cleveland Browns',
  DAL: 'Dallas Cowboys', DEN: 'Denver Broncos', DET: 'Detroit Lions', GB: 'Green Bay Packers',
  HOU: 'Houston Texans', IND: 'Indianapolis Colts', JAX: 'Jacksonville Jaguars', KC: 'Kansas City Chiefs',
  LA: 'Los Angeles Rams', LAC: 'Los Angeles Chargers', LV: 'Las Vegas Raiders', MIA: 'Miami Dolphins',
  MIN: 'Minnesota Vikings', NE: 'New England Patriots', NO: 'New Orleans Saints', NYG: 'New York Giants',
  NYJ: 'New York Jets', PHI: 'Philadelphia Eagles', PIT: 'Pittsburgh Steelers', SEA: 'Seattle Seahawks',
  SF: 'San Francisco 49ers', TB: 'Tampa Bay Buccaneers', TEN: 'Tennessee Titans', WAS: 'Washington Commanders',
};
/** ESPN (the roster autofill) spells these two differently. */
const ESPN_ALIASES: Readonly<Record<string, string>> = { LAR: 'LA', WSH: 'WAS' };

/** Abbreviation, full club name or nickname → nflverse abbreviation; null when unrecognised. */
export function nflverseTeam(value: string | null | undefined): string | null {
  const v = (value ?? '').trim().toLowerCase();
  if (!v) return null;
  const upper = v.toUpperCase();
  const abbr = ESPN_ALIASES[upper] ?? upper;
  if (abbr in CLUBS) return abbr;
  const hit = Object.entries(CLUBS).find(([, name]) => {
    const n = name.toLowerCase();
    return n === v || n.split(' ').pop() === v;
  });
  return hit ? hit[0] : null;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (line[i + 1] === '"') cell += line[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      out.push(cell);
      cell = '';
    } else cell += c;
  }
  out.push(cell);
  return out;
}

/** null when a required column is missing or there are no rows. */
export function parseGamesCsv(text: string): ScheduledGame[] | null {
  const lines = text.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return null;
  const header = splitCsvLine(lines[0]);
  const [season, type, gameday, away, home] = ['season', 'game_type', 'gameday', 'away_team', 'home_team'].map((c) => header.indexOf(c));
  if ([season, type, gameday, away, home].some((i) => i < 0)) return null;
  return lines.slice(1).map((line) => {
    const r = splitCsvLine(line);
    return { season: Number(r[season]), game_type: r[type] ?? '', gameday: r[gameday] ?? '', away_team: r[away] ?? '', home_team: r[home] ?? '' };
  });
}

type Entry = Pick<LedgerForecast, 'team' | 'nflverse_team' | 'season' | 'injury_date'>;

export function scheduleContext(games: ScheduledGame[], entry: Entry): ScheduleContext | null {
  const team = nflverseTeam(entry.nflverse_team) ?? nflverseTeam(entry.team);
  const date = String(entry.injury_date ?? '').slice(0, 10);
  if (!team || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  // An NFL season carries the year it starts in: a January injury belongs to the year before.
  const season = entry.season ?? Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 3 ? 1 : 0);
  const teamGames = games.filter((g) => g.game_type === 'REG' && g.season === season && (g.away_team === team || g.home_team === team));
  if (teamGames.length === 0) return null;
  const after = teamGames.map((g) => g.gameday).filter((d) => d > date).sort();
  const next = after[0] ?? null;
  const within = next !== null && Date.parse(next) - Date.parse(date) <= 28 * 86_400_000;
  return { team, season, remaining: after.length, next_gameday: next, next_within_28_days: within };
}

let cache: { at: number; games: ScheduledGame[] } | null = null;

/** games.csv is over Next's 2 MB data-cache limit, so it is held in process. */
export async function loadSchedule(): Promise<ScheduledGame[] | null> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.games;
  try {
    const res = await fetch(process.env.NFLVERSE_GAMES_URL || NFLVERSE_GAMES_URL, {
      cache: 'no-store',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const games = parseGamesCsv(await res.text());
    if (!games) throw new Error('unrecognised games.csv');
    cache = { at: Date.now(), games };
    return games;
  } catch (err) {
    console.warn(`[Ledger] schedule unreadable, no schedule warnings: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

export async function scheduleContextFor(entry: Entry): Promise<ScheduleContext | null> {
  const games = await loadSchedule();
  return games ? scheduleContext(games, entry) : null;
}
