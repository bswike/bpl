import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { PROFILE, PROFILE_TABLES, SIGNALS, betterEnd, buildProfileBundle, described, forTeam, markColor, rowsOf, series, sideBySide, standing, tableFor, versus } from '../profileStats.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../../../public/data/cfb/${name}.json`, import.meta.url), 'utf8'));
const contrastWithWhite = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
};

describe('standing', () => {
  it('ranks 1 as best in either direction', () => {
    const v = [5, 3, 9, 1];
    expect(standing(v, 9, 'high')).toEqual({ rank: 1, of: 4 });
    expect(standing(v, 1, 'high')).toEqual({ rank: 4, of: 4 });
    expect(standing(v, 1, 'low')).toEqual({ rank: 1, of: 4 });
    expect(standing(v, 5, 'low')).toEqual({ rank: 3, of: 4 });
  });
  it('gives ties the same rank and skips missing values', () => {
    const v = [7, 7, null, 4, undefined, 2];
    expect(standing(v, 7, 'high')).toEqual({ rank: 1, of: 4 });
    expect(standing(v, 4, 'high')).toEqual({ rank: 3, of: 4 });
    expect(standing(v, null, 'high')).toBe(null);
  });
});

describe('betterEnd', () => {
  it('flips for a defense and treats style stats as low to high', () => {
    expect(betterEnd({ good: 'high' }, {})).toBe('high');
    expect(betterEnd({ good: 'high' }, { flip: true })).toBe('low');
    expect(betterEnd({ good: 'low' }, { flip: true })).toBe('high');
    expect(betterEnd({ good: null }, { flip: true })).toBe('high');
  });
});

describe('series', () => {
  const rows = [
    { team_id: 1, team: 'A', x: 10, n: 50 },
    { team_id: 2, team: 'B', x: 20, n: 4 },
    { team_id: 3, team: 'C', x: 40, n: 50 },
    { team_id: 4, team: 'D', x: null, n: 0 },
  ];
  const s = { key: 'x', fmt: (v) => String(v), good: 'high', n: 'n' };
  it('puts the better end on the right and leaves out teams with no value', () => {
    const off = series(rows, s, {});
    expect(off.of).toBe(3);
    expect(off.byId.get(3)).toMatchObject({ f: 1, rank: 1, text: '40', thin: false });
    expect(off.byId.get(1)).toMatchObject({ f: 0, rank: 3 });
    expect(off.byId.has(4)).toBe(false);
    expect(off.byId.get(2).thin).toBe(true);
    expect(off.median).toBeCloseTo(1 / 3); // the median value, 20, a third of the way from 10 to 40
    expect(off.points.map((p) => p.f)).toEqual([...off.points.map((p) => p.f)].sort((a, b) => a - b));
  });
  it('mirrors the line for a defense, where less is better', () => {
    const def = series(rows, s, { flip: true });
    expect(def.byId.get(1)).toMatchObject({ f: 1, rank: 1 });
    expect(def.byId.get(3)).toMatchObject({ f: 0, rank: 3 });
    expect(def.median).toBeCloseTo(2 / 3);
  });
  it('centres everyone when every team has the same value', () => {
    const flat = series(rows.slice(0, 2).map((r) => ({ ...r, x: 5 })), s, {});
    expect(flat.points.every((p) => p.f === 0.5 && p.rank === 1)).toBe(true);
  });
});

describe('which team each side shows', () => {
  const A = { id: 61, name: 'Georgia', color: '#ba0c2f' };
  const B = { id: 251, name: 'Texas', color: '#af5c37' };
  const group = (id) => PROFILE.find((g) => g.id === id);
  const stats = (g) => g.blocks.flatMap((b) => b.stats);

  it('shows one team on every side of a team page group', () => {
    const g = forTeam(group('passing'), A);
    expect(g.sides.map((side) => [side.label, side.team.name])).toEqual([['Offense', 'Georgia'], ['Defense', 'Georgia']]);
  });
  it('sets the offense of one team beside the defense of the other', () => {
    const g = versus(group('rushing'), A, B);
    expect(g.sides.map((side) => [side.label, side.team.id, side.table, !!side.flip])).toEqual([
      ['Georgia offense', 61, 'rushing_offense', false],
      ['Texas defense', 251, 'rushing_defense', true],
    ]);
    // the success-by-down rows follow: Georgia's from the offense table, Texas's from the defense table
    const s = stats(g).find((x) => x.key === 'd3_long_run_succ_pct');
    expect(g.sides.map((side) => tableFor(side, s))).toEqual(['downs_offense', 'downs_defense']);
    expect(g.sides.map((side) => betterEnd(s, side))).toEqual(['high', 'low']);
  });
  it('shows a one-sided group for both teams with the same table and direction', () => {
    const g = sideBySide(group('control'), A, B);
    expect(g.sides.map((side) => [side.id, side.label, side.team.id, side.table])).toEqual([['a', 'Georgia', 61, 'teams'], ['b', 'Texas', 251, 'teams']]);
    const trail = stats(g).find((x) => x.key === 'trail_pct');
    expect(g.sides.map((side) => betterEnd(trail, side))).toEqual(['low', 'low']);
  });
  it('leaves the shared stat list untouched', () => {
    const before = JSON.stringify(PROFILE.map((g) => g.sides));
    versus(group('passing'), A, B); sideBySide(group('tendencies'), A, B); forTeam(group('downs'), B);
    expect(JSON.stringify(PROFILE.map((g) => g.sides))).toBe(before);
  });
});

describe('markColor', () => {
  it('keeps a colour that already shows on white', () => {
    expect(markColor('ba0c2f')).toBe('#ba0c2f');
    expect(markColor('000000')).toBe('#000000');
  });
  it('darkens pale colours until they stand 3:1 against white', () => {
    for (const hex of ['ffc72c', '7bafd4', 'ff8200', 'ffffff', 'ceb888']) {
      const out = markColor(hex);
      expect(out).toMatch(/^#[0-9a-f]{6}$/);
      expect(contrastWithWhite(out)).toBeGreaterThanOrEqual(3);
      expect(contrastWithWhite(out)).toBeLessThan(3.6); // darkened no further than needed
    }
  });
  it('falls back to navy for a missing or malformed colour', () => {
    expect(markColor(undefined)).toBe('#0b2545');
    expect(markColor('red')).toBe('#0b2545');
  });
});

describe('profile against the data', () => {
  const tables = Object.fromEntries(['teams', ...PROFILE_TABLES].map((t) => [t, read(t)]));
  const ids = tables.teams.map((t) => t.team_id).sort();

  it('charts only columns that exist, for every FBS team', () => {
    for (const g of [...PROFILE, ...SIGNALS]) {
      const stats = g.blocks.flatMap((b) => b.stats);
      expect(new Set(stats.map((s) => s.id)).size, `${g.id}: stat ids are unique`).toBe(stats.length);
      for (const b of g.blocks) expect(b.stats.every((s) => s.good) || b.stats.every((s) => !s.good), `${g.id}: a block is all quality or all style`).toBe(true);
      for (const side of g.sides) {
        for (const s of stats) {
          const table = tableFor(side, s);
          const rows = rowsOf(tables[table]);
          expect(rows.map((r) => r.team_id).sort(), table).toEqual(ids);
          expect(rows.some((r) => typeof r[s.key] === 'number'), `${table}.${s.key}`).toBe(true);
          if (s.n) expect(rows.every((r) => Number.isInteger(r[s.n])), `${table}.${s.n}`).toBe(true);
          const ser = series(rows, s, side);
          expect(ser.points.every((p) => p.f >= 0 && p.f <= 1 && p.rank >= 1 && p.rank <= ser.of), `${table}.${s.key}`).toBe(true);
          expect(ser.points.some((p) => p.rank === 1), `${table}.${s.key}`).toBe(true);
        }
      }
    }
  });
  it('reads the success-by-down stats from the downs tables on both sides', () => {
    const passing = PROFILE.find((g) => g.id === 'passing');
    const s = passing.blocks.flatMap((b) => b.stats).find((x) => x.key === 'd3_long_pass_succ_pct');
    expect(passing.sides.map((side) => tableFor(side, s))).toEqual(['downs_offense', 'downs_defense']);
    expect(PROFILE_TABLES).toEqual(expect.arrayContaining(['downs_offense', 'downs_defense', 'passing_defense', 'tendencies_neutral']));
    expect(PROFILE_TABLES).not.toContain('teams');
  });
  it('agrees with the list pages on which end is first', () => {
    const find = (group, key) => PROFILE.find((g) => g.id === group).blocks.flatMap((b) => b.stats).find((s) => s.key === key);
    const rank = (table, key, side, team) => series(tables[table], find(table.split('_')[0], key), side).byId.get(team).rank;
    const best = (table, key, pick) => tables[table].reduce((a, b) => (pick(b[key], a[key]) ? b : a)).team_id;
    // offense: most EPA per pass is first; defense: least allowed is first
    expect(rank('passing_offense', 'epa', {}, best('passing_offense', 'epa', (x, y) => x > y))).toBe(1);
    expect(rank('passing_defense', 'epa', { flip: true }, best('passing_defense', 'epa', (x, y) => x < y))).toBe(1);
    // stuff rate: an offense wants few, a defense wants many
    expect(rank('rushing_offense', 'stuff_pct', {}, best('rushing_offense', 'stuff_pct', (x, y) => x < y))).toBe(1);
    expect(rank('rushing_defense', 'stuff_pct', { flip: true }, best('rushing_defense', 'stuff_pct', (x, y) => x > y))).toBe(1);
  });
  it('charts the signals from signals.json, with the tooltips the Signals page uses', () => {
    expect(PROFILE_TABLES).toContain('signals');
    expect(rowsOf(tables.signals)).toBe(tables.signals.teams);
    expect(rowsOf(tables.teams)).toBe(tables.teams);
    const stats = SIGNALS.flatMap((g) => described(g, tables.signals.columns).blocks.flatMap((b) => b.stats));
    expect(stats.length).toBeGreaterThanOrEqual(20);
    // the same wording as the data file, minus its note on stored units, which the page does not show
    for (const s of stats) expect(s.title, s.key).toBe(tables.signals.columns[s.key].replace(/ \((0-1|-1 to 1)\)/g, ''));
    expect(stats.some((s) => /\(0-1\)|\(-1 to 1\)/.test(s.title))).toBe(false);
    expect(stats.find((s) => s.key === 'first_down_leak').title.startsWith('First-down leak: the gap')).toBe(true);
    for (const s of stats) expect(s.title.length, s.key).toBeGreaterThan(10);
    expect(SIGNALS.flatMap((g) => g.blocks.flatMap((b) => b.stats)).every((s) => s.title === undefined)).toBe(true); // the shared list is untouched
  });
  it('sets two teams’ signals side by side and ranks a small leak or tax first', () => {
    const calls = SIGNALS.find((g) => g.id === 'calls');
    const g = sideBySide(calls, { id: 61, name: 'Georgia' }, { id: 251, name: 'Texas' });
    expect(g.sides.map((side) => [side.label, side.team.id, side.table])).toEqual([['Georgia', 61, 'signals'], ['Texas', 251, 'signals']]);
    const rows = rowsOf(tables.signals);
    for (const key of ['first_down_leak', 'short_pass_tax']) {
      const s = calls.blocks.flatMap((b) => b.stats).find((x) => x.key === key);
      const least = rows.reduce((a, b) => (b[key] < a[key] ? b : a)).team_id;
      expect(series(rows, s, g.sides[0]).byId.get(least).rank, key).toBe(1);
    }
    // luck has no better end: rank 1 is the luckiest team
    const luck = SIGNALS.find((x) => x.id === 'luck').blocks.flatMap((b) => b.stats).find((x) => x.key === 'luck');
    const luckiest = rows.reduce((a, b) => (b.luck > a.luck ? b : a)).team_id;
    expect(series(rows, luck, { table: 'signals' }).byId.get(luckiest)).toMatchObject({ rank: 1, f: 1 });
  });
  it('gives every team a marker colour that shows on white', () => {
    for (const t of tables.teams) expect(contrastWithWhite(markColor(t.color)), t.team).toBeGreaterThanOrEqual(3);
  });
  it('matches the pre-merged profile.json bundle written for team and matchup pages', () => {
    const bundle = read('profile');
    expect(bundle).toEqual(buildProfileBundle(tables));
  });
});
