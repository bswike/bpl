import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(`../../../../public/data/cfb/${name}.json`, import.meta.url), 'utf8'));

describe('indiana_postmortem.json integrity', () => {
  const d = read('indiana_postmortem');

  it('covers all 13 Indiana games through the Big Ten title (11 wins, 2 heartbreak losses) with loss & thriller dossiers', () => {
    expect(d.team_id).toBe(84);
    expect(d.games.length).toBe(13);
    const wins = d.games.filter((g) => g.result === 'W');
    const losses = d.games.filter((g) => g.result === 'L');
    const escapes = d.games.filter((g) => g.escape_dossier);
    expect(wins.length).toBe(11);
    expect(losses.length).toBe(2);
    expect(escapes.length).toBe(3);

    for (const g of losses) {
      expect(Math.abs(g.margin)).toBeLessThanOrEqual(4);
      expect(g.loss_dossier?.headline).toBeTruthy();
      expect(g.loss_dossier?.moments?.length).toBeGreaterThanOrEqual(4);
      expect(Array.isArray(g.scoring) && g.scoring.length > 0).toBe(true);
    }
    for (const g of escapes) {
      expect(g.result).toBe('W');
      expect(g.escape_dossier?.headline).toBeTruthy();
      expect(g.escape_dossier?.moments?.length).toBeGreaterThanOrEqual(4);
      expect(Array.isArray(g.scoring) && g.scoring.length > 0).toBe(true);
    }
  });

  it('captures the kicking crisis, vertical passing, QB room, tri-comparison, and Big Ten title result', () => {
    expect(d.summary.fg_str).toBe('19/29');
    expect(d.summary.record).toBe('11-2');
    expect(d.summary.loss_fg_str).toBe('1/5');
    expect(d.summary.combined_loss_margin).toBe(-7);
    expect(d.summary.qb_td_int).toBe('31-3');
    expect(d.fg_ledger.length).toBe(11);
    expect(d.qbs.length).toBe(2);
    expect(d.qbs[0].player).toBe('Josh Hoover');
    expect(d.qbs[1].player).toBe('Grant Wilson');
    expect(d.depth.length).toBe(4);
    expect(d.depth.find((r) => r.key === 'deep').w_int).toBe(0);
    expect(d.depth.find((r) => r.key === 'deep').l_int).toBe(0);
    expect(d.coaching_audit.length).toBe(6);
    expect(d.coaching_audit[0].rank).toBe(138);
    expect(d.tri_comparison.length).toBeGreaterThanOrEqual(8);
    expect(d.stars.length).toBe(6);
    expect(d.b1g_title.opp).toBe('UCLA');
    expect([d.b1g_title.result, d.b1g_title.pf, d.b1g_title.pa]).toEqual(['W', 31, 21]);
    expect(d.b1g_title.facts.length).toBeGreaterThanOrEqual(3);
  });
});
