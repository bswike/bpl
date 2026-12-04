import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { BKTS, DEPTHS, commonOpponentsReport, formatModelSpread, predictMatchup, winProbability } from '../powerModel.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../../../public/data/cfb/${name}.json`, import.meta.url), 'utf8'));

describe('power_model.json integrity & tests', () => {
  const model = read('power_model');

  it('contains all 138 FBS teams with finite ratings and centered mean', () => {
    expect(model.teams.length).toBe(138);
    const mean = model.teams.reduce((s, t) => s + t.power_rating, 0) / model.teams.length;
    expect(Math.abs(mean)).toBeLessThan(0.05);
    for (const t of model.teams) {
      expect(Number.isFinite(t.power_rating)).toBe(true);
      expect(Number.isFinite(t.off_rating)).toBe(true);
      expect(Number.isFinite(t.def_rating)).toBe(true);
      expect(t.power_rank).toBeGreaterThanOrEqual(1);
      expect(t.power_rank).toBeLessThanOrEqual(138);
      for (const b of BKTS) {
        expect(Number.isFinite(t.vec.sit_O_s[b])).toBe(true);
        expect(Number.isFinite(t.vec.sit_D_e[b])).toBe(true);
      }
      for (const d of DEPTHS) {
        expect(Number.isFinite(t.vec.dep_O[d])).toBe(true);
        expect(Number.isFinite(t.vec.dep_D[d])).toBe(true);
      }
    }
  });

  it('gives every rating as the sum of its three parts, ranked in order', () => {
    for (const t of model.teams) {
      expect(Math.abs(t.results_part + t.plays_part + t.prior_part - t.power_rating), t.team).toBeLessThan(0.006);
      expect(Math.abs(t.power_rating - t.pre_rating - t.vs_pre), t.team).toBeLessThan(0.006);
    }
    const ranks = model.teams.map((t) => t.power_rank);
    expect(ranks).toEqual(ranks.map((_, i) => i + 1));
    for (let i = 1; i < model.teams.length; i += 1) {
      expect(model.teams[i - 1].power_rating).toBeGreaterThanOrEqual(model.teams[i].power_rating - 0.011);
    }
  });

  it('carries fitted weights, not hand-set ones, and the settings they were fitted with', () => {
    const { weights, home_edge: homeEdge, sd, fitted_on: fittedOn } = model.meta;
    for (const k of ['D_m35', 'D_al', 'D_ed_sr', 'D_expl', 'Q_p1_score', 'Q_tal', 'Hadj', 'home']) {
      expect(Number.isFinite(weights[k]), k).toBe(true);
    }
    expect(Math.abs(homeEdge - weights.home)).toBeLessThan(0.006);
    expect(sd).toBeGreaterThan(10);
    expect(fittedOn[1]).toBe(model.season - 1); // nothing from the current season is in the fit
  });

  it('reports the forward test as it came out: every season since 2022, pooled without picking a window', () => {
    const bt = model.backtest;
    expect(bt.seasons.map((s) => s.season)).toEqual([2022, 2023, 2024, 2025, 2026]);
    expect(bt.seasons.filter((s) => !s.final).map((s) => s.season)).toEqual([model.season]);
    const games = bt.seasons.reduce((s, r) => s + r.games, 0);
    expect(bt.pooled.games).toBe(games);
    expect(bt.phases.reduce((s, r) => s + r.games, 0)).toBe(games);
    const weighted = (key) => bt.seasons.reduce((s, r) => s + r[key] * r.games, 0) / games;
    expect(Math.abs(weighted('model_mae') - bt.pooled.model_mae)).toBeLessThan(0.002);
    expect(Math.abs(weighted('line_mae') - bt.pooled.line_mae)).toBeLessThan(0.002);
    for (const r of [...bt.seasons, ...bt.phases, bt.pooled, bt.w4_13]) {
      expect(r.model_mae, JSON.stringify(r)).toBeGreaterThan(9);
      expect(r.model_mae).toBeLessThan(16);
      expect(Math.abs(r.model_mae - r.line_mae)).toBeLessThan(1.5); // in the line's neighbourhood; it is not asked to beat it
      expect(r.model_right).toBeLessThanOrEqual(r.games);
      expect(r.ats_w + r.ats_l).toBeLessThanOrEqual(r.games);
    }
  });

  it('beats the site’s older SRS this season on the weeks both can project, and stays close to FPI', () => {
    const w = model.backtest.this_season.w4_13;
    expect(w.old_games).toBe(w.games);
    expect(w.model_mae).toBeLessThan(w.old_mae);
    expect(Math.abs(w.model_mae - w.fpi_mae)).toBeLessThan(0.75);
    expect(model.backtest.this_season.weeks.reduce((s, r) => s + r.games, 0)).toBe(model.backtest.this_season.all.games);
    expect(model.benchmarks.fpi_correlation).toBeGreaterThan(0.95);
  });
});

describe('predictMatchup — exact Python parity & symmetries', () => {
  const model = read('power_model');

  it('matches Python power_model.py upcoming projections on the margin, the spread and every part', () => {
    expect(model.upcoming.length).toBeGreaterThan(0);
    for (const u of model.upcoming) {
      const js = predictMatchup(model, u.a_id, u.b_id, u.site);
      const game = `${u.a_team} vs ${u.b_team}`;
      expect(js, game).not.toBe(null);
      expect(Math.abs(js.margin - u.margin), `${game} margin`).toBeLessThanOrEqual(0.001);
      expect(js.spread, `${game} spread`).toBe(u.spread);
      expect(Math.abs(js.winProbA - u.win_prob), `${game} wp`).toBeLessThanOrEqual(0.0002);
      for (const k of ['results', 'plays', 'prior', 'hfa']) {
        expect(Math.abs(js.parts[k] - u.parts[k]), `${game} ${k}`).toBeLessThanOrEqual(0.001);
      }
      expect(Math.abs(js.parts.results + js.parts.plays + js.parts.prior + js.parts.hfa - js.margin), `${game} sum`).toBeLessThan(0.006);
      expect(js.paceA).toBe(u.pace_a);
      expect(js.paceB).toBe(u.pace_b);
    }
  });

  it('obeys exact antisymmetry on neutral sites and exact home/away mirroring', () => {
    const uga = model.teams.find((t) => t.team === 'Georgia').team_id;
    const tex = model.teams.find((t) => t.team === 'Texas').team_id;

    const abNeut = predictMatchup(model, uga, tex, 'neutral');
    const baNeut = predictMatchup(model, tex, uga, 'neutral');
    expect(Math.abs(abNeut.margin + baNeut.margin)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(abNeut.winProbA + baNeut.winProbA - 1)).toBeLessThanOrEqual(0.0005);

    const abHomeA = predictMatchup(model, uga, tex, 'homeA');
    const baHomeB = predictMatchup(model, tex, uga, 'homeB');
    const abHomeB = predictMatchup(model, uga, tex, 'homeB');
    expect(Math.abs(abHomeA.margin + baHomeB.margin)).toBeLessThanOrEqual(0.01);
    expect(abHomeA.margin).toBeGreaterThan(abNeut.margin);
    expect(abNeut.margin).toBeGreaterThan(abHomeB.margin);
    expect(abHomeA.parts.hfa).toBeGreaterThan(2.0);
    expect(abNeut.parts.hfa).toBe(0);
    expect(abHomeB.parts.hfa).toBeLessThan(-2.0);
  });

  it('turns a margin into a win probability on a normal curve', () => {
    expect(winProbability(0, 16.1)).toBeCloseTo(0.5, 6);
    expect(winProbability(16.1, 16.1)).toBeCloseTo(0.841345, 5); // one standard deviation
    expect(winProbability(-16.1, 16.1)).toBeCloseTo(0.158655, 5);
    expect(winProbability(7, 16.1)).toBeGreaterThan(winProbability(3, 16.1));
    const even = predictMatchup(model, model.teams[0].team_id, model.teams[0].team_id, 'neutral');
    expect(even.margin).toBe(0);
    expect(even.spread).toBe(0);
    expect(even.spreadText).toBe('PK');
    expect(even.winProbA).toBe(0.5);
  });

  it('produces all 8 situational battlegrounds and 4 passing depths for both offenses', () => {
    const mia = model.teams.find((t) => t.team === 'Miami').team_id;
    const wf = model.teams.find((t) => t.team === 'Wake Forest').team_id;
    const pr = predictMatchup(model, mia, wf, 'neutral');
    expect(pr.offA.battles.length).toBe(8);
    expect(pr.offB.battles.length).toBe(8);
    expect(pr.offA.depths.length).toBe(4);
    expect(pr.offB.depths.length).toBe(4);
    for (const b of pr.offA.battles) {
      expect(b.callRate).toBeGreaterThan(0);
      expect(b.callRate).toBeLessThan(1);
      expect(Math.abs(b.expSucc - (b.offSucc + b.defSucc - b.lgSucc))).toBeLessThan(1e-9);
    }
    const first10 = pr.offA.battles.filter((b) => b.sit === 'first10');
    expect(Math.abs(first10[0].callRate + first10[1].callRate - 1)).toBeLessThan(1e-9);
    expect(formatModelSpread(0, 'Miami', 'Wake Forest')).toBe('PK');
    expect(formatModelSpread(-2, 'Miami', 'Wake Forest')).toBe('Miami -2');
    expect(formatModelSpread(3.5, 'Miami', 'Wake Forest')).toBe('Wake Forest -3.5');
  });
});

describe('commonOpponentsReport — deep situational shared-opponent breakdown', () => {
  const model = read('power_model');
  const ugaId = model.teams.find((t) => t.team === 'Georgia').team_id;
  const texId = model.teams.find((t) => t.team === 'Texas').team_id;
  const sitUga = read(`sit/${ugaId}`);
  const sitTex = read(`sit/${texId}`);

  it('finds shared SEC opponents and aggregates all 8 offensive & defensive situational buckets', () => {
    const rep = commonOpponentsReport(sitUga, sitTex, ugaId, texId);
    expect(rep.shared.length).toBeGreaterThan(0);
    expect(rep.offRows.length).toBe(8);
    expect(rep.defRows.length).toBe(8);
    const totalPlaysA = rep.offRows.reduce((s, r) => s + r.a.plays, 0);
    const totalPlaysB = rep.offRows.reduce((s, r) => s + r.b.plays, 0);
    expect(totalPlaysA).toBeGreaterThan(100);
    expect(totalPlaysB).toBeGreaterThan(100);

    // Filtering to a single shared opponent yields strictly smaller play totals
    const firstOppId = rep.shared[0].oppId;
    const single = commonOpponentsReport(sitUga, sitTex, ugaId, texId, firstOppId);
    expect(single.activeCount).toBe(1);
    const singlePlaysA = single.offRows.reduce((s, r) => s + r.a.plays, 0);
    expect(singlePlaysA).toBeGreaterThan(0);
    expect(singlePlaysA).toBeLessThan(totalPlaysA);
  });
});
