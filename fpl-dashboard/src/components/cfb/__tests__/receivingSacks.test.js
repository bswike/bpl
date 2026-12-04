import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { PLAYER_SHARDS } from '../data.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../../../public/data/cfb/${name}.json`, import.meta.url), 'utf8'));

const meta = read('meta');
const teams = read('teams');
const teamIds = teams.map((t) => t.team_id).sort();
const gamesOf = new Map(teams.map((t) => [t.team_id, t.wins + t.losses]));
const isRate = (x) => x === null || (x >= 0 && x <= 1);
const shards = new Map();
const playerPage = (id) => {
  const k = id % PLAYER_SHARDS;
  if (!shards.has(k)) shards.set(k, read(`players/${k}`));
  return shards.get(k)[String(id)];
};
const hasPlayerPage = (id) => playerPage(id) != null;
const BUCKETS = ['behind', 'short', 'mid', 'deep'];

describe('receivers data (the Receivers view of /cfb/passing)', () => {
  const rows = read('receiving_players');
  const m = meta.receiving;

  it('has every column the view shows, for players of FBS teams who have a page', () => {
    expect(rows.length).toBeGreaterThan(300);
    expect(new Set(rows.map((r) => r.athlete_id)).size).toBe(rows.length);
    for (const r of rows) {
      expect(gamesOf.has(r.team_id), `${r.player} team`).toBe(true);
      expect(hasPlayerPage(r.athlete_id), `${r.player} has no player page`).toBe(true);
      expect(typeof r.pos === 'string' && r.pos.length > 0, `${r.player} pos`).toBe(true);
      for (const k of ['games', 'tgt', 'rec', 'yds', 'td', 'depth_tgt', ...BUCKETS.map((b) => `${b}_tgt`)]) expect(Number.isInteger(r[k]), `${r.player} ${k}`).toBe(true);
      for (const k of ['tgt_share', 'catch_pct', ...BUCKETS.flatMap((b) => [`${b}_share`, `${b}_catch_pct`])]) expect(isRate(r[k]), `${r.player} ${k}`).toBe(true);
      for (const k of ['ypt', 'epa', 'catch_oe', 'adot', 'yac']) expect(typeof r[k], `${r.player} ${k}`).toBe('number');
    }
  });

  it('adds up: catches within targets, buckets within the targets that have a depth', () => {
    for (const r of rows) {
      expect(r.rec).toBeLessThanOrEqual(r.tgt);
      expect(r.td).toBeLessThanOrEqual(r.rec);
      expect(r.catch_pct).toBeCloseTo(r.rec / r.tgt, 3);
      expect(r.depth_tgt).toBeLessThanOrEqual(r.tgt);
      expect(BUCKETS.reduce((s, b) => s + r[`${b}_tgt`], 0)).toBe(r.depth_tgt);
      expect(BUCKETS.reduce((s, b) => s + r[`${b}_share`], 0)).toBeCloseTo(1, 2);
      expect(r.tgt_share).toBeGreaterThan(0);
      expect(r.games).toBeLessThanOrEqual(gamesOf.get(r.team_id));
    }
  });

  it('lists only receivers with the minimum targets per team game', () => {
    expect(m.min_targets_per_team_game).toBeGreaterThan(0);
    for (const r of rows) expect(r.tgt, r.player).toBeGreaterThanOrEqual(m.min_targets_per_team_game * gamesOf.get(r.team_id));
  });

  it('still describes the feed as the page does: no interception names a receiver, most incompletions do', () => {
    expect(m.interceptions_with_a_target).toBe(0);
    expect(m.incompletions_with_a_target / m.incompletions).toBeGreaterThan(0.9);
    expect(m.completions_with_a_receiver / m.completions).toBeGreaterThan(0.99);
    expect(m.box_score_check.player_games_within_one_catch).toBeGreaterThan(0.98);
  });
});

describe('sacks data (/cfb/sacks)', () => {
  const m = meta.sacks;
  const SITUATIONS = ['early', 'third', 'long', 'late'];
  const counts = ['games', 'plays', 'sacks', 'fum', 'fum_lost', ...SITUATIONS.map((k) => `${k}_plays`)];
  const rates = ['sack_pct', ...SITUATIONS.map((k) => `${k}_sack_pct`)];
  const checkRow = (r, who) => {
    for (const k of counts) expect(Number.isInteger(r[k]), `${who} ${k}`).toBe(true);
    for (const k of rates) expect(isRate(r[k]), `${who} ${k}`).toBe(true);
    expect(r.sacks).toBeLessThanOrEqual(r.plays);
    expect(r.sack_pct).toBeCloseTo(r.sacks / r.plays, 3);
    expect(r.early_plays + r.third_plays).toBe(r.plays);
    expect(r.long_plays).toBeLessThanOrEqual(r.third_plays);
    expect(r.late_plays).toBeLessThanOrEqual(r.plays);
    expect(r.fum_lost).toBeLessThanOrEqual(r.fum);
    expect(r.fum).toBeLessThanOrEqual(r.sacks);
    expect(Math.abs(r.sack_oe)).toBeLessThan(1);
    expect(r.epa_pg).toBeLessThanOrEqual(0.5); // sacks cost the offense; a small positive is possible only with almost none
    expect(r.yds_per_sack === null || r.yds_per_sack > 0, `${who} yds_per_sack`).toBe(true);
  };

  for (const side of ['offense', 'defense']) {
    it(`${side}: one row per FBS team with every column the page shows`, () => {
      const rows = read(`sacks_${side}`);
      expect(rows.map((r) => r.team_id).sort()).toEqual(teamIds);
      for (const r of rows) {
        checkRow(r, r.team);
        expect(r.games).toBe(gamesOf.get(r.team_id));
      }
      // sack rate over expected is measured against every pass play in these games, so across FBS teams it sits near zero
      const plays = rows.reduce((s, r) => s + r.plays, 0);
      expect(Math.abs(rows.reduce((s, r) => s + r.sack_oe * r.plays, 0) / plays)).toBeLessThan(0.005);
    });
  }

  it('quarterbacks: the same columns, the minimum pass plays, and a player page', () => {
    const rows = read('sacks_passers');
    expect(rows.length).toBeGreaterThan(100);
    expect(new Set(rows.map((r) => r.athlete_id)).size).toBe(rows.length);
    for (const r of rows) {
      checkRow(r, r.player);
      expect(r.plays, r.player).toBeGreaterThanOrEqual(m.min_pass_plays_per_team_game * gamesOf.get(r.team_id));
      expect(r.games).toBeLessThanOrEqual(gamesOf.get(r.team_id));
      expect(hasPlayerPage(r.athlete_id), `${r.player} has no player page`).toBe(true);
    }
  });

  it('defenders: half-sack credits that fit inside their team’s total', () => {
    const rows = read('sacks_players');
    const teamSacks = new Map(read('sacks_defense').map((r) => [r.team_id, r.sacks]));
    expect(rows.length).toBeGreaterThan(200);
    expect(new Set(rows.map((r) => r.athlete_id)).size).toBe(rows.length);
    const byTeam = new Map();
    for (const r of rows) {
      expect(r.sacks, r.player).toBeGreaterThanOrEqual(m.min_sacks);
      expect(Number.isInteger(r.sacks * 2), `${r.player} sacks`).toBe(true);
      expect(Number.isInteger(r.solo) && r.solo <= r.sacks, `${r.player} solo`).toBe(true);
      for (const k of ['third', 'late', 'fum']) expect(r[k] >= 0 && r[k] <= r.sacks, `${r.player} ${k}`).toBe(true);
      expect(r.games >= 1 && r.games <= gamesOf.get(r.team_id), `${r.player} games`).toBe(true);
      expect(typeof r.pos).toBe('string');
      expect(hasPlayerPage(r.athlete_id), `${r.player} has no player page`).toBe(true);
      byTeam.set(r.team_id, (byTeam.get(r.team_id) || 0) + r.sacks);
    }
    for (const [team, credited] of byTeam) expect(credited, `team ${team}`).toBeLessThanOrEqual(teamSacks.get(team));
  });

  it('still matches the box scores as closely as the page says', () => {
    expect(m.box_score_check.team_games_within_one).toBeGreaterThan(0.98);
    expect(m.box_score_check.their_seasons_within_one).toBeGreaterThan(0.95);
    expect(m.sacks_from_intentional_grounding).toBeLessThan(m.sacks * 0.05);
  });
});

describe('touchdowns the feed marks as wiped out by a penalty (pipeline/wiped.py)', () => {
  const w = meta.wiped_by_penalty;

  it('agrees with the scoreboard on every touchdown it counts and every one it leaves out', () => {
    expect(w.counted_as_standing + w.left_wiped_out).toBe(w.touchdowns_marked_wiped_out);
    expect(w.standing_whose_points_stayed_on_the_scoreboard).toBe(w.counted_as_standing);
    expect(w.left_wiped_out_whose_points_stayed_on_the_scoreboard).toBe(0);
    expect(Object.values(w.standing_by_type).reduce((s, n) => s + n, 0)).toBe(w.counted_as_standing);
  });

  it('leaves almost no listed receiver short of the touchdown catches in his box scores', () => {
    // with the feed's flag taken as it comes, a flag on the extra point dropped the touchdown: 13 of 461 were one short
    const rows = read('receiving_players');
    const boxTds = (r) => Number(playerPage(r.athlete_id)?.seasons.find((s) => s.season === meta.season)?.cats?.receiving?.total?.[3]);
    const compared = rows.filter((r) => Number.isFinite(boxTds(r)));
    expect(compared.length).toBeGreaterThan(rows.length * 0.95);
    const short = compared.filter((r) => r.td < boxTds(r));
    expect(short.length, short.map((r) => r.player).join(', ')).toBeLessThanOrEqual(rows.length * 0.01);
  });
});
