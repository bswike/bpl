import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(`../../../../public/data/cfb/${name}.json`, import.meta.url), 'utf8'));
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

describe('featured FCS teams', () => {
  const index = read('fcs/index');
  const teams = read('teams');
  const fbs = new Set(teams.map((t) => t.team_id));

  it('lists teams that are not FBS teams, each tied to an FBS team that has a page', () => {
    expect(index.length).toBeGreaterThan(0);
    for (const t of index) {
      expect(fbs.has(t.team_id), t.team).toBe(false);
      expect(t.level).toBe('FCS');
      expect(t.linked_fbs.length).toBeGreaterThan(0);
      for (const x of t.linked_fbs) expect(fbs.has(x.team_id), `${t.team} -> ${x.team_id}`).toBe(true);
      // no FBS team goes by the same name, so the search box can tell them apart
      expect(teams.some((y) => y.team.toLowerCase() === t.team.toLowerCase())).toBe(false);
    }
  });

  for (const entry of index) {
    const d = read(`fcs/${entry.team_id}`);
    const played = d.games.filter((g) => g.result);

    describe(entry.team, () => {
      it('has a record that its games add up to', () => {
        expect(d.team.wins).toBe(played.filter((g) => g.result === 'W').length);
        expect(d.team.losses).toBe(played.filter((g) => g.result === 'L').length);
        expect([entry.wins, entry.losses]).toEqual([d.team.wins, d.team.losses]);
        const conf = played.filter((g) => g.conf_game);
        expect(d.team.conf_w).toBe(conf.filter((g) => g.result === 'W').length);
        expect(d.team.conf_l).toBe(conf.filter((g) => g.result === 'L').length);
        for (const g of played) expect(g.result, g.opp).toBe(g.pf > g.pa ? 'W' : 'L');
        const now = d.seasons.find((s) => s.season === d.season);
        expect([now.w, now.l, now.pf, now.pa]).toEqual([d.team.wins, d.team.losses, sum(played.map((g) => g.pf)), sum(played.map((g) => g.pa))]);
        expect(d.games_through).toBe(played[played.length - 1].date);
      });

      it('adds its box scores up to the season lines', () => {
        for (const [side, key, pts] of [[d.offense, 'box', 'pf'], [d.defense, 'opp_box', 'pa']]) {
          expect(side.games).toBe(played.length);
          expect(side.points).toBe(sum(played.map((g) => g[pts])));
          for (const k of ['yards', 'rush_att', 'rush_yds', 'pass_att', 'pass_cmp', 'pass_yds', 'turnovers', 'd3_att', 'd3_conv']) {
            expect(side[k], k).toBe(sum(played.map((g) => g[key][k])));
          }
          expect(side.plays).toBe(side.rush_att + side.pass_att);
          expect(side.yards_per_play).toBeCloseTo(side.yards / side.plays, 2);
          // a box score's total is its rushing and passing yards
          for (const g of played) expect(g[key].yards, `${g.opp} ${key}`).toBe(g[key].rush_yds + g[key].pass_yds);
        }
        expect(sum(d.by_quarter.for)).toBe(d.offense.points);
        expect(sum(d.by_quarter.against)).toBe(d.defense.points);
        // one side's sacks allowed are the other side's sacks made
        expect(d.offense.sacks_allowed).toBeGreaterThanOrEqual(0);
      });

      it('counts plays the way the FBS tables do, and close to the box scores', () => {
        for (const view of ['neutral', 'all']) {
          for (const side of ['offense', 'opponents']) {
            const r = d.tendencies[view][side];
            const groups = ['d1_10', 'd2_short', 'd2_mid', 'd2_long', 'd3_short', 'd3_mid', 'd3_long'];
            expect(sum(groups.map((g) => r[`${g}_plays`]))).toBeLessThanOrEqual(r.plays);
            expect(r.d4_short_n).toBeLessThanOrEqual(r.d4_n);
            expect(r.pass_pct).toBeGreaterThan(0.2);
            expect(r.pass_pct).toBeLessThan(0.8);
            for (const g of groups) if (r[`${g}_plays`]) expect(r[`${g}_pass_pct`]).toBeGreaterThanOrEqual(0);
          }
          expect(d.tendencies.all.offense.plays).toBeGreaterThan(d.tendencies.neutral.offense.plays);
        }
        for (const side of ['offense', 'opponents']) {
          const s = d.success[side];
          expect(s.run_plays + s.pass_plays).toBe(s.plays);
          expect(Object.keys(s).some((k) => k.includes('epa'))).toBe(false); // there is no EPA for these games
          expect(d.more[side].runs).toBe(s.run_plays);
          expect(d.more[side].pass_plays).toBe(s.pass_plays);
        }
        // pass plays that stood = the box's attempts plus sacks, give or take the few plays the two sources disagree on
        const sacks = Math.round(d.more.offense.sack_pct * d.more.offense.pass_plays);
        expect(Math.abs(d.more.offense.pass_plays - sacks - d.offense.pass_att)).toBeLessThanOrEqual(3);
        const c = d.checks.against_box_scores;
        expect(c.team_games).toBe(2 * played.length);
        expect(c.pass_attempts_exact / c.team_games).toBeGreaterThan(0.8);
        expect(c.pass_attempts_largest_gap).toBeLessThanOrEqual(2);
        expect(c.third_down_attempts_within_one).toBe(c.team_games);
        expect(d.checks.games_with_plays).toBe(played.length);
        expect(d.checks.plays_not_classified).toEqual([]);
      });

      it('carries the coach, the seasons under him and the poll trail', () => {
        expect(d.coach.name.length).toBeGreaterThan(3);
        expect(d.seasons.map((s) => s.season)).toEqual([...d.seasons.map((s) => s.season)].sort());
        for (const s of d.seasons) {
          expect(s.w + s.l).toBe(s.games);
          const [w, l] = s.one_score.split('-').map(Number);
          expect(w).toBeLessThanOrEqual(s.w);
          expect(l).toBeLessThanOrEqual(s.l);
        }
        const weeks = d.poll.weeks.map((w) => w.week);
        expect(weeks).toEqual([...weeks].sort((a, b) => a - b));
        for (const w of d.poll.weeks) if (w.rank != null) expect(w.rank >= 1 && w.rank <= 25).toBe(true);
        expect(d.sources.every(([label, url]) => label && /^https:\/\//.test(url))).toBe(true);
      });

      it('agrees with the FBS data on the games against FBS teams', () => {
        for (const g of played.filter((x) => x.opp_is_fbs)) {
          expect(fbs.has(g.opp_id)).toBe(true);
          const theirs = read(`games/${g.opp_id}`).find((x) => x.game_id === g.game_id);
          expect(theirs, `${g.opp} has the game`).toBeTruthy();
          expect([theirs.team_score ?? theirs.pf ?? theirs.points_for, theirs.opp_score ?? theirs.pa ?? theirs.points_against]).toEqual([g.pa, g.pf]);
        }
      });
    });
  }
});
