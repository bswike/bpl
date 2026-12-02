import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { pollTrail, pollWeeks } from '../data.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../../../public/data/cfb/${name}.json`, import.meta.url), 'utf8'));
const row = (poll_week, rank) => ({ poll_week, rank, label: poll_week === 1 ? 'Preseason' : `Week ${poll_week}` });

describe('pollTrail', () => {
  const weeks = [1, 2, 3, 4, 5, 6, 7, 8];
  it('keeps the weeks out of the poll as one stretch each', () => {
    const t = pollTrail([row(1, 10), row(2, 11), row(3, 24), row(7, 19), row(8, 17)], weeks);
    expect(t).toEqual([
      { week: 1, rank: 10, label: 'Preseason' }, { week: 2, rank: 11, label: 'Week 2' }, { week: 3, rank: 24, label: 'Week 3' },
      { unranked: true, from: 4, to: 6 },
      { week: 7, rank: 19, label: 'Week 7' }, { week: 8, rank: 17, label: 'Week 8' },
    ]);
  });
  it('shows a late arrival and a team that has dropped out', () => {
    expect(pollTrail([row(5, 22)], weeks)).toEqual([
      { unranked: true, from: 1, to: 4 }, { week: 5, rank: 22, label: 'Week 5' }, { unranked: true, from: 6, to: 8 },
    ]);
    expect(pollTrail([row(1, 3)], [1])).toEqual([{ week: 1, rank: 3, label: 'Preseason' }]);
  });
  it('is empty for a team that was never ranked', () => {
    expect(pollTrail([], weeks)).toEqual([]);
  });
  it('accounts for every poll week of every ranked team in the data', () => {
    const polls = read('ap_polls');
    const all = [...new Set(polls.map((p) => p.poll_week))].sort((a, b) => a - b);
    const byTeam = new Map();
    for (const p of polls) byTeam.set(p.team_id, [...(byTeam.get(p.team_id) || []), p]);
    expect(byTeam.size).toBeGreaterThan(25);
    for (const [id, rows] of byTeam) {
      const t = pollTrail(rows, all);
      const covered = t.reduce((n, p) => n + (p.unranked ? p.to - p.from + 1 : 1), 0);
      expect(covered, `team ${id}`).toBe(all.length);
      expect(t.filter((p) => !p.unranked).length, `team ${id}`).toBe(rows.length);
      // two unranked stretches never sit side by side
      expect(t.some((p, i) => i && p.unranked && t[i - 1].unranked), `team ${id}`).toBe(false);
    }
  });
});

describe('pollWeeks', () => {
  it('names one week or a range the way the trail prints it', () => {
    expect(pollWeeks(1)).toBe('Pre');
    expect(pollWeeks(5)).toBe('W5');
    expect(pollWeeks(4, 12)).toBe('W4–12');
    expect(pollWeeks(1, 3)).toBe('Pre–W3');
    expect(pollWeeks(7, 7)).toBe('W7');
  });
});
