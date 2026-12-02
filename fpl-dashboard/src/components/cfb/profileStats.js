import { describeForPage, fixed, num, pct, signed } from './data.js';

// The stat profile on team pages (Profile.jsx): which numbers are charted, how they are worded and which end is better.
//
// A group is drawn as blocks of stats, each block all quality or all style:
// good: 'high' | 'low' is the better end for an OFFENSE; a side marked flip (a defense table, whose numbers are what
// opponents did) turns it around. good: null is a matter of style, with no better end.
// n: the column holding the sample size, where a small one should be greyed.
// from: the stat lives in another pair of tables (`${from}_offense` / `${from}_defense`) than the group's own.

const stat = (key, label, fmt, good, title, n, from) => ({ key, label, fmt, good, title, n, from, id: from ? `${from}.${key}` : key });
const epa = (x) => signed(x, 2);
const points = (x) => signed(x * 100);
const two = (x) => fixed(x, 2);

const OFF_DEF = (table) => [
  { id: 'off', label: 'Offense', table: `${table}_offense` },
  { id: 'def', label: 'Defense', table: `${table}_defense`, flip: true },
];

const SUCCESS = 'the play gained 50% of the yards to go on 1st down, 70% on 2nd, all of them on 3rd or 4th, or scored';
const DOWNS = [
  ['d1_10', '1st & 10', '1st down with 10 to go'],
  ['d2_short', '2nd & 1-3', '2nd down with 1-3 to go'],
  ['d2_mid', '2nd & 4-6', '2nd down with 4-6 to go'],
  ['d2_long', '2nd & 7+', '2nd down with 7 or more to go'],
  ['d3_short', '3rd & 1-2', '3rd down with 1-2 to go'],
  ['d3_mid', '3rd & 3-6', '3rd down with 3-6 to go'],
  ['d3_long', '3rd & 7+', '3rd down with 7 or more to go'],
];
/** Success rate in each down-and-distance spot for one kind of play ('run' or 'pass'), from the downs tables. */
const byDown = (kind, plays) => DOWNS.map(([k, label, what]) => stat(`${k}_${kind}_succ_pct`, label, pct, 'high', `Success rate of ${plays} on ${what}`, `${k}_${kind}_plays`, 'downs'));

export const PROFILE = [
  {
    id: 'control', title: 'Game control', link: '/cfb/control', row: 1,
    sides: [{ id: 'team', table: 'teams' }],
    blocks: [{ stats: [
      stat('lead_pct', 'Lead%', pct, 'high', 'Share of regulation time leading'),
      stat('trail_pct', 'Trail%', pct, 'low', 'Share of regulation time trailing'),
      stat('avg_lead', 'Avg lead', signed, 'high', 'Scoring margin averaged over every second of regulation, per game'),
      stat('ng_margin_pg', 'NG margin', signed, 'high', 'Margin per game with garbage time removed'),
    ] }],
  },
  {
    id: 'downs', title: 'All plays', link: '/cfb/downs', row: 1,
    sides: OFF_DEF('downs'),
    blocks: [{ stats: [
      stat('succ_pct', 'Success%', pct, 'high', `Success rate on runs and pass plays: ${SUCCESS}`),
      stat('epa', 'EPA/play', epa, 'high', 'Expected points added per play, sacks included'),
      stat('d3_conv_pct', '3rd-down conv%', pct, 'high', 'Third-down conversion rate: the play gained the yards to go or scored', 'd3_plays'),
      stat('d4_conv_pct', '4th-down conv%', pct, 'high', 'Fourth-down conversion rate on the ones the offense went for', 'd4_plays'),
    ] }],
  },
  {
    id: 'tendencies', title: 'Run/pass tendencies', sub: 'neutral situations', link: '/cfb/tendencies', row: 3,
    sides: [{ id: 'off', table: 'tendencies_neutral' }],
    blocks: [{ stats: [
      stat('pass_oe', 'Pass+/-', points, null, 'Pass rate above or below what FBS offenses do on the same downs and distances, in points'),
      stat('d1_10_pass_pct', '1st & 10 pass%', pct, null, 'Pass rate on 1st down with 10 to go', 'd1_10_plays'),
      stat('d2_short_pass_pct', '2nd & 1-3 pass%', pct, null, 'Pass rate on 2nd down with 1-3 to go', 'd2_short_plays'),
      stat('d2_mid_pass_pct', '2nd & 4-6 pass%', pct, null, 'Pass rate on 2nd down with 4-6 to go', 'd2_mid_plays'),
      stat('d2_long_pass_pct', '2nd & 7+ pass%', pct, null, 'Pass rate on 2nd down with 7 or more to go', 'd2_long_plays'),
      stat('d3_short_pass_pct', '3rd & 1-2 pass%', pct, null, 'Pass rate on 3rd down with 1-2 to go', 'd3_short_plays'),
      stat('d3_mid_pass_pct', '3rd & 3-6 pass%', pct, null, 'Pass rate on 3rd down with 3-6 to go', 'd3_mid_plays'),
      stat('d3_long_pass_pct', '3rd & 7+ pass%', pct, null, 'Pass rate on 3rd down with 7 or more to go. Scrambles count as runs.', 'd3_long_plays'),
      stat('d4_go_pct', '4th-down go%', pct, null, 'Share of 4th downs they went for instead of punting or kicking a field goal', 'd4_n'),
      stat('gun_share', 'Shotgun share', pct, null, 'Share of plays the stat crew tagged Shotgun'),
    ] }],
  },
  {
    id: 'passing', title: 'Passing', link: '/cfb/passing', row: 2,
    sides: OFF_DEF('passing'),
    blocks: [{ stats: [
      stat('epa', 'EPA/att', epa, 'high', 'Expected points added per pass attempt (sacks and scrambles not included)'),
      stat('cmp_pct', 'Cmp%', pct, 'high', 'Completion rate'),
      stat('ypa', 'Yds/att', fixed, 'high', 'Passing yards per attempt'),
      stat('cmp_oe', 'Cmp+/-', points, 'high', 'Completion % above or below what an average FBS passer completes on throws of the same depth'),
      stat('yac', 'YAC', fixed, 'high', 'Yards after the catch per completion'),
      stat('behind_epa', 'Behind line EPA', epa, 'high', 'EPA per attempt on throws at or behind the line of scrimmage', 'behind_att'),
      stat('short_epa', '1-9 yds EPA', epa, 'high', 'EPA per attempt on throws 1-9 yards past the line', 'short_att'),
      stat('mid_epa', '10-19 yds EPA', epa, 'high', 'EPA per attempt on throws 10-19 yards past the line', 'mid_att'),
      stat('deep_epa', '20+ yds EPA', epa, 'high', 'EPA per attempt on throws 20 or more yards past the line', 'deep_att'),
    ] }, { title: 'Success% on pass plays, sacks included', stats: [
      stat('pass_succ_pct', 'All downs', pct, 'high', `Success rate of pass plays (attempts and sacks): ${SUCCESS}`, 'pass_plays', 'downs'),
      ...byDown('pass', 'pass plays'),
    ] }, { stats: [
      stat('adot', 'aDOT', fixed, null, 'Average depth of target: air yards per attempt'),
      stat('air_share', 'Air%', pct, null, 'Share of passing yards gained in the air, before the catch'),
      stat('behind_share', 'Behind line share', pct, null, 'Share of throws at or behind the line of scrimmage'),
      stat('deep_share', '20+ yds share', pct, null, 'Share of throws 20 or more yards past the line'),
    ] }],
  },
  {
    id: 'rushing', title: 'Rushing', link: '/cfb/rushing', row: 2,
    sides: OFF_DEF('rushing'),
    blocks: [{ stats: [
      stat('epa', 'EPA/carry', epa, 'high', 'Expected points added per run'),
      stat('ypc', 'Yds/carry', fixed, 'high', 'Yards per carry (sacks and kneel-downs are not runs)'),
      stat('succ_pct', 'Success%', pct, 'high', 'Runs that gained 50% of the yards to go on 1st down, 70% on 2nd, all of them on 3rd or 4th, or scored'),
      stat('stuff_pct', 'Stuff%', pct, 'low', 'Share of runs stopped for no gain or a loss'),
      stat('opp_pct', '4+ yds%', pct, 'high', 'Share of runs that gained 4 or more yards'),
      stat('expl_pct', '10+ yds%', pct, 'high', 'Share of runs that gained 10 or more yards'),
      stat('line_ypc', 'Line yds', two, 'high', 'Line yards per carry: the part of each run credited to the blocking'),
      stat('hilite_ypo', 'Highlight yds', two, 'high', 'Highlight yards per run of 4 or more: what the runner added past the blocking'),
      stat('short_conv_pct', 'Short-yardage conv%', pct, 'high', 'Share converted on 3rd or 4th down with 2 or fewer to go, or goal to go from the 2 or closer', 'short_att'),
      stat('back_epa', 'Non-QB EPA/carry', epa, 'high', 'EPA per run by everyone except quarterbacks', 'back_att'),
      stat('qb_epa', 'QB EPA/carry', epa, 'high', 'EPA per quarterback run (scrambles and designed runs together)', 'qb_att'),
    ] }, { title: 'Success% on runs', stats: byDown('run', 'runs') }, { stats: [
      stat('qb_share', 'QB run share', pct, null, 'Share of runs carried by quarterbacks'),
    ] }],
  },
];

// Signals (the Signals page's numbers, signals.json): one team per side, offense only. Their tooltips are the column
// descriptions in the data file, where the Signals page reads them too (see `described`), so none are written here.
const sig = (key, label, fmt, good, n) => stat(key, label, fmt, good, undefined, n);
const whole = (x) => signed(x, 0);
const rate = (x) => fixed(x * 100);
const ONE_TEAM = [{ id: 'team', table: 'signals' }];

export const SIGNALS = [
  {
    id: 'luck', title: 'Record against play', link: '/cfb/signals', row: 1, sides: ONE_TEAM,
    blocks: [{ stats: [
      sig('played_like', 'Played like', fixed, 'high'),
      sig('wins_vs_par', 'Wins vs par', signed, 'high'),
    ] }, { stats: [
      sig('luck', 'Luck', signed, null),
      sig('gti', 'Garbage time', signed, null),
      sig('early_edge', 'Early edge', signed, null),
      sig('swing_net', 'Net 10+ swings', whole, null),
      sig('fpi_minus_sor', 'FPI−SOR rank', whole, null),
      sig('expired_ranked_wins', 'Expired wins', num, null),
    ] }],
  },
  {
    id: 'calls', title: 'Play-calling', link: '/cfb/signals?view=calls', row: 1, sides: ONE_TEAM,
    blocks: [{ stats: [
      sig('first_down_leak', '1st-down leak', rate, 'low'),
      sig('short_pass_tax', 'Short-yd pass tax', rate, 'low', 'short_n'),
    ] }, { stats: [
      sig('d4_short_go_pct', '4th & 1-2 go%', pct, null, 'd4_short_n'),
      sig('third_down_luck', '3rd-down luck', points, null),
      sig('boom', 'Boom', epa, null),
    ] }],
  },
  {
    id: 'throws', title: 'Passing: where against how well', link: '/cfb/signals?view=pass', row: 2, sides: ONE_TEAM,
    blocks: [{ stats: [
      sig('pass_mix', 'Mix', epa, 'high'),
      sig('pass_exec', 'Execution', epa, 'high'),
      sig('behind_cost', 'Behind-line cost', two, 'low'),
      sig('deep_cmp_padded', 'Deep cmp%, padded', pct, 'high'),
    ] }, { stats: [
      sig('deep_epa_share', 'Deep share of EPA', pct, null),
    ] }],
  },
  {
    id: 'runs', title: 'Rushing: the line or the runner', link: '/cfb/signals?view=run', row: 2, sides: ONE_TEAM,
    blocks: [{ stats: [
      sig('qb_carry_value', 'QB runs add', epa, 'high'),
      sig('back_carry_value', 'Other runs add', epa, 'high'),
    ] }, { stats: [
      sig('runner_minus_line', 'Runner−line', epa, null),
    ] }],
  },
];

/** A group with each stat's tooltip taken from columns (key -> description), as the Signals page takes them. */
export const described = (g, columns) => ({
  ...g,
  blocks: g.blocks.map((b) => ({ ...b, stats: b.stats.map((s) => ({ ...s, title: describeForPage(columns[s.key]) ?? s.title })) })),
});

// ---- which team each side of a group shows -------------------------------------------------------------
// A side becomes drawable once it has a team: { id, name, color }. On a team page every side shows that team; in a
// matchup the offense side shows the team with the ball and the defense side the team trying to stop it.

/** The team-page profile: every side of the group shows the same team. */
export const forTeam = (g, team) => ({ ...g, sides: g.sides.map((side) => ({ ...side, team })) });

/** A two-sided group as a matchup: `off`'s offense beside `def`'s defense. */
export const versus = (g, off, def) => ({
  ...g,
  sides: [
    { ...g.sides.find((side) => side.id === 'off'), label: `${off.name} offense`, team: off },
    { ...g.sides.find((side) => side.id === 'def'), label: `${def.name} defense`, team: def },
  ],
});

/** A one-sided group shown for two teams side by side. */
export const sideBySide = (g, a, b) => ({
  ...g,
  sides: [{ ...g.sides[0], id: 'a', label: a.name, team: a }, { ...g.sides[0], id: 'b', label: b.name, team: b }],
});

/** The table a stat is read from on one side of a group. */
export const tableFor = (side, s) => (s.from ? `${s.from}_${side.flip ? 'defense' : 'offense'}` : side.table);

/** The tables the profile and the signals need beyond teams.json, which a team page has already loaded. */
export const PROFILE_TABLES = [...new Set([...PROFILE, ...SIGNALS].flatMap((g) => g.sides.flatMap((side) => g.blocks.flatMap((b) => b.stats.map((s) => tableFor(side, s))))))]
  .filter((t) => t !== 'teams');

/**
 * Pack every table in PROFILE_TABLES into one compact object containing only the columns Profile/Matchup chart
 * (plus signal tooltips). Written to public/data/cfb/profile.json by scripts/cfb-export.mjs so team and matchup
 * pages make 1 request instead of 8.
 */
export function buildProfileBundle(tables) {
  const fieldsByTable = new Map();
  const add = (table, field) => {
    if (!field || table === 'teams') return;
    if (!fieldsByTable.has(table)) fieldsByTable.set(table, new Set(['team_id', 'team']));
    fieldsByTable.get(table).add(field);
  };
  for (const g of [...PROFILE, ...SIGNALS]) {
    for (const side of g.sides) {
      for (const b of g.blocks) {
        for (const s of b.stats) {
          const table = tableFor(side, s);
          add(table, s.key);
          if (s.n) add(table, s.n);
        }
      }
    }
  }
  const pick = (row, keys) => {
    const out = {};
    for (const k of keys) if (row[k] !== undefined) out[k] = row[k];
    return out;
  };
  const bundle = {};
  for (const [table, keys] of fieldsByTable) {
    const src = tables[table];
    if (table === 'signals') {
      const cols = {};
      for (const k of keys) if (src.columns?.[k] != null) cols[k] = src.columns[k];
      bundle.signals = { columns: cols, teams: src.teams.map((r) => pick(r, keys)) };
    } else {
      bundle[table] = src.map((r) => pick(r, keys));
    }
  }
  return bundle;
}

/** A table's rows: most tables are a plain list, signals.json keeps its rows under `teams`. */
export const rowsOf = (table) => (Array.isArray(table) ? table : table.teams);

/** Which end of a stat is better on this side: 'high' or 'low'. A style stat has none and reads low to high. */
export const betterEnd = (s, side) => (s.good == null ? 'high' : side.flip ? (s.good === 'high' ? 'low' : 'high') : s.good);

/** Rank of v among values, 1 = best (better: 'high' or 'low'). Ties share a rank; missing values are not ranked. */
export function standing(values, v, better = 'high') {
  if (v == null) return null;
  let ahead = 0;
  let of = 0;
  for (const x of values) {
    if (x == null) continue;
    of += 1;
    if (better === 'high' ? x > v : x < v) ahead += 1;
  }
  return { rank: ahead + 1, of };
}

/**
 * One stat across every team: where each team sits on a 0-1 line (1 = the better end, or the high end for a style
 * stat), its rank and its formatted value, plus where the median team sits.
 */
export function series(rows, s, side, thinBelow = 10) {
  const better = betterEnd(s, side);
  const have = rows.filter((r) => r[s.key] != null);
  const values = have.map((r) => r[s.key]);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const at = (v) => {
    const f = hi > lo ? (v - lo) / (hi - lo) : 0.5;
    return better === 'low' ? 1 - f : f;
  };
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const points = have
    .map((r) => ({
      id: r.team_id, team: r.team, f: at(r[s.key]), text: s.fmt(r[s.key]),
      rank: standing(values, r[s.key], better).rank, thin: s.n ? r[s.n] < thinBelow : false, n: s.n ? r[s.n] : null,
    }))
    .sort((a, b) => a.f - b.f);
  return { points, byId: new Map(points.map((p) => [p.id, p])), median: sorted.length ? at(median) : null, of: values.length, better };
}

/**
 * A team's colour for its marker, as '#rrggbb': the feed's colour, darkened until it stands 3:1 against white
 * (gold, sky blue and bright orange would otherwise fade into the page). Falls back to the site's navy.
 */
export function markColor(hex, fallback = '#0b2545') {
  if (!/^[0-9a-f]{6}$/i.test(hex || '')) return fallback;
  let rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const luminance = (c) => {
    const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  while (1.05 / (luminance(rgb) + 0.05) < 3) rgb = rgb.map((v) => v * 0.94);
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}
