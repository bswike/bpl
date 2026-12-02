import { useEffect, useState } from 'react';

// Tables written by scripts/cfb-export.mjs into public/data/cfb.
const cache = new Map();

export function loadCfb(name) {
  if (!cache.has(name)) {
    const p = fetch(`/data/cfb/${name}.json`).then((r) => {
      if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
      return r.json();
    });
    p.catch(() => cache.delete(name));
    cache.set(name, p);
  }
  return cache.get(name);
}

/** Load several tables; falsy entries are skipped so callers can guard invalid ids. Returns { data: {name: rows} | null, error }. */
export function useCfb(...names) {
  const key = names.filter(Boolean).join('|');
  const [state, setState] = useState({ key: null, data: null, error: null });
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    const list = key.split('|');
    Promise.all(list.map(loadCfb))
      .then((rows) => live && setState({ key, data: Object.fromEntries(list.map((n, i) => [n, rows[i]])), error: null }))
      .catch((error) => live && setState({ key, data: null, error }));
    return () => { live = false; };
  }, [key]);
  if (!key) return { data: {}, error: null };
  return state.key === key ? state : { data: null, error: null };
}

export const isValidId = (n) => Number.isInteger(n) && n > 0;

// ---- formatting -------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-11-21" -> "Nov 21" (no Date parsing, so no time-zone shifts). */
export const fmtDate = (iso, withYear = false) => {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}${withYear ? `, ${y}` : ''}`;
};

export const rec = (w, l) => (w + l === 0 ? '–' : `${w}-${l}`);
export const pct = (x) => (x == null ? '' : (x * 100).toFixed(1));
export const signed = (x, digits = 1) => (x == null ? '' : `${x > 0 ? '+' : ''}${x.toFixed(digits)}`);
export const num = (x) => (x == null ? '' : String(x));
export const fixed = (x, digits = 1) => (x == null ? '' : x.toFixed(digits));

/**
 * Which way a pass rate leans against the FBS average: 'pass', 'run' or null (no clear lean).
 * Clear means at least 5 points from the average and more than twice the sampling error of a rate over n plays.
 * Fewer than minPlays plays never count.
 */
export function lean(rate, n, avg, minPlays = 10) {
  if (rate == null || avg == null || !(n >= minPlays)) return null;
  const gap = rate - avg;
  const noise = 2 * Math.sqrt((avg * (1 - avg)) / n);
  if (Math.abs(gap) < Math.max(0.05, noise)) return null;
  return gap > 0 ? 'pass' : 'run';
}

/** Sort key for a W-L split: win pct, then more wins; null (no games) sorts last. */
export const recKey = (w, l) => (w + l === 0 ? null : w / (w + l) + w * 1e-4);

export const CONFS = ['ACC', 'Big 12', 'Big Ten', 'SEC', 'Pac-12', 'Ind', 'American', 'C-USA', 'MAC', 'Mountain West', 'Sun Belt'];

/** Filter rows by ?set=power or ?conf=X. */
export function filterTeams(rows, params, teamsById) {
  const conf = params.get('conf');
  const set = params.get('set');
  return rows.filter((r) => {
    const t = teamsById ? teamsById.get(r.team_id) : r;
    if (conf) return t.conference === conf;
    if (set === 'power') return t.in_power_set;
    return true;
  });
}

// ---- shared constants -----------------------------------------------------------

export const CURRENT_SEASON = 2026;
export const FIRST_SEASON = 2004; // earliest season with history (cfb/pipeline/history.py)
export const BOX_SHARDS = 2000; // box/<game id % 2000>.json, see cfb/pipeline/boxscores.py
export const PLAYER_SHARDS = 1000; // players/<athlete id % 1000>.json, see cfb/pipeline/boxscores.py

export const PLAYER_CATS = [
  ['passing', 'Passing'],
  ['rushing', 'Rushing'],
  ['receiving', 'Receiving'],
  ['fumbles', 'Fumbles'],
  ['defensive', 'Defense'],
  ['interceptions', 'Interceptions'],
  ['kickReturns', 'Kick returns'],
  ['puntReturns', 'Punt returns'],
  ['kicking', 'Kicking'],
  ['punting', 'Punting'],
];

/**
 * A column description from the data files as the page shows it: without the note on how the value is stored
 * ("(0-1)"), since the page prints it as a percentage or in points.
 */
export const describeForPage = (text) => (text == null ? text : text.replace(/ \((?:0-1|-1 to 1)\)/g, ''));

/**
 * A team's AP poll history with the unranked stretches kept: { week, rank, label } for a ranked week and
 * { unranked: true, from, to } for a run of weeks out of the poll. rows: the team's rows of ap_polls.json (ranked
 * weeks only); weeks: every poll week of the season so far, in order. Empty for a team that was never ranked.
 */
export function pollTrail(rows, weeks) {
  const byWeek = new Map(rows.map((r) => [r.poll_week, r]));
  if (!byWeek.size) return [];
  const out = [];
  for (const week of weeks) {
    const r = byWeek.get(week);
    const last = out[out.length - 1];
    if (r) out.push({ week, rank: r.rank, label: r.label });
    else if (last?.unranked) last.to = week;
    else out.push({ unranked: true, from: week, to: week });
  }
  return out;
}

/** Poll weeks as the trail prints them: "Pre", "W5", "W4–12", "Pre–W3". Week 1 is the preseason poll. */
export function pollWeeks(from, to = from) {
  const one = (w) => (w === 1 ? 'Pre' : `W${w}`);
  return from === to ? one(from) : `${one(from)}–${from === 1 ? one(to) : to}`;
}

/**
 * The team the search box should jump to while the reader types or picks, or null to wait for Enter.
 * A name picked from the suggestion list jumps at once. Typed text jumps only when it is one team's whole name and no
 * other team's name starts with it: "Ohio" is also the start of "Ohio State", so it waits.
 */
export function jumpOnInput(teams, text, picked) {
  const q = text.trim().toLowerCase();
  if (!q) return null;
  const exact = teams.find((t) => t.team.toLowerCase() === q);
  if (!exact) return null;
  if (picked) return exact;
  return teams.some((t) => t !== exact && t.team.toLowerCase().startsWith(q)) ? null : exact;
}

export const teamHref = (id, season) => (season && season !== CURRENT_SEASON ? `/cfb/team/${id}?season=${season}` : `/cfb/team/${id}`);

/**
 * Deduplicate upcoming.json (which has one row per FBS team) into one entry per game, with the away team listed
 * first (or alphabetically for neutral-site games), sorted by kickoff time.
 */
export function groupUpcomingGames(upcoming, teamsById) {
  const byGame = new Map();
  for (const g of upcoming) {
    if (!byGame.has(g.game_id)) byGame.set(g.game_id, []);
    byGame.get(g.game_id).push(g);
  }
  const games = [];
  for (const rows of byGame.values()) {
    const awayRow = rows.find((r) => r.site === 'Away');
    const homeRow = rows.find((r) => r.site === 'Home');
    let aRow, bRow, neutral = false;
    if (awayRow || homeRow) {
      aRow = awayRow;
      bRow = homeRow;
    } else {
      neutral = true;
      const sorted = [...rows].sort((x, y) => x.team.localeCompare(y.team));
      aRow = sorted[0];
      bRow = sorted[1] || null;
    }
    const base = aRow || bRow;
    const aId = aRow ? aRow.team_id : base.opp_id;
    const aName = aRow ? aRow.team : (base.opp || 'TBD');
    const bId = bRow ? bRow.team_id : base.opp_id;
    const bName = bRow ? bRow.team : (base.opp || 'TBD');
    const aTeam = aId != null ? teamsById.get(aId) : null;
    const bTeam = bId != null ? teamsById.get(bId) : null;
    let spread = null;
    if (base.proj_spread != null) {
      if (base.proj_spread === 0) spread = 'PK';
      else if (base.proj_spread < 0) spread = `${base.team} ${base.proj_spread}`;
      else spread = `${base.opp} ${-base.proj_spread}`;
    }
    games.push({
      game_id: base.game_id,
      date: base.date,
      kickoff_utc: base.kickoff_utc || base.date,
      note: base.note,
      venue: base.venue,
      neutral,
      aId,
      aName,
      aTeam,
      bId,
      bName,
      bTeam,
      spread,
      bothFbs: Boolean(aTeam && bTeam),
    });
  }
  return games.sort((x, y) => x.kickoff_utc.localeCompare(y.kickoff_utc) || x.game_id - y.game_id);
}
