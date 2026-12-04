// Wording and small rules for the Who played block (WhoPlayed.jsx), kept apart from the component so they can be tested.
// (Not named whoPlayed.js: on a Mac an import of './WhoPlayed' would find that file instead of the component.)
// The labels themselves are made in cfb/pipeline/availability.py; nothing here decides who is a starter.

export const SITE_MARK = { Home: 'vs', Away: '@', Neutral: 'n' };

export const ROLE_HEAD = [
  ['QB', 'Quarterbacks · pass attempts'],
  ['RB', 'Runners · carries'],
  ['REC', 'Receivers · catches'],
  ['DEF', 'Defense · tackles'],
];

/** "Wk 7 @ TEX" */
export const gameLabel = (g) => `${g.week === 'P' ? 'Post' : `Wk ${g.week}`} ${SITE_MARK[g.site]} ${g.opp_abbr}`;

/** The passer who took the game's first dropback (the list is in snap order), or null. */
export const starterOf = (g) => (g.qbs.length ? g.qbs[0].id : null);

/** "-2.9 ± 0.7", signed the way the site's other numbers are */
export const costLabel = (c) => `${c.pts > 0 ? '+' : ''}${c.pts.toFixed(1)} ± ${c.se.toFixed(1)}`;

/** An average at least two standard errors from zero. Anything nearer is printed grey. */
export const costIsClear = (c) => Math.abs(c.pts) >= 2 * c.se;

const share = (x) => `${Math.round(x * 100)}%`;
export const quarter = (q) => (q > 4 ? 'OT' : `Q${q}`);

/** The Out column: games missed in a row from this one ("8+" while he is not back), "left" for a change inside a game. */
export const flagOut = (f) => (f.kind === 'left' ? 'left' : `${f.missed}${f.returned ? '' : '+'}`);

/** What the box scores and the play-by-play show about a flag, with no guess at the reason. */
export function flagDetail(f) {
  if (f.kind === 'left') return `${f.db} of ${f.of} dropbacks, the last in ${quarter(f.q)}; ${f.then} took over`;
  const post = f.bowl ? 'Postseason game. ' : '';
  if (f.pos === 'QB') return `${post}Had led the team in passes ${f.led} straight games${f.for ? `; ${f.for} returned` : ''}`;
  const [who, what] = f.pos === 'RB' ? ['runner', 'carries'] : ['receiver', 'receiving yards'];
  const also = f.also ? `; also the lead receiver (${share(f.also.share)} of receiving yards)` : '';
  return `${post}Lead ${who}: ${share(f.share)} of ${what} to that point${also}`;
}

const VS_PROJ = "Final margin minus this site's projection for the game (Power Model, as it stood before kickoff). FBS opponents only. Not a betting line.";
const PASS_RATE = 'Share of plays that were passes on first and second down in neutral situations (quarters 1-3, score within 14, not the last 2:00 of the half). Blank under 10 such plays.';
const SUCC = 'Share of plays that gained half the yards to go on first down, 70% on second, all of them on third or fourth, or scored.';
const YPP = 'Yards per play: runs and pass plays, sacks included.';

/** Tooltips for the grid's rows, and the same definitions printed under it (phones have no tooltips). */
export const GUIDE = {
  vsProj: VS_PROJ,
  passRate: PASS_RATE,
  succ: SUCC,
  ypp: YPP,
  rows: [
    ['vs Proj', VS_PROJ],
    ['Pass rate', PASS_RATE],
    ['Success rate', SUCC],
    ['Yards/play', YPP],
    ['Established quarterback', 'The same player led the team in pass attempts, with at least half of them, in each of its two previous games. He is flagged the first game he throws no pass and is not named on any snap.'],
    ['Lead runner', 'The season-to-date leader in carries with at least 30% of them, after two games or more, who played the game before.'],
    ['Lead receiver', 'The season-to-date leader in receiving yards with at least 20% of them, same conditions. A receiver held without a catch is not flagged: the play-by-play still names him.'],
    ['Change inside a game', 'One of the team’s quarterbacks took the game’s first dropback and none in the later half of them (10 or more in the game). Wins by 21 or more are left out, since starters are rested in those. No cost is given: starters are often pulled because the game is already going badly.'],
    ['Who gets a row', 'Up to 3 passers, 3 runners, 6 receivers and 12 tacklers by share of the team’s total in the games they played, plus anyone flagged.'],
  ],
};
