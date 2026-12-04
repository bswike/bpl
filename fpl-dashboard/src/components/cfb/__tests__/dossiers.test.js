import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(`../../../../public/data/cfb/${name}.json`, import.meta.url), 'utf8'));

// A post-mortem dossier is prose typed by hand into cfb/pipeline/<team>_postmortem.py. The pipeline checks every
// score, spot, name and yardage in it against the play-by-play before it writes the JSON (dossier_check.py).
// The raw feed is not in the repository, so these tests repeat the checks the published file can support:
// every score, EPA figure and "led N%" in the prose against the game's own rows and its scoring plays.
const KEYS = ['dossier', 'loss_dossier', 'escape_dossier'];
const WHEN = /^Q(\d) (\d{1,2}:\d\d)(?: → (?:Q(\d) )?(\d{1,2}:\d\d))?$/;
const PAIR = /(?<![\d:.])(\d{1,3})[–-](\d{1,3})(?![\d:])/g;
const PERIOD = /^\s*(Q[1-4]|(?:first|second|third|fourth)[ -]quarter|(?:first|second) half)/i;
const EPA = /([+−-])(\d+\.\d\d)(?!\d)/g;
const LED = /\b[Ll]ed\b[^.;:!?()]{0,40}?(\d{1,3})%/g;

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
// Position in game time (the clock counts down inside a quarter): later is larger.
const gameTime = (quarter, clock) => {
  const [m, s] = clock.split(':').map(Number);
  return quarter * 10000 - (m * 60 + s);
};

// Points (this team, the opponent) in the quarter or half a phrase names.
function periodPoints(word, lines) {
  const w = word.toLowerCase().replace('-', ' ');
  let lo = w[0] === 'q' ? Number(w[1]) - 1 : ['first', 'second', 'third', 'fourth'].indexOf(w.split(' ')[0]);
  let hi = lo + 1;
  if (w.endsWith('half')) [lo, hi] = w.startsWith('first') ? [0, 2] : [2, 4];
  return lines.map((side) => sum(side.slice(lo, hi)));
}

// What is wrong with the "a–b" pairs, EPA figures and "led N%" of one piece of prose. `allowed` holds the
// scores the piece may quote; a headline, verdict or tag may write a score in either order.
function problems(text, g, allowed, eitherOrder) {
  const out = [];
  const lines = [g.uf_lines ?? g.lsu_lines ?? g.iu_lines, g.opp_lines];
  const turnovers = [g.uf_to ?? g.lsu_to ?? g.iu_to, g.opp_to];
  for (const m of text.matchAll(PAIR)) {
    const pair = [Number(m[1]), Number(m[2])];
    const tail = text.slice(m.index + m[0].length);
    const period = tail.match(PERIOD);
    if (period) {
      const want = periodPoints(period[1], lines);
      if (!same(pair, want)) out.push(`"${m[0]} ${period[1]}": that period was ${want.join('–')}`);
    } else if (/^\s*turnover/.test(tail)) {
      if (!same(pair, turnovers)) out.push(`"${m[0]} turnovers": the box score has ${turnovers.join('–')}`);
    } else if (!allowed.some((s) => same(s, pair) || (eitherOrder && same(s, [pair[1], pair[0]])))) {
      out.push(`"${m[0]}" is not a score this ${eitherOrder ? 'game was ever at' : 'moment could be quoting'}`);
    }
  }
  for (const m of text.matchAll(EPA)) {
    const v = Number(m[2]) * (m[1] === '+' ? 1 : -1);
    if (![g.off_epa, g.def_epa, g.d4_epa].some((x) => Math.abs(v - x) < 0.005)) {
      out.push(`"${m[0]}" is not this game's off (${g.off_epa}), def (${g.def_epa}) or 4th-down (${g.d4_epa}) EPA`);
    }
  }
  for (const m of text.matchAll(LED)) {
    if (Math.abs(Number(m[1]) - g.led_pct * 100) > 0.5 + 1e-9) out.push(`"led ${m[1]}%": the game log has ${(g.led_pct * 100).toFixed(1)}%`);
  }
  return out;
}

describe.each([
  ['florida_postmortem', 8],
  ['lsu_postmortem', 5],
  ['indiana_postmortem', 5],
])('%s dossiers agree with the games they describe', (name, count) => {
  const games = read(name).games.filter((g) => KEYS.some((k) => g[k]));

  it('every dossier game carries its scoring plays, and they add up to the box score', () => {
    expect(games.length).toBe(count);
    for (const g of games) {
      const lines = [g.uf_lines ?? g.lsu_lines ?? g.iu_lines, g.opp_lines];
      expect(Array.isArray(g.scoring) && g.scoring.length > 0, `${g.opp}: scoring`).toBe(true);
      expect(g.scoring.at(-1).slice(2), `${g.opp}: final score`).toEqual([g.pf, g.pa]);
      g.scoring.forEach(([q, clock, us, them], i) => {
        const [pq, pclock, pus, pthem] = g.scoring[i - 1] ?? [1, '15:00', 0, 0];
        expect(gameTime(q, clock) >= gameTime(pq, pclock) && us >= pus && them >= pthem, `${g.opp}: scoring play ${i} runs backwards`).toBe(true);
      });
      lines[0].forEach((_, i) => {
        const last = g.scoring.filter(([q]) => q <= i + 1).at(-1);
        expect(last ? last.slice(2) : [0, 0], `${g.opp}: score after period ${i + 1}`).toEqual(lines.map((side) => sum(side.slice(0, i + 1))));
      });
    }
  });

  it('every score, EPA figure and "led" share in the prose is one the game had', () => {
    const wrong = [];
    for (const g of games) {
      const states = [[0, 0], ...g.scoring.map((s) => s.slice(2))];
      for (const key of KEYS.filter((k) => g[k])) {
        const dos = g[key];
        for (const [label, text] of [['headline', dos.headline], ['verdict', dos.verdict], ...dos.tags.map((t) => ['tag', t])]) {
          wrong.push(...problems(text, g, states, true).map((p) => `${g.opp} · ${label}: ${p}`));
        }
        for (const m of dos.moments) {
          expect(Object.keys(m).sort(), `${g.opp} · ${m.when}: fields`).toEqual(['kind', 'spot', 'text', 'when']);
          const w = m.when.match(WHEN);
          expect(w, `${g.opp}: when "${m.when}"`).not.toBeNull();
          // A moment may quote the score it starts at and any score after it, this team first.
          const start = gameTime(Number(w[1]), w[2]);
          const before = g.scoring.filter(([q, clock]) => gameTime(q, clock) < start).at(-1);
          const allowed = [before ? before.slice(2) : [0, 0], ...g.scoring.filter(([q, clock]) => gameTime(q, clock) >= start).map((s) => s.slice(2))];
          wrong.push(...problems(m.text, g, allowed, false).map((p) => `${g.opp} · ${m.when}: ${p}`));
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe('the dossier checks catch the errors they were written for', () => {
  const g = read('florida_postmortem').games.find((x) => x.game_id === 401856714);
  const states = [[0, 0], ...g.scoring.map((s) => s.slice(2))];

  it('rejects a score South Carolina–Florida was never at, a wrong quarter score and a wrong EPA', () => {
    // The text this page once carried: "trailing just 16–21 early in Q4" and "a 3–17 fourth-quarter collapse".
    expect(problems('trailing just 16–21 early in Q4', g, states, true)).toHaveLength(1);
    expect(problems('a 3–17 fourth-quarter collapse', g, states, true)).toHaveLength(1);
    expect(problems('held them to −0.99 EPA/play', g, states, true)).toHaveLength(1);
    expect(problems('Down 13–31 after driving 62 yards', g, states, false)).toEqual([]);
    expect(problems('a 3–14 third quarter', g, states, true)).toEqual([]);
  });
});
