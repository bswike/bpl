import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import SortTable from './SortTable';
import { describeForPage, filterTeams, fixed, num, pct, signed, useCfb } from './data';
import { colConf, colNg, colRecord, colT50, colTeam } from './columns';
import { ConfFilter, Counted, Status, ViewLinks } from './ui';

// Signals: second-order numbers worked out from the site's other tables by cfb/pipeline/signals.py (luck, wins against
// roster talent, play-calling leaks, where passing value comes from) and, under Trust, how far each kind of number
// can be trusted. Each column's tooltip is its description in signals.json, so the wording lives in one place.

const VIEWS = [
  ['luck', 'Luck'],
  ['resume', 'Résumé'],
  ['calls', 'Play-calling'],
  ['pass', 'Passing'],
  ['run', 'Rushing'],
  ['trust', 'Trust'],
];
const SORT = { luck: 'luck', resume: 'vspar', calls: 'leak', pass: 'exec', run: 'rml' };

const basisOf = (r) => r.top50_basis;
const points = (x, digits = 1) => (x == null ? '' : signed(x * 100, digits)); // a 0-1 gap shown in percentage points

/** Column builders. tip(key) is that signal's description from the data file. */
function viewCols(view, tip) {
  const col = (key, label, group, field, render, extra) => ({
    key, label, group, desc: true, title: tip(field), value: (r) => r[field] ?? null, render: (r) => render(r[field], r), ...extra,
  });
  const wl = colRecord('wl', 'W-L', 'wins', 'losses');
  if (view === 'luck') {
    const g = 'Record against play';
    return [
      wl,
      col('pl', 'Played like', g, 'played_like', (v) => fixed(v)),
      col('luck', 'Luck', g, 'luck', (v) => signed(v), { rank: true }),
      col('xm', 'By margin', g, 'xw_margin', (v) => fixed(v)),
      col('xc', 'By clock', g, 'xw_clock', (v) => fixed(v)),
      { ...colNg, group: 'Margin' },
      col('gti', 'Garbage', 'Margin', 'gti', (v) => signed(v)),
      col('ee', 'Early edge', 'Margin', 'early_edge', (v) => signed(v)),
      { key: 'nt', label: 'Never trailed', group: 'Wins', desc: true, title: 'Wins in which the team was never behind', value: (r) => r.games_never_trailed },
      col('sw', 'Stress', 'Wins', 'stress_wins', num),
      col('sg', 'Games', '10+ pt swings', 'swing_games', num),
      col('sn', 'Net', '10+ pt swings', 'swing_net', (v) => (v == null ? '' : signed(v, 0))),
    ];
  }
  if (view === 'resume') {
    const roster = 'Roster talent';
    const ranked = 'Wins over AP-ranked';
    const espn = 'ESPN';
    return [
      wl,
      { key: 'tal', label: 'Talent', group: roster, title: '247Sports Team Talent Composite rank (preseason roster talent)', value: (r) => r.talent_rank ?? null },
      col('par', 'Par', roster, 'par_wins', (v) => fixed(v)),
      col('vspar', 'vs Par', roster, 'wins_vs_par', (v) => signed(v), { rank: true }),
      colRecord('t1', 'vs Top 25', 'vs_talent_t1_w', 'vs_talent_t1_l', { group: roster, title: 'Record against rosters in the top 25 of the talent composite' }),
      { key: 'rw', label: 'Ever', group: ranked, desc: true, title: 'Wins over opponents AP-ranked at least once this season', value: (r) => r.vs_ap_ranked_w },
      { key: 'cw', label: 'Still', group: ranked, desc: true, title: 'Wins over opponents ranked in the latest poll', value: (r) => r.vs_cur_ranked_w },
      col('ex', 'Expired', ranked, 'expired_ranked_wins', num),
      col('fpi', 'FPI', espn, 'fpi', (v) => fixed(v)),
      col('fpir', 'FPI rk', espn, 'fpi_rank', num, { desc: false }),
      col('sor', 'SOR rk', espn, 'sor_rank', num, { desc: false }),
      col('fms', 'FPI−SOR', espn, 'fpi_minus_sor', (v) => (v == null ? '' : signed(v, 0))),
      col('flg', 'Less garbage', espn, 'fpi_less_garbage', (v) => fixed(v)),
      col('flgr', 'Rk', espn, 'fpi_less_garbage_rank', num, { desc: false }),
    ];
  }
  if (view === 'calls') {
    const first = '1st & 10';
    const short = '3rd/4th & 1-2';
    const third = '3rd down';
    const all = 'All plays';
    return [
      col('d1r', 'Run succ%', first, 'd1_run_succ', pct),
      col('d1p', 'Pass succ%', first, 'd1_pass_succ', pct),
      col('d1m', 'Pass rate', first, 'd1_pass_rate', pct),
      // most offenses leak by passing too little, so only the other kind is marked
      col('leak', 'Leak', first, 'first_down_leak', (v, r) => (
        <>{fixed(v * 100)}{r.first_down_better === 'run' && <small className="conf-rec"> run</small>}</>
      ), { rank: true }),
      col('sp', 'Pass rate', short, 'short_pass_rate', (v, r) => <Counted n={r.short_n} what="snaps">{pct(v)}</Counted>),
      col('tax', 'Tax', short, 'short_pass_tax', (v) => fixed(v * 100), { rank: true }),
      col('go', 'Go%', '4th & 1-2', 'd4_short_go_pct', (v, r) => <Counted n={r.d4_short_n} what="4th downs">{pct(v)}</Counted>),
      col('d3', 'Conv%', third, 'd3_conv_pct', pct),
      col('d3x', 'Expected', third, 'd3_expected', pct),
      col('d3l', 'Luck', third, 'third_down_luck', (v) => points(v), { rank: true }),
      col('succ', 'Succ%', all, 'succ_pct', pct),
      col('epa', 'EPA/play', all, 'epa', (v) => signed(v, 2)),
      col('boom', 'Boom', all, 'boom', (v) => signed(v, 2), { rank: true }),
    ];
  }
  if (view === 'pass') {
    const all = 'All throws';
    const behind = 'Behind the line';
    const deep = '20+ yards';
    return [
      col('pepa', 'EPA/att', all, 'pass_epa', (v) => signed(v, 2)),
      col('mix', 'Mix', all, 'pass_mix', (v) => signed(v, 2)),
      col('exec', 'Execution', all, 'pass_exec', (v) => signed(v, 2), { rank: true }),
      col('bs', 'Share', behind, 'behind_share', pct),
      col('be', 'EPA/att', behind, 'behind_epa', (v) => signed(v, 2)),
      col('bc', 'Cost', behind, 'behind_cost', (v) => fixed(v, 2), { rank: true }),
      col('ds', 'Share', deep, 'deep_share', pct),
      col('da', 'Att', deep, 'deep_att', num),
      col('dc', 'Cmp%', deep, 'deep_cmp_pct', (v, r) => <Counted n={r.deep_att} what="throws">{pct(v)}</Counted>),
      col('dp', 'Padded', deep, 'deep_cmp_padded', pct),
      col('de', 'Share of EPA', deep, 'deep_epa_share', (v) => (v == null ? '' : `${Math.round(v * 100)}%`)),
    ];
  }
  const line = 'Line or runner';
  const qb = 'Quarterback runs';
  return [
    col('ly', 'Line Y', line, 'line_ypc', (v) => fixed(v, 2)),
    col('hy', 'Hilite Y', line, 'hilite_ypo', (v) => fixed(v, 2)),
    col('rml', 'Runner−line', line, 'runner_minus_line', (v) => signed(v, 2), { rank: true }),
    col('qs', 'Share', qb, 'qb_share', pct),
    col('qe', 'EPA/C', qb, 'qb_epa', (v) => signed(v, 2)),
    col('qv', 'Adds/carry', qb, 'qb_carry_value', (v) => signed(v, 2)),
    col('oe', 'EPA/C', 'Everyone else', 'back_epa', (v) => signed(v, 2)),
    col('ov', 'Adds/carry', 'Everyone else', 'back_carry_value', (v) => signed(v, 2)),
  ];
}

const NOTES = {
  luck: (s) => `Played like = the wins a team's non-garbage margin and its time in the lead predict. Luck = wins minus that; one standard deviation is ${s.constants.luck_sd} wins, and it has not carried into the next season. Garbage = garbage-time points per game. Net = comeback wins from 10+ down minus blown leads of 10+.`,
  resume: () => 'Par = the wins rosters of this talent tier usually get against the same tiers of opponent this season. Expired = wins over teams that were AP-ranked at some point but are not in the latest poll. FPI−SOR: positive means the record is ahead of the team.',
  calls: () => 'Leak = the gap between pass and run success on 1st & 10, times how often the offense calls the worse one: passing too little, or running too little where marked “run”. Tax = the conversion rate given up by passing on 3rd or 4th & 1-2, at the FBS rates below. 3rd-down luck = conversion rate against what 1st-down success predicts. Boom = EPA per play beyond what the success rate predicts.',
  pass: () => 'Mix = what the choice of throw depths is worth; Execution = what the results at each depth are worth. Cost = what throws at or behind the line (screens, swing passes and checkdowns together) give up against the team’s other throws, per attempt. Padded = deep completion rate with league-average throws added.',
  run: () => 'Runner−line = highlight yards minus line yards, each in standard deviations: positive means the ground game leans on long runs, negative on the blocking. QB runs are scrambles and designed runs together.',
};

function Trust({ s }) {
  const c = s.luck_carry;
  const pc = (x) => `${Math.round(x * 100)}%`;
  return (
    <>
      <h3>How far to trust a rate</h3>
      <p className="note">
        Noise = the share of the spread between teams that chance alone would produce at a typical season’s sample. Ballast = how many
        league-average attempts to add to a team’s line so that half of what is left is signal: padded rate = (successes + ballast ×
        league rate) ÷ (attempts + ballast).
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr><th className="l">Stat</th><th>Typical sample</th><th>League rate</th><th>Noise</th><th>Ballast</th></tr>
          </thead>
          <tbody>
            {s.noise.map((r) => (
              <tr key={r.key}>
                <td className="l">{r.label}</td>
                <td>{r.sample}</td>
                <td>{pct(r.league_rate)}</td>
                <td>{pc(r.noise)}</td>
                <td>{r.ballast ?? <span className="muted" title="Nearly all noise: no sensible ballast">–</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>What carries into next season</h3>
      <p className="note">
        Averages over {c.pairs} pairs of consecutive seasons, {c.first_season}–{c.last_season}. Repeats = how closely a team’s number one
        year tracks the same number the next (1 = exactly, 0 = not at all). Explains = how much of next year’s win % it accounts for.
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr><th className="l">This season’s</th><th>Repeats (r)</th><th>Explains next year’s win % (R²)</th></tr>
          </thead>
          <tbody>
            {s.carry_over.map((r) => (
              <tr key={r.key}>
                <td className="l">{r.label}</td>
                <td>{fixed(r.repeats_r, 2)}</td>
                <td>{fixed(r.next_win_pct_r2, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">
        The luckiest fifth of teams won {pc(c.luckiest_fifth.win_pct)} of their games and {pc(c.luckiest_fifth.next_win_pct)} the next
        year; {pc(c.luckiest_fifth.won_less_next)} of them won less. The unluckiest fifth went from {pc(c.unluckiest_fifth.win_pct)} to{' '}
        {pc(c.unluckiest_fifth.next_win_pct)}, and {pc(c.unluckiest_fifth.won_more_next)} won more. {c.note}
      </p>
    </>
  );
}

function ParTable({ par }) {
  return (
    <>
      <h3>Par by roster talent</h3>
      <p className="note">This season’s win rate for a roster in each 247 talent tier (rows) against opponents in each tier (columns). The 76+ column includes FCS opponents.</p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr><th className="l">Roster</th>{par.tiers.map((t) => <th key={t}>vs {t}</th>)}</tr>
          </thead>
          <tbody>
            {par.tiers.map((t, i) => (
              <tr key={t}>
                <td className="l">{t}</td>
                {par.win_rate[i].map((v, j) => <td key={j} title={par.record[i][j]}>{Math.round(v * 100)}% <span className="rk">{par.record[i][j]}</span></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const DEPTHS = [['behind', 'Behind the line'], ['short', '1-9 yards'], ['mid', '10-19 yards'], ['deep', '20+ yards']];

function DepthTable({ depth }) {
  return (
    <>
      <h3>The average FBS team by throw depth</h3>
      <p className="note">What Mix and Execution are measured against.</p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr><th className="l">Depth</th><th>Share of throws</th><th>EPA/att</th><th>Completed</th></tr>
          </thead>
          <tbody>
            {DEPTHS.map(([k, label]) => (
              <tr key={k}>
                <td className="l">{label}</td>
                <td>{pct(depth[k].share)}%</td>
                <td>{signed(depth[k].epa, 2)}</td>
                <td>{pct(depth[k].cmp)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ShortTable({ rows }) {
  const rate = (v, n) => <>{pct(v)}% <span className="rk">{n.toLocaleString('en-US')}</span></>;
  return (
    <>
      <h3>Run or pass on 3rd or 4th & short</h3>
      <p className="note">
        How often FBS offenses convert each way, with the plays in grey. The tax charges each pass play the gap at its distance; a
        team’s own gap is too noisy to use.
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr><th className="l">To go</th><th>Pass rate</th><th>Runs convert</th><th>Passes convert</th><th title="Run conversion rate minus pass conversion rate, in points">Gap</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.to_go}>
                <td className="l">{r.to_go}</td>
                <td>{pct(r.pass_rate)}%</td>
                <td>{rate(r.run_conv, r.runs)}</td>
                <td>{rate(r.pass_conv, r.passes)}</td>
                <td>{fixed(r.gap * 100)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default function Signals() {
  const [params] = useSearchParams();
  const view = VIEWS.some(([k]) => k === params.get('view')) ? params.get('view') : 'luck';
  const { data, error } = useCfb('teams', 'signals');

  const s = data?.signals;
  const columns = useMemo(() => {
    if (!s || view === 'trust') return [];
    return [colT50(basisOf), colTeam, colConf(), ...viewCols(view, (key) => describeForPage(s.columns[key]))];
  }, [s, view]);
  // each row is the team's identity and season numbers (teams.json) with its signals laid over them
  const all = useMemo(() => {
    if (!data) return [];
    const teams = new Map(data.teams.map((t) => [t.team_id, t]));
    return data.signals.teams.map((r) => ({ ...teams.get(r.team_id), ...r }));
  }, [data]);

  if (!data) return <Status error={error} />;
  return (
    <>
      <h2>Signals</h2>
      <ViewLinks views={VIEWS} view={view} />
      {view === 'trust' ? <Trust s={s} /> : (
        <>
          <ConfFilter />
          <p className="note">{NOTES[view](s)}</p>
          <SortTable
            key={params.toString()}
            columns={columns}
            rows={filterTeams(all, params)}
            rankRows={all}
            defaultSort={{ key: SORT[view], dir: 'desc' }}
          />
          {view === 'resume' && <ParTable par={s.par} />}
          {view === 'calls' && <ShortTable rows={s.short_yardage} />}
          {view === 'pass' && <DepthTable depth={s.depth} />}
        </>
      )}
    </>
  );
}
