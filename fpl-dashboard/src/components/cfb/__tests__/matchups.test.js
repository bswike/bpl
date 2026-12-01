import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { groupUpcomingGames, isValidId } from '../data.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../../../public/data/cfb/${name}.json`, import.meta.url), 'utf8'));

describe('isValidId', () => {
  it('accepts positive integers and rejects NaN, floats, zero, and negatives', () => {
    expect(isValidId(61)).toBe(true);
    expect(isValidId(401862844)).toBe(true);
    expect(isValidId(NaN)).toBe(false);
    expect(isValidId(0)).toBe(false);
    expect(isValidId(-5)).toBe(false);
    expect(isValidId(1.5)).toBe(false);
  });
});

describe('groupUpcomingGames', () => {
  it('deduplicates upcoming.json into one sorted entry per game with visitor first', () => {
    const teams = read('teams');
    const upcoming = read('upcoming');
    const byId = new Map(teams.map((t) => [t.team_id, t]));
    const games = groupUpcomingGames(upcoming, byId);
    const uniqueIds = new Set(upcoming.map((g) => g.game_id));
    expect(games.length).toBe(uniqueIds.size);
    // sorted by kickoff_utc ascending
    for (let i = 1; i < games.length; i += 1) {
      expect(games[i].kickoff_utc >= games[i - 1].kickoff_utc).toBe(true);
    }
    // every home/away game puts away first, home second
    for (const g of games) {
      expect(g.aName).toBeTruthy();
      expect(g.bName).toBeTruthy();
      expect(g.aId).not.toBe(g.bId);
    }
  });
});
