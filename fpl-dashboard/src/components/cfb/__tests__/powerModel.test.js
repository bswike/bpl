import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { BKTS, DEPTHS, commonOpponentsReport, formatModelSpread, predictMatchup } from '../powerModel.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../../../public/data/cfb/${name}.json`, import.meta.url), 'utf8'));

describe('power_model.json integrity & backtest', () => {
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

  it('beats old SRS baseline on MAE, RMSE, correlation, win accuracy, and log loss across all walk-forward windows', () => {
    for (const key of ['w4_13', 'w5_13', 'w8_13']) {
      const w = model.backtest.windows[key];
      expect(w.power.mae, key).toBeLessThan(w.old_srs.mae);
      expect(w.power.rmse, key).toBeLessThan(w.old_srs.rmse);
      expect(w.power.r, key).toBeGreaterThan(w.old_srs.r);
      expect(w.power.acc, key).toBeGreaterThan(w.old_srs.acc);
      expect(w.power.log_loss, key).toBeLessThan(w.old_srs.log_loss);
    }
    expect(model.benchmarks.fpi_correlation).toBeGreaterThan(0.95);
  });
});

describe('predictMatchup — exact Python parity & symmetries', () => {
  const model = read('power_model');

  it('matches Python power_model.py upcoming projections within 0.02 points on every component', () => {
    expect(model.upcoming.length).toBeGreaterThan(0);
    for (const u of model.upcoming) {
      const js = predictMatchup(model, u.a_id, u.b_id, u.site);
      expect(js, `${u.a_team} vs ${u.b_team}`).not.toBe(null);
      expect(Math.abs(js.margin - u.margin), `${u.a_team} vs ${u.b_team} margin`).toBeLessThanOrEqual(0.02);
      expect(js.spread, `${u.a_team} vs ${u.b_team} spread`).toBe(u.spread);
      expect(Math.abs(js.winProbA - u.win_prob), `${u.a_team} vs ${u.b_team} wp`).toBeLessThanOrEqual(0.0005);
      expect(Math.abs(js.parts.macro - u.parts.macro)).toBeLessThanOrEqual(0.02);
      expect(Math.abs(js.parts.pbp - u.parts.pbp)).toBeLessThanOrEqual(0.02);
      expect(Math.abs(js.parts.clash - u.parts.clash)).toBeLessThanOrEqual(0.02);
      expect(Math.abs(js.parts.qb - u.parts.qb)).toBeLessThanOrEqual(0.02);
      expect(Math.abs(js.parts.trench - u.parts.trench)).toBeLessThanOrEqual(0.02);
      expect(Math.abs(js.parts.stPen - u.parts.st_pen)).toBeLessThanOrEqual(0.02);
      expect(Math.abs(js.parts.hfa - u.parts.hfa)).toBeLessThanOrEqual(0.02);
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

  it('produces all 8 situational battlegrounds and 4 passing depths for both offenses', () => {
    const mia = model.teams.find((t) => t.team === 'Miami').team_id;
    const wf = model.teams.find((t) => t.team === 'Wake Forest').team_id;
    const pr = predictMatchup(model, mia, wf, 'neutral');
    expect(pr.offA.battles.length).toBe(8);
    expect(pr.offB.battles.length).toBe(8);
    expect(pr.offA.depths.length).toBe(4);
    expect(pr.offB.depths.length).toBe(4);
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
