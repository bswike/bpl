import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(`../../../../public/data/cfb/${name}.json`, import.meta.url), 'utf8'));

describe('lsu_postmortem.json integrity', () => {
  const d = read('lsu_postmortem');

  it('covers all 12 LSU regular-season games (7 wins, 5 losses) with complete turning-point dossiers', () => {
    expect(d.team_id).toBe(99);
    expect(d.games.length).toBe(12);
    const wins = d.games.filter((g) => g.result === 'W');
    const losses = d.games.filter((g) => g.result === 'L');
    expect(wins.length).toBe(7);
    expect(losses.length).toBe(5);
    for (const g of losses) {
      expect(g.dossier?.headline).toBeTruthy();
      expect(g.dossier?.moments?.length).toBeGreaterThanOrEqual(4);
    }
    expect(d.summary.nov_q1_q3_for).toBe(47);
    expect(d.summary.nov_q1_q3_against).toBe(43);
    expect(d.summary.nov_q4_for).toBe(0);
    expect(d.summary.nov_q4_against).toBe(37);
    expect(d.depth.length).toBe(4);
    expect(d.coaching_audit.length).toBe(6);
  });
});
