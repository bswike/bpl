import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { eyeTestClash } from '../eyeTestModel.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../../../public/data/cfb/${name}.json`, import.meta.url), 'utf8'));

describe('eye_test.json integrity & receipts', () => {
  const eye = read('eye_test');

  it('has all 138 FBS teams with finite pillar z-scores, 0-100 grades, and archetypes', () => {
    expect(eye.teams.length).toBe(138);
    for (const t of eye.teams) {
      expect(Number.isFinite(t.eye_grade)).toBe(true);
      expect(t.eye_grade).toBeGreaterThanOrEqual(5);
      expect(t.eye_grade).toBeLessThanOrEqual(99);
      expect(Number.isFinite(t.fun_z)).toBe(true);
      expect(Number.isFinite(t.havoc_z)).toBe(true);
      expect(Number.isFinite(t.proc_clutch_z)).toBe(true);
      expect(t.archetype).toBeTruthy();
      expect(t.eye_rank).toBeGreaterThanOrEqual(1);
      expect(t.eye_rank).toBeLessThanOrEqual(138);
    }
  });

  it('empirical split-half receipts confirm TFL/Havoc repeat far more than fumble recoveries', () => {
    const byName = new Map(eye.receipts.map((r) => [r.metric, r.split_half_r]));
    expect(byName.get('Tackles for loss / snap')).toBeGreaterThan(0.35);
    expect(byName.get('Defensive havoc / snap')).toBeGreaterThan(0.30);
    expect(byName.get('Fumbles recovered / snap')).toBeLessThan(0.10);
  });
});

describe('eyeTestClash', () => {
  const eye = read('eye_test');
  const uga = eye.teams.find((t) => t.team === 'Georgia').team_id;
  const tex = eye.teams.find((t) => t.team === 'Texas').team_id;

  it('produces symmetric watchability/chaos and exact antisymmetric edges', () => {
    const ab = eyeTestClash(eye, uga, tex);
    const ba = eyeTestClash(eye, tex, uga);
    expect(ab).not.toBe(null);
    expect(ab.watchability).toBe(ba.watchability);
    expect(ab.chaosIndex).toBe(ba.chaosIndex);
    expect(Math.abs(ab.edges.eyeGrade + ba.edges.eyeGrade)).toBeLessThanOrEqual(0.11);
    expect(Math.abs(ab.edges.fun + ba.edges.fun)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(ab.edges.havocClash + ba.edges.havocClash)).toBeLessThanOrEqual(0.11);
    expect(Math.abs(ab.edges.procClutch + ba.edges.procClutch)).toBeLessThanOrEqual(0.02);
    expect(ab.aDefHavVsB).toBe(ba.bDefHavVsA);
  });
});
