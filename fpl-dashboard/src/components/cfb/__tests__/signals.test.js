import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(`../../../../public/data/cfb/${name}.json`, import.meta.url), 'utf8'));

describe('signals data', () => {
  const s = read('signals');
  const teams = read('teams');
  const byId = new Map(teams.map((t) => [t.team_id, t]));
  const page = readFileSync(new URL('../Signals.jsx', import.meta.url), 'utf8');

  it('has one row per FBS team for the same games as the other tables', () => {
    expect(s.teams.map((r) => r.team_id).sort()).toEqual(teams.map((t) => t.team_id).sort());
    expect(s.games_through).toBe(read('meta').games_through);
  });

  it('describes every column, and the page only asks for columns that exist', () => {
    for (const key of Object.keys(s.teams[0])) expect(s.columns[key], key).toBeTruthy();
    // every signal the page reads: col(key, label, group, 'field', ...)
    const fields = [...page.matchAll(/col\('[^']+', '[^']+', [^,]+, '([a-z0-9_]+)'/g)].map((m) => m[1]);
    expect(fields.length).toBeGreaterThan(40);
    for (const f of fields) expect(Object.keys(s.teams[0]), f).toContain(f);
  });

  it('builds luck from the two expected-win curves', () => {
    const { margin_scale: ms, clock_scale: cs } = s.constants;
    for (const r of s.teams) {
      const t = byId.get(r.team_id);
      const g = t.wins + t.losses;
      expect(r.xw_margin).toBeCloseTo(g / (1 + Math.exp(-t.ng_margin_pg / ms)), 1);
      expect(r.xw_clock).toBeCloseTo(g / (1 + Math.exp(-((t.lead_pct - t.trail_pct) * 100) / cs)), 1);
      expect(r.luck).toBeCloseTo(t.wins - (r.xw_margin + r.xw_clock) / 2, 1);
      expect(r.stress_wins).toBe(t.wins - t.games_never_trailed);
      expect(r.swing_games).toBe(t.comeback_wins_10 + t.blown_leads_10);
      expect(r.swing_net).toBe(t.comeback_wins_10 - t.blown_leads_10);
      expect(r.expired_ranked_wins).toBe(t.vs_ap_ranked_w - t.vs_cur_ranked_w);
    }
    // an expected record cannot leave the range of a season, and luck should net out near zero across the league
    expect(s.teams.every((r) => r.played_like > 0 && r.played_like < 13)).toBe(true);
    expect(Math.abs(s.teams.reduce((a, r) => a + r.luck, 0) / s.teams.length)).toBeLessThan(0.15);
  });

  it('sets par from the league-wide record of each talent tier against each other tier', () => {
    const [won, lost] = [0, 1].map((i) => s.par.record.map((row) => row.map((x) => Number(x.split('-')[i]))));
    for (let a = 0; a < 4; a += 1) {
      for (let b = 0; b < 4; b += 1) {
        expect(s.par.win_rate[a][b]).toBeCloseTo(won[a][b] / (won[a][b] + lost[a][b]), 3);
        // tiers 1-3 only meet FBS teams, so one tier's wins over another are the other's losses
        if (a < 3 && b < 3) expect(won[a][b]).toBe(lost[b][a]);
      }
    }
    // par wins across the league add up to the wins actually won
    const par = s.teams.reduce((x, r) => x + r.par_wins, 0);
    const wins = teams.reduce((x, t) => x + t.wins, 0);
    expect(Math.abs(par - wins)).toBeLessThan(1);
  });

  it('leaks by the gap times the share of snaps on the worse play', () => {
    for (const r of s.teams) {
      const gap = r.d1_pass_succ - r.d1_run_succ;
      expect(r.first_down_better).toBe(gap >= 0 ? 'pass' : 'run');
      expect(r.first_down_leak).toBeCloseTo(gap >= 0 ? gap * (1 - r.d1_pass_rate) : -gap * r.d1_pass_rate, 3);
      expect(r.first_down_leak).toBeGreaterThanOrEqual(0);
      expect(r.third_down_luck).toBeCloseTo(r.d3_conv_pct - r.d3_expected, 3);
    }
  });

  it('taxes short-yardage passes at the league gap for their distance', () => {
    const rows = s.short_yardage;
    expect(rows.map((r) => r.to_go)).toEqual([1, 2]);
    for (const r of rows) {
      expect(r.gap).toBeCloseTo(r.run_conv - r.pass_conv, 3);
      expect(r.pass_rate).toBeCloseTo(r.passes / (r.runs + r.passes), 3);
    }
    // a yard to go is where the run pays: more often run, and a wider gap
    expect(rows[0].pass_rate).toBeLessThan(rows[1].pass_rate);
    expect(rows[0].gap).toBeGreaterThan(rows[1].gap);
    const charges = rows.map((r) => Math.max(r.gap, 0));
    let snaps = 0;
    let passes = 0;
    for (const r of s.teams) {
      snaps += r.short_n;
      passes += r.short_pass_rate * r.short_n;
      // every pass is charged one of the two gaps, so the tax sits between the pass rate times each
      expect(r.short_pass_tax, r.team).toBeGreaterThanOrEqual(r.short_pass_rate * Math.min(...charges) - 0.0002);
      expect(r.short_pass_tax, r.team).toBeLessThanOrEqual(r.short_pass_rate * Math.max(...charges) + 0.0002);
      if (r.short_pass_rate === 0) expect(r.short_pass_tax).toBe(0);
    }
    expect(snaps).toBe(rows.reduce((a, r) => a + r.runs + r.passes, 0));
    expect(Math.abs(passes - rows.reduce((a, r) => a + r.passes, 0))).toBeLessThan(0.5);
    // third downs among them are the downs table's 3rd & 1-2 plays, so both pages count the same snaps
    const downs = read('downs_offense');
    const third = downs.reduce((a, r) => a + r.d3_short_run_plays + r.d3_short_pass_plays, 0);
    expect(snaps).toBeGreaterThan(third);
    expect(s.noise.find((r) => r.key === 'short_pass').sample).toBeGreaterThan(30);
  });

  it('describes the average team by throw depth, the baseline for mix and execution', () => {
    const d = ['behind', 'short', 'mid', 'deep'].map((k) => s.depth[k]);
    expect(d.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1, 2);
    // deeper throws are completed less often and are worth more when thrown
    for (let i = 1; i < d.length; i += 1) {
      expect(d[i].cmp).toBeLessThan(d[i - 1].cmp);
      expect(d[i].epa).toBeGreaterThan(d[i - 1].epa);
    }
    // a team with the league's shares and results has no mix or execution edge, so the average of each is about zero
    const mean = (key) => s.teams.reduce((a, r) => a + r[key], 0) / s.teams.length;
    expect(Math.abs(mean('pass_mix'))).toBeLessThan(0.002);
  });

  it('pads the deep completion rate toward the league rate, more for small samples', () => {
    const deep = s.noise.find((r) => r.key === 'cmp_deep');
    for (const r of s.teams) {
      const lo = Math.min(r.deep_cmp_pct ?? deep.league_rate, deep.league_rate);
      const hi = Math.max(r.deep_cmp_pct ?? deep.league_rate, deep.league_rate);
      expect(r.deep_cmp_padded, r.team).toBeGreaterThanOrEqual(lo - 0.001);
      expect(r.deep_cmp_padded, r.team).toBeLessThanOrEqual(hi + 0.001);
    }
  });

  it('orders the noise table from most to least trustworthy and keeps ballast in step with it', () => {
    const shares = s.noise.map((r) => r.noise);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    for (const r of s.noise) {
      expect(r.noise).toBeGreaterThan(0);
      expect(r.noise).toBeLessThanOrEqual(1);
      if (r.ballast != null) expect(Math.abs(r.ballast - (r.sample * r.noise) / (1 - r.noise))).toBeLessThan(0.02 * r.ballast + 2);
    }
  });

  it('shows luck not carrying over while margin does', () => {
    const row = (key) => s.carry_over.find((r) => r.key === key);
    expect(row('luck').repeats_r).toBeLessThan(0.15);
    expect(row('ng_margin_pg').repeats_r).toBeGreaterThan(0.4);
    expect(row('margin_pg').next_win_pct_r2).toBeGreaterThan(row('win_pct').next_win_pct_r2);
    expect(s.luck_carry.pairs).toBeGreaterThanOrEqual(22);
  });
});
