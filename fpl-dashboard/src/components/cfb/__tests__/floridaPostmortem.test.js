import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(`../../../../public/data/cfb/${name}.json`, import.meta.url), 'utf8'));

describe('florida_postmortem.json integrity', () => {
  const d = read('florida_postmortem');

  it('covers all 12 Florida regular-season games (8 wins, 4 blowout losses) with complete loss & escape dossiers', () => {
    expect(d.team_id).toBe(57);
    expect(d.games.length).toBe(12);
    const wins = d.games.filter((g) => g.result === 'W');
    const losses = d.games.filter((g) => g.result === 'L');
    const escapes = d.games.filter((g) => g.escape_dossier);
    expect(wins.length).toBe(8);
    expect(losses.length).toBe(4);
    expect(escapes.length).toBe(4);

    for (const g of losses) {
      expect(g.margin).toBeLessThanOrEqual(-16);
      expect(g.loss_dossier?.headline).toBeTruthy();
      expect(g.loss_dossier?.moments?.length).toBeGreaterThanOrEqual(4);
    }
    for (const g of escapes) {
      expect(g.result).toBe('W');
      expect(g.margin).toBeGreaterThan(0);
      expect(g.margin).toBeLessThanOrEqual(8);
      expect(g.escape_dossier?.headline).toBeTruthy();
      expect(g.escape_dossier?.moments?.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('captures the midseason defensive rebirth, QB split, coaching audit, and LSU mirror comparison', () => {
    expect(d.summary.one_score).toBe('4-0');
    expect(d.summary.fg_str).toBe('18/19');
    expect(d.summary.closest_loss).toBe(-16);
    expect(d.acts.length).toBe(3);
    expect(d.def_transform.length).toBe(2);
    expect(d.def_transform[0].def_epa).toBeGreaterThan(0.1);
    expect(d.def_transform[1].def_epa).toBeLessThan(-0.08);
    expect(d.qbs.length).toBe(2);
    expect(d.qbs[0].player).toBe('Aaron Philo');
    expect(d.qbs[1].player).toBe('Tramell Jones Jr.');
    expect(d.depth.length).toBe(4);
    expect(d.coaching_audit.length).toBe(6);
    expect(d.mirror_vs_lsu.length).toBeGreaterThanOrEqual(8);
    expect(d.heroes.length).toBe(4);
  });
});
