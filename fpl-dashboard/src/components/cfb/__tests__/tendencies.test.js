import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { lean } from '../data.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../../../public/data/cfb/${name}.json`, import.meta.url), 'utf8'));

describe('lean (which way a pass rate leans against the FBS average)', () => {
  it('reports the side of a clear gap', () => {
    expect(lean(0.62, 200, 0.44)).toBe('pass');
    expect(lean(0.1, 200, 0.44)).toBe('run');
  });
  it('ignores a gap under 5 points however many plays there are', () => {
    expect(lean(0.48, 5000, 0.44)).toBe(null);
    expect(lean(0.5, 5000, 0.44)).toBe('pass');
  });
  it('ignores a gap that chance alone explains', () => {
    // 20% average over 15 plays: twice the sampling error is about 21 points
    expect(lean(0.35, 15, 0.2)).toBe(null);
    expect(lean(0.0, 15, 0.2)).toBe(null);
    expect(lean(0.45, 15, 0.2)).toBe('pass');
  });
  it('never counts a thin sample or a missing number', () => {
    expect(lean(1, 9, 0.2)).toBe(null);
    expect(lean(null, 100, 0.2)).toBe(null);
    expect(lean(0.9, 100, undefined)).toBe(null);
    expect(lean(0.9, undefined, 0.2)).toBe(null);
  });
});

describe('tendencies data', () => {
  // every field the Tendencies page reads
  const rates = ['pass_pct', 'd1_10_pass_pct', 'd2_short_pass_pct', 'd2_mid_pass_pct', 'd2_long_pass_pct', 'd3_short_pass_pct', 'd3_mid_pass_pct',
    'd3_long_pass_pct', 'd4_go_pct', 'd4_short_go_pct', 'd4_short_pass_pct', 'gun_share', 'gun_pass_pct', 'nogun_pass_pct'];
  const counts = ['plays', 'd1_10_plays', 'd2_short_plays', 'd2_mid_plays', 'd2_long_plays', 'd3_short_plays', 'd3_mid_plays', 'd3_long_plays',
    'd4_n', 'd4_short_n', 'd4_short_plays', 'gun_plays', 'nogun_plays'];
  const meta = read('meta');
  const teams = read('teams');

  for (const view of ['neutral', 'all']) {
    it(`${view}: one row per FBS team with every column the page shows`, () => {
      const rows = read(`tendencies_${view}`);
      expect(rows.map((r) => r.team_id).sort()).toEqual(teams.map((t) => t.team_id).sort());
      for (const r of rows) {
        for (const k of counts) expect(Number.isInteger(r[k]), `${r.team} ${k}`).toBe(true);
        for (const k of rates) expect(r[k] === null || (r[k] >= 0 && r[k] <= 1), `${r.team} ${k}`).toBe(true);
        expect(Math.abs(r.pass_oe)).toBeLessThan(1);
        expect(r.gun_plays + r.nogun_plays).toBeLessThanOrEqual(r.plays);
      }
    });
    it(`${view}: the FBS average row adds up from the team rows`, () => {
      const rows = read(`tendencies_${view}`);
      const avg = meta.tendencies.fbs[view];
      for (const k of [...rates, ...counts]) expect(avg[k], k).not.toBeUndefined();
      expect(avg.plays).toBe(rows.reduce((s, r) => s + r.plays, 0));
      const passes = rows.reduce((s, r) => s + r.pass_pct * r.plays, 0);
      expect(avg.pass_pct).toBeCloseTo(passes / avg.plays, 3);
      // pass rate over expected is measured against FBS as a whole, so it nets out to zero across the teams
      expect(avg.pass_oe).toBe(0);
      expect(Math.abs(rows.reduce((s, r) => s + r.pass_oe * r.plays, 0) / avg.plays)).toBeLessThan(0.001);
    });
  }
  it('neutral situations are a subset of all snaps', () => {
    const all = new Map(read('tendencies_all').map((r) => [r.team_id, r]));
    for (const r of read('tendencies_neutral')) for (const k of counts) expect(r[k], `${r.team} ${k}`).toBeLessThanOrEqual(all.get(r.team_id)[k]);
  });
});
