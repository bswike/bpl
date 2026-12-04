import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { costIsClear, costLabel, flagDetail, flagOut, gameLabel, quarter, starterOf } from '../whoPlayedText';

const DIR = new URL('../../../../public/data/cfb/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8'));
const teams = readdirSync(new URL('avail/', DIR)).filter((f) => f.endsWith('.json')).map((f) => read(`avail/${f.slice(0, -5)}`));
const FLORIDA = 57;
const LSU = 99;

/** Length of the run of games a player has no line in, starting at game i. */
const runOfBlanks = (cells, i) => {
  let n = 0;
  while (i + n < cells.length && cells[i + n] == null) n += 1;
  return n;
};

describe('avail/<team>.json integrity', () => {
  it('has one file per FBS team, each with the season, the as-of date and the cost table', () => {
    expect(teams.length).toBe(read('teams').length);
    const meta = read('meta');
    for (const t of teams) {
      expect(t.season).toBe(2026);
      expect(t.games_through).toBe(meta.games_through);
      expect(t.fit.fitted_on).toEqual([2015, 2025]);
      expect(t.games.length).toBeGreaterThan(0);
    }
  });

  it('gives every player one cell per game, and counts games played from the cells', () => {
    for (const t of teams) {
      const ids = new Set();
      for (const p of t.players) {
        expect(p.cells.length).toBe(t.games.length);
        expect(p.gp).toBe(p.cells.filter((c) => c != null).length);
        expect(['QB', 'RB', 'REC', 'DEF']).toContain(p.role);
        expect(ids.has(p.id)).toBe(false);       // a player appears once
        ids.add(p.id);
      }
    }
  });

  it('flags an absence only where the player has no line, for exactly the games he missed', () => {
    let out = 0;
    for (const t of teams) {
      const gids = t.games.map((g) => g.game_id);
      const byId = new Map(t.players.map((p) => [p.id, p]));
      const seen = new Set();
      for (const f of t.flags.filter((x) => x.kind === 'out')) {
        out += 1;
        const i = gids.indexOf(f.game_id);
        expect(i).toBeGreaterThanOrEqual(0);
        const p = byId.get(f.id);
        expect(p, `${t.team}: ${f.name} has a row`).toBeTruthy();
        const run = runOfBlanks(p.cells, i);
        expect(run).toBeGreaterThanOrEqual(1);
        expect(f.missed).toBe(run);
        expect(f.returned).toBe(p.cells.slice(i + run).some((c) => c != null));
        for (let k = i; k < i + run; k += 1) expect(p.flagged).toContain(k);
        expect(seen.has(`${f.game_id}|${f.id}`)).toBe(false);          // one row per player and game
        seen.add(`${f.game_id}|${f.id}`);
        expect(Number.isFinite(f.cost.pts) && f.cost.se > 0 && f.cost.games > 50).toBe(true);
        if (f.pos === 'QB') expect(f.led).toBeGreaterThanOrEqual(2);
        if (f.pos === 'RB') expect(f.share).toBeGreaterThanOrEqual(0.3);
        if (f.pos === 'REC') expect(f.share).toBeGreaterThanOrEqual(0.2);
      }
      // nothing is tinted that no flag explains
      for (const p of t.players) for (const k of p.flagged) expect(p.cells[k]).toBeNull();
    }
    expect(out).toBeGreaterThan(100);
  });

  it('calls it a change inside a game only when one of the team’s quarterbacks started and took no later dropback', () => {
    let left = 0;
    for (const t of teams) {
      const byId = new Map(t.games.map((g) => [g.game_id, g]));
      const qbs = new Set(t.players.filter((p) => p.role === 'QB').map((p) => p.id));
      for (const f of t.flags.filter((x) => x.kind === 'left')) {
        left += 1;
        const [first, ...rest] = byId.get(f.game_id).qbs;
        expect(first.id).toBe(f.id);
        expect(qbs.has(f.id)).toBe(true);
        expect(first.of).toBeGreaterThanOrEqual(10);
        expect(first.to).toBeLessThan(first.of / 2);
        expect(rest.map((q) => q.name)).toContain(f.then);
        expect(f.cost).toBeUndefined();
      }
    }
    expect(left).toBeGreaterThan(20);
  });

  it('lists each game’s passers in snap order, their dropbacks adding up to the team’s', () => {
    for (const t of teams) {
      for (const g of t.games) {
        const total = g.qbs.reduce((s, q) => s + q.db, 0);
        for (const q of g.qbs) expect(q.of).toBe(total);
        for (let i = 1; i < g.qbs.length; i += 1) expect(g.qbs[i].from).toBeGreaterThan(g.qbs[i - 1].from);
        if (g.qbs.length) expect(g.qbs[0].from).toBe(1);
      }
    }
  });

  it('measures every FBS game against the projection, and no FCS game', () => {
    for (const t of teams) {
      for (const g of t.games) {
        expect(g.margin).toBe(g.pf - g.pa);
        if (!g.opp_fbs) expect(g.proj).toBeNull();
        else expect(Math.abs(g.margin - g.proj - g.vs_proj)).toBeLessThan(0.11);
      }
    }
  });

  it('publishes the quarterback cost as a straight line in games led, steeper for longer runs', () => {
    const line = teams[0].fit.qb_first.by_led;
    const pts = [2, 3, 4, 5, 6, 7, 8].map((n) => line[n].pts);
    for (let i = 2; i < pts.length; i += 1) expect(Math.abs((pts[i] - pts[i - 1]) - (pts[i - 1] - pts[i - 2]))).toBeLessThan(0.21);
    expect(pts[6]).toBeLessThan(pts[0]);
    // every quarterback flag in the regular season carries the line's value for his run
    for (const t of teams) {
      for (const f of t.flags.filter((x) => x.kind === 'out' && x.pos === 'QB' && !x.bowl)) {
        expect(f.cost.pts).toBe(line[Math.min(f.led, 8)].pts);
      }
    }
  });
});

describe('Florida and LSU 2026, against what was reported', () => {
  const uf = read(`avail/${FLORIDA}`);
  const flag = (t, name, kind) => t.flags.find((f) => f.name === name && f.kind === kind);
  const game = (t, id) => t.games.find((g) => g.game_id === id);

  it('has Aaron Philo out at Texas after leading six straight, and back the next game', () => {
    const f = flag(uf, 'Aaron Philo', 'out');
    expect(game(uf, f.game_id).opp).toBe('Texas');
    expect(f.led).toBe(6);
    expect(f.missed).toBe(1);
    expect(f.returned).toBe(true);
    expect(game(uf, f.game_id).result).toBe('W');
  });

  it('has Philo replaced early against Georgia', () => {
    const f = flag(uf, 'Aaron Philo', 'left');
    expect(game(uf, f.game_id).opp).toBe('Georgia');
    expect(f.q).toBe(2);
    expect(f.then).toBe('Tramell Jones Jr.');
    expect(starterOf(game(uf, f.game_id))).toBe(f.id);
  });

  it('has lead receiver Vernell Brown III out from the Missouri game on', () => {
    const f = flag(uf, 'Vernell Brown III', 'out');
    expect(f.pos).toBe('REC');
    expect(game(uf, f.game_id).opp).toBe('Missouri');
    expect(f.missed).toBe(8);
    expect(f.returned).toBe(false);
    const row = uf.players.find((p) => p.id === f.id);
    expect(row.cells.slice(0, 4).every((c) => c > 0)).toBe(true);
    expect(row.cells.slice(4).every((c) => c == null)).toBe(true);
  });

  it('has no quarterback absence for LSU: Sam Leavitt threw in all twelve games', () => {
    const lsu = read(`avail/${LSU}`);
    expect(lsu.flags.some((f) => f.kind === 'out' && f.pos === 'QB')).toBe(false);
    const row = lsu.players.find((p) => p.name === 'Sam Leavitt');
    expect(row.gp).toBe(12);
  });
});

describe('the wording helpers', () => {
  const g = { week: 7, site: 'Away', opp_abbr: 'TEX', qbs: [{ id: 5 }, { id: 9 }] };

  it('labels games and finds the starter', () => {
    expect(gameLabel(g)).toBe('Wk 7 @ TEX');
    expect(gameLabel({ ...g, week: 'P', site: 'Neutral' })).toBe('Post n TEX');
    expect(starterOf(g)).toBe(5);
    expect(starterOf({ qbs: [] })).toBeNull();
    expect(quarter(2)).toBe('Q2');
    expect(quarter(5)).toBe('OT');
  });

  it('prints a cost with its error, and greys it when it is within two errors of zero', () => {
    expect(costLabel({ pts: -2.9, se: 0.7 })).toBe('-2.9 ± 0.7');
    expect(costLabel({ pts: 0.5, se: 0.5 })).toBe('+0.5 ± 0.5');
    expect(costIsClear({ pts: -2.9, se: 0.7 })).toBe(true);
    expect(costIsClear({ pts: -0.6, se: 0.6 })).toBe(false);
  });

  it('says what happened without guessing why', () => {
    expect(flagOut({ kind: 'out', missed: 8, returned: false })).toBe('8+');
    expect(flagOut({ kind: 'out', missed: 1, returned: true })).toBe('1');
    expect(flagOut({ kind: 'left' })).toBe('left');
    expect(flagDetail({ kind: 'out', pos: 'QB', led: 6 })).toBe('Had led the team in passes 6 straight games');
    expect(flagDetail({ kind: 'out', pos: 'QB', led: 2, for: 'Steve Angeli' })).toBe('Had led the team in passes 2 straight games; Steve Angeli returned');
    expect(flagDetail({ kind: 'out', pos: 'REC', share: 0.248 })).toBe('Lead receiver: 25% of receiving yards to that point');
    expect(flagDetail({ kind: 'out', pos: 'RB', share: 0.4, also: { pos: 'REC', share: 0.209 } }))
      .toBe('Lead runner: 40% of carries to that point; also the lead receiver (21% of receiving yards)');
    expect(flagDetail({ kind: 'out', pos: 'QB', led: 12, bowl: true })).toBe('Postseason game. Had led the team in passes 12 straight games');
    expect(flagDetail({ kind: 'left', db: 6, of: 35, q: 2, then: 'Tramell Jones Jr.' })).toBe('6 of 35 dropbacks, the last in Q2; Tramell Jones Jr. took over');
    for (const text of [flagDetail({ kind: 'out', pos: 'QB', led: 6 }), flagDetail({ kind: 'left', db: 6, of: 35, q: 2, then: 'X' })]) {
      expect(text).not.toMatch(/injur|bench|suspen|hurt/i);
    }
  });
});
