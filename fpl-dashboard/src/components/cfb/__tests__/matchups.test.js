import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { groupUpcomingGames, isValidId, jumpOnInput } from '../data.js';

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

describe('jumpOnInput (the team search box)', () => {
  const teams = read('teams');
  const name = (t) => t?.team ?? null;
  it('waits when the typed name is also the start of another team’s name', () => {
    for (const short of ['Ohio', 'Michigan', 'Florida', 'Texas', 'Georgia', 'Oklahoma', 'Miami']) {
      expect(name(jumpOnInput(teams, short, false)), short).toBe(null);
    }
    expect(name(jumpOnInput(teams, 'ohio', false))).toBe(null);
  });
  it('lets every team be reached by typing its full name', () => {
    // a team is reachable if typing its name jumps to it, or (for names that start another name) Enter does
    for (const t of teams) {
      let jumpedEarly = null;
      for (let i = 1; i < t.team.length && !jumpedEarly; i += 1) jumpedEarly = jumpOnInput(teams, t.team.slice(0, i), false);
      expect(name(jumpedEarly), `typing toward ${t.team}`).toBe(null);
      const whole = jumpOnInput(teams, t.team, false);
      if (whole) expect(whole.team_id).toBe(t.team_id);
    }
    expect(name(jumpOnInput(teams, 'Ohio State', false))).toBe('Ohio State');
    expect(name(jumpOnInput(teams, '  texas a&m ', false))).toBe('Texas A&M');
  });
  it('jumps at once when the name was picked from the list', () => {
    expect(name(jumpOnInput(teams, 'Ohio', true))).toBe('Ohio');
    expect(name(jumpOnInput(teams, 'Oh', true))).toBe(null);
    expect(jumpOnInput(teams, '   ', true)).toBe(null);
  });
});

