import { useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import SortTable from './SortTable';
import { filterTeams, fixed, fmtDate, isValidId, num, pct, rec, recKey, signed, useCfb } from './data';
import { colConf, colRecord, colTeam } from './columns';
import { eyeTestClash } from './eyeTestModel';
import { predictMatchup } from './powerModel';
import { ConfFilter, Status, TeamLink, ViewLinks } from './ui';

const VIEWS = [
  ['overview', 'Eye Test'],
  ['fun', 'Fun offenses'],
  ['havoc', 'Strip-sack & havoc'],
  ['clutch', 'Clutch lab'],
  ['clash', 'Eye-test matchup'],
];

const colEyeRk = {
  key: 'erk',
  label: 'Rk',
  title: 'Eye-Test / Playoff DNA rank (35% Fun Offense + 35% Strip-Sack Havoc + 30% Process Clutch)',
  value: (r) => r.eye_rank,
  render: (r) => r.eye_rank,
  sticky: '0',
};

function edgeCls(v, tol = 0.15) {
  if (v == null || Math.abs(v) < tol) return 'muted';
  return v > 0 ? 'win' : 'loss';
}

function overviewCols() {
  return [
    colEyeRk,
    colTeam,
    colConf(),
    colRecord('wl', 'W-L', 'wins', 'losses', { title: 'Overall regular-season record' }),
    {
      key: 'grade',
      label: 'Grade',
      group: 'Eye Test',
      desc: true,
      title: 'Combined Eye-Test / Playoff DNA grade (0–100 scale, FBS avg 50): 35% Fun Offense + 35% Strip-Sack Havoc Defense + 30% Process Clutch',
      value: (r) => r.eye_grade,
      render: (r) => <b>{fixed(r.eye_grade, 1)}</b>,
    },
    {
      key: 'arch',
      label: 'Archetype',
      group: 'Eye Test',
      left: true,
      title: 'Team identity badge based on Fun Offense, Strip-Sack Havoc, Process Clutch, and 1-score volatility',
      value: (r) => r.archetype,
      render: (r) => <span className="et-badge" title={r.archetype_desc}>{r.archetype}</span>,
    },
    {
      key: 'fun',
      label: 'Fun Off',
      group: 'Three pillars (z)',
      desc: true,
      rank: true,
      title: 'Fun Offense z-score: explosive runs, deep shots, pass execution, Boom upside, pace, 4th-down aggression, QB run dynamism, and overall offensive firepower',
      value: (r) => r.fun_z,
      render: (r) => signed(r.fun_z, 2),
    },
    {
      key: 'hav',
      label: 'Havoc Def',
      group: 'Three pillars (z)',
      desc: true,
      rank: true,
      title: 'Strip-Sack / Havoc Defense z-score: opponent-adjusted Sacks, TFL, QB Hurries, Pass Deflections, forced INTs, explosive-play suppression, and defensive TDs',
      value: (r) => r.havoc_z,
      render: (r) => signed(r.havoc_z, 2),
    },
    {
      key: 'clu',
      label: 'Clutch DNA',
      group: 'Three pillars (z)',
      desc: true,
      rank: true,
      title: 'Process Clutch z-score (repeatable final-4-minute skill): opponent-adjusted 2-min passing Off & Def, 4-min short-run clock icing, kicking/ST, and penalty discipline',
      value: (r) => r.proc_clutch_z,
      render: (r) => signed(r.proc_clutch_z, 2),
    },
    {
      key: 'ava',
      label: 'Avalanche',
      group: 'Profile',
      desc: true,
      title: 'Fun Offense + Havoc Defense blend: teams that can score fast, force obvious passing downs, and snowball a big game in minutes',
      value: (r) => r.avalanche_z,
      render: (r) => signed(r.avalanche_z, 2),
    },
    {
      key: 'os',
      label: '1-Score',
      group: 'Profile',
      desc: true,
      title: 'Record in 1-score games (final margin within 8 points)',
      value: (r) => recKey(r.os_w, r.os_l),
      render: (r) => rec(r.os_w, r.os_l),
    },
    {
      key: 'up',
      label: 'Max +',
      group: 'Profile',
      desc: true,
      title: 'Single-game upside ceiling: largest positive margin above Power Model expectation in any 2026 FBS game',
      value: (r) => r.max_upside,
      render: (r) => signed(r.max_upside, 0),
    },
    {
      key: 'prk',
      label: 'Pwr rk',
      group: 'vs Power Model',
      title: 'Serious 4-layer Power Model rank',
      value: (r) => r.power_rank,
      render: (r) => r.power_rank,
    },
    {
      key: 'gap',
      label: 'Eye−Pwr',
      group: 'vs Power Model',
      desc: true,
      title: 'Power Model rank minus Eye-Test rank (positive = Eye Test loves this team MORE than the serious Power Model)',
      value: (r) => r.eye_vs_pwr,
      render: (r) => <span className={edgeCls(r.eye_vs_pwr, 5)}>{signed(r.eye_vs_pwr, 0)}</span>,
    },
  ];
}

function funCols() {
  return [
    { key: 'frk', label: 'Rk', title: 'Fun Offense rank', value: (r) => r.fun_rank, render: (r) => r.fun_rank, sticky: '0' },
    colTeam,
    colConf(),
    { key: 'fun', label: 'Fun (z)', group: 'Fun Offense', desc: true, title: 'Fun Offense composite z-score', value: (r) => r.fun_z, render: (r) => <b>{signed(r.fun_z, 2)}</b> },
    { key: 'expl', label: 'Expl Run%', group: 'Explosiveness', desc: true, rank: true, title: 'Share of carries gaining 10+ yards', value: (r) => r.expl_r, render: (r) => `${pct(r.expl_r)}%` },
    { key: 'hy', label: 'Hilite Y/O', group: 'Explosiveness', desc: true, title: 'Highlight yards per opportunity (yards added by the runner past the offensive line on 4+ yard runs)', value: (r) => r.hilite_ypo, render: (r) => fixed(r.hilite_ypo, 2) },
    { key: 'deep', label: 'Deep 20+%', group: 'Vertical passing', desc: true, rank: true, title: 'Share of passing attempts aimed 20+ air yards downfield', value: (r) => r.deep_share, render: (r) => `${pct(r.deep_share)}%` },
    { key: 'pexec', label: 'Pass Exec', group: 'Vertical passing', desc: true, rank: true, title: 'Passing EPA/att above FBS average given throw depth mix', value: (r) => r.pass_exec, render: (r) => signed(r.pass_exec, 2) },
    { key: 'boom', label: 'Boom', group: 'Vertical passing', desc: true, title: 'Offensive EPA/play beyond what success rate predicts (big-play fireworks)', value: (r) => r.boom, render: (r) => signed(r.boom, 2) },
    { key: 'pace', label: 'Plays/G', group: 'Tempo & guts', desc: true, title: 'Average offensive plays per game', value: (r) => r.pace, render: (r) => fixed(r.pace, 1) },
    { key: 'go', label: '4th Go%', group: 'Tempo & guts', desc: true, title: 'Share of 4th & 1-2 situations where the offense went for it', value: (r) => r.d4_go, render: (r) => `${pct(r.d4_go)}%` },
    { key: 'qb', label: 'QB Run%', group: 'Tempo & guts', desc: true, title: 'Share of carries by quarterbacks (designed runs + scrambles)', value: (r) => r.qb_share, render: (r) => `${pct(r.qb_share)}%` },
    { key: 'prk', label: 'Pwr rk', group: 'Context', title: 'Overall Power Model rank', value: (r) => r.power_rank, render: (r) => r.power_rank },
  ];
}

function havocCols() {
  return [
    { key: 'hrk', label: 'Rk', title: 'Strip-Sack / Havoc Defense rank', value: (r) => r.havoc_rank, render: (r) => r.havoc_rank, sticky: '0' },
    colTeam,
    colConf(),
    { key: 'hav', label: 'Havoc (z)', group: 'Havoc Defense', desc: true, title: 'Composite Strip-Sack / Havoc Defense z-score (opponent-adjusted Havoc, Sacks, TFL, PD, Boom denial, Def TDs)', value: (r) => r.havoc_z, render: (r) => <b>{signed(r.havoc_z, 2)}</b> },
    { key: 'ahav', label: 'Adj Hav%', group: 'Opponent-adjusted / snap', desc: true, rank: true, title: 'Opponent-adjusted disruptive plays per snap: (Sacks + TFL + PD + 0.5·Hurries + INT) / plays vs an average offense', value: (r) => r.adj_hav_def, render: (r) => `${pct(r.adj_hav_def)}%` },
    { key: 'asck', label: 'Adj Sack%', group: 'Opponent-adjusted / snap', desc: true, rank: true, title: 'Opponent-adjusted sack rate per defensive snap', value: (r) => r.adj_sack_def, render: (r) => `${pct(r.adj_sack_def)}%` },
    { key: 'atfl', label: 'Adj TFL%', group: 'Opponent-adjusted / snap', desc: true, rank: true, title: 'Opponent-adjusted tackles-for-loss rate per defensive snap', value: (r) => r.adj_tfl_def, render: (r) => `${pct(r.adj_tfl_def)}%` },
    { key: 'sck', label: 'Sacks', group: 'Season box totals', desc: true, title: 'Total defensive sacks recorded in box scores', value: (r) => r.sacks, render: (r) => fixed(r.sacks, 0) },
    { key: 'tfl', label: 'TFL', group: 'Season box totals', desc: true, title: 'Total tackles for loss recorded in box scores', value: (r) => r.tfl, render: (r) => fixed(r.tfl, 0) },
    { key: 'hur', label: 'Hurries', group: 'Season box totals', desc: true, title: 'Total QB hurries recorded in box scores', value: (r) => r.hurries, render: (r) => num(r.hurries) },
    { key: 'pd', label: 'PD', group: 'Season box totals', desc: true, title: 'Total passes defended / breakups', value: (r) => r.pd, render: (r) => num(r.pd) },
    { key: 'ints', label: 'INT', group: 'Season box totals', desc: true, title: 'Interceptions forced', value: (r) => r.ints_forced, render: (r) => num(r.ints_forced) },
    { key: 'dtd', label: 'Def TD', group: 'Season box totals', desc: true, title: 'Defensive touchdowns scored', value: (r) => r.def_td, render: (r) => num(r.def_td) },
    { key: 'tor', label: 'TO%', group: 'Season box totals', desc: true, title: 'Raw takeaways per defensive snap (INT + opponent fumbles lost)', value: (r) => r.to_rate, render: (r) => `${pct(r.to_rate)}%` },
    { key: 'prot', label: 'OL Prot rk', group: 'Own O-Line', title: 'How well this team’s own offense protects against havoc & sacks (1 = best protection)', value: (r) => r.prot_rank, render: (r) => `#${r.prot_rank}` },
  ];
}

function clutchCols() {
  return [
    { key: 'crk', label: 'Rk', title: 'Process Clutch rank (built to win the final 4 minutes)', value: (r) => r.clutch_rank, render: (r) => r.clutch_rank, sticky: '0' },
    colTeam,
    colConf(),
    { key: 'pc', label: 'Process (z)', group: 'Final-4-min DNA (repeatable)', desc: true, title: 'Repeatable Process Clutch z-score: 2-min passing Off & Def, 4-min short-run clock icing, FG/ST, and penalty discipline', value: (r) => r.proc_clutch_z, render: (r) => <b>{signed(r.proc_clutch_z, 2)}</b> },
    { key: 'o2m', label: '2-Min Off', group: 'Final-4-min DNA (repeatable)', desc: true, title: 'Opponent-adjusted Medium + Long Pass offensive EPA/play (must-pass situations)', value: (r) => r.off_2min, render: (r) => signed(r.off_2min, 2) },
    { key: 'd2m', label: '2-Min Def', group: 'Final-4-min DNA (repeatable)', desc: true, title: 'Opponent-adjusted Medium + Long Pass defensive EPA prevented + pass-rush pressure (positive = better defense)', value: (r) => r.def_2min, render: (r) => signed(r.def_2min, 2) },
    { key: 'ice', label: '4-Min Ice%', group: 'Final-4-min DNA (repeatable)', desc: true, title: 'Opponent-adjusted Short Run success rate above FBS average (converting 3rd-and-short to ice the clock)', value: (r) => r.off_ice, render: (r) => `${signed(r.off_ice * 100, 1)}%` },
    { key: 'st', label: 'ST', group: 'Final-4-min DNA (repeatable)', desc: true, title: 'Empirical-Bayes kicking (FG% over expected) and punting score', value: (r) => r.st_sc, render: (r) => signed(r.st_sc, 2) },
    { key: 'os', label: '1-Score', group: 'Scoreboard outcomes (noisy)', desc: true, title: 'Record in 1-score games (final margin within 8 pts)', value: (r) => recKey(r.os_w, r.os_l), render: (r) => rec(r.os_w, r.os_l) },
    { key: 'cq4', label: 'Close Q4', group: 'Scoreboard outcomes (noisy)', desc: true, title: 'Record in games within 10 points entering the 4th quarter', value: (r) => recKey(r.cq4_w, r.cq4_l), render: (r) => rec(r.cq4_w, r.cq4_l) },
    { key: 'q4m', label: 'Q4 Marg', group: 'Scoreboard outcomes (noisy)', desc: true, title: 'Average 4th-quarter scoring margin in games within 10 pts after Q3', value: (r) => r.cq4_m, render: (r) => signed(r.cq4_m, 1) },
    { key: 'cb', label: 'Q4 CB/Bl', group: 'Scoreboard outcomes (noisy)', desc: true, title: 'Wins when trailing entering Q4 / Losses when leading entering Q4', value: (r) => r.cb_q3 - r.bl_q3, render: (r) => `${r.cb_q3}/${r.bl_q3}` },
    { key: 'luck', label: 'Luck', group: 'Scoreboard outcomes (noisy)', desc: true, title: 'Actual wins minus played-like wins (from Signals)', value: (r) => r.luck, render: (r) => signed(r.luck, 1) },
    {
      key: 'cgap',
      label: 'Out−Proc',
      group: 'Reality check',
      desc: true,
      title: 'Outcome Clutch z-score minus Process Clutch z-score: positive (+) = winning more nail-biters than process predicts (“Clutch Fraud?”); negative (−) = elite final-4-min process hurt by 1-score breaks (“Snakebitten”)',
      value: (r) => r.clutch_gap,
      render: (r) => <span className={r.clutch_gap >= 1.1 ? 'loss' : r.clutch_gap <= -1.1 ? 'win' : 'muted'}>{signed(r.clutch_gap, 2)}</span>,
    },
  ];
}

function ReceiptsTable({ receipts }) {
  return (
    <>
      <h3>Signal vs. mirage: what actually repeats week-to-week?</h3>
      <p className="note">
        Odd-week vs. even-week split-half correlations across all 138 FBS teams in 2026. Living in the backfield (TFL,
        Havoc, Pass Rush, Sacks, INTs) is genuinely repeatable; recovering loose fumbles and winning 1-score / Q4
        coin flips are almost pure noise — which is why Clutch Lab splits <em>Process Clutch</em> from{' '}
        <em>Outcome Clutch</em>.
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Metric</th>
              <th>Odd vs. Even r</th>
              <th className="l">What it means for the eye test</th>
            </tr>
          </thead>
          <tbody>
            {receipts.map((r) => (
              <tr key={r.metric}>
                <td className="l">{r.metric}</td>
                <td className={r.split_half_r >= 0.25 ? 'win' : r.split_half_r <= 0.1 ? 'loss' : 'muted'}>
                  <b>{signed(r.split_half_r, 3)}</b>
                </td>
                <td className="l muted">{r.takeaway}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function EyeMatchupView({ eyeData, powerModel, params, setParams }) {
  const sorted = useMemo(() => [...eyeData.teams].sort((x, y) => x.team.localeCompare(y.team)), [eyeData]);
  const aId = Number(params.get('a'));
  const bId = Number(params.get('b'));

  // Default to the first big upcoming matchup (Georgia vs Texas if present, else #1 vs #2 Eye Test)
  const fallbackA = powerModel?.upcoming?.find((u) => u.a_team === 'Georgia')?.a_id ?? eyeData.teams[0]?.team_id;
  const fallbackB = powerModel?.upcoming?.find((u) => u.a_team === 'Georgia')?.b_id ?? eyeData.teams[1]?.team_id;
  const activeA = isValidId(aId) && eyeData.teams.some((t) => t.team_id === aId) ? aId : fallbackA;
  const activeB = isValidId(bId) && eyeData.teams.some((t) => t.team_id === bId) ? bId : fallbackB;

  const setPair = (na, nb) => {
    setParams((prev) => {
      const p = new URLSearchParams(prev);
      p.set('view', 'clash');
      if (na) p.set('a', String(na));
      if (nb) p.set('b', String(nb));
      return p;
    }, { replace: true });
  };

  const clash = useMemo(
    () => (activeA && activeB && activeA !== activeB ? eyeTestClash(eyeData, activeA, activeB) : null),
    [eyeData, activeA, activeB],
  );
  const pwrPred = useMemo(
    () => (powerModel && activeA && activeB && activeA !== activeB ? predictMatchup(powerModel, activeA, activeB, 'neutral') : null),
    [powerModel, activeA, activeB],
  );

  // Featured championship quick-picks
  const featured = useMemo(() => {
    if (!powerModel?.upcoming) return [];
    return powerModel.upcoming.filter((u) =>
      ['Georgia', 'Miami', 'Texas Tech', 'Indiana', 'Army'].includes(u.a_team)
      || ['Georgia', 'Miami', 'Utah', 'Indiana', 'Navy'].includes(u.b_team),
    );
  }, [powerModel]);

  return (
    <>
      <h3>Eye-Test Matchup Checker</h3>
      <p className="note">
        Compare any two teams through the 3-pillar Eye-Test lens: <b>Fun Offense</b>, <b>Strip-Sack Havoc vs. O-Line Protection</b>,
        and <b>Final-4-Minutes Clutch DNA</b> — set right next to the serious Power Model spread.
      </p>

      {featured.length > 0 && (
        <div className="links" style={{ marginBottom: '6px' }}>
          Quick picks:{' '}
          {featured.map((u, idx) => (
            <span key={u.game_id}>
              {idx > 0 && ' · '}
              <button type="button" className="linkbtn" onClick={() => setPair(u.a_id, u.b_id)}>
                {u.a_team} vs {u.b_team}
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="matchup-pick">
        <label>
          Team A
          <select value={String(activeA)} onChange={(e) => setPair(Number(e.target.value), activeB)}>
            {sorted.map((t) => <option key={t.team_id} value={t.team_id}>{t.team} (Eye #{t.eye_rank}, {t.archetype})</option>)}
          </select>
        </label>
        <label>
          Team B
          <select value={String(activeB)} onChange={(e) => setPair(activeA, Number(e.target.value))}>
            {sorted.map((t) => <option key={t.team_id} value={t.team_id}>{t.team} (Eye #{t.eye_rank}, {t.archetype})</option>)}
          </select>
        </label>
        <div className="matchup-actions">
          <button type="button" className="linkbtn" onClick={() => setPair(activeB, activeA)}>Swap</button>
          {' · '}
          <Link to={`/cfb/matchups?a=${activeA}&b=${activeB}`}>Open full situational matchup →</Link>
        </div>
      </div>

      {!clash ? (
        <p className="note">Pick two different teams to compare.</p>
      ) : (
        <>
          <div className="pm-summary">
            <div>
              <span className="muted">Watchability: </span>
              <b>{fixed(clash.watchability, 1)} / 100</b>
              <span className="muted"> · Chaos / Upset Volatility: </span>
              <b>{fixed(clash.chaosIndex, 1)} / 100</b>
              {pwrPred && (
                <>
                  <span className="muted"> · Serious Power Model (neutral): </span>
                  <b className="proj">{pwrPred.spreadText}</b>
                  <span className="muted"> ({clash.a.team} {(pwrPred.winProbA * 100).toFixed(1)}%)</span>
                </>
              )}
            </div>
            <div>
              <TeamLink id={clash.a.team_id}><b>{clash.a.team}</b></TeamLink>:{' '}
              Eye <b>#{clash.a.eye_rank}</b> ({fixed(clash.a.eye_grade, 1)}) ·{' '}
              <span className="et-badge" title={clash.a.archetype_desc}>{clash.a.archetype}</span>
              <span className="muted"> (Power #{clash.a.power_rank})</span>
              {'  |  '}
              <TeamLink id={clash.b.team_id}><b>{clash.b.team}</b></TeamLink>:{' '}
              Eye <b>#{clash.b.eye_rank}</b> ({fixed(clash.b.eye_grade, 1)}) ·{' '}
              <span className="et-badge" title={clash.b.archetype_desc}>{clash.b.archetype}</span>
              <span className="muted"> (Power #{clash.b.power_rank})</span>
            </div>
          </div>

          <h4>1. Strip-Sack &amp; Havoc vs. Protection clash</h4>
          <div className="cfb-scroll">
            <table className="cfb-t">
              <thead>
                <tr>
                  <th className="l">Pass-rush / backfield battle</th>
                  <th>Def Adj Hav%</th>
                  <th>Opp OL Allow%</th>
                  <th>Proj Hav%</th>
                  <th>Def Adj Sack%</th>
                  <th>Opp OL Sack%</th>
                  <th>Proj Sack%</th>
                  <th>Def TDs / INTs</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="l"><b>{clash.a.team}</b> defense vs {clash.b.team} O-line</td>
                  <td>{pct(clash.a.adj_hav_def)}% <span className="rk">#{clash.a.havoc_rank}</span></td>
                  <td>{pct(clash.b.adj_hav_off)}% <span className="rk">#{clash.b.prot_rank}</span></td>
                  <td><b>{pct(clash.aDefHavVsB)}%</b></td>
                  <td>{pct(clash.a.adj_sack_def)}%</td>
                  <td>{pct(clash.b.adj_sack_off)}%</td>
                  <td><b>{pct(clash.aDefSackVsB)}%</b></td>
                  <td>{clash.a.def_td} TD · {clash.a.ints_forced} INT</td>
                </tr>
                <tr>
                  <td className="l"><b>{clash.b.team}</b> defense vs {clash.a.team} O-line</td>
                  <td>{pct(clash.b.adj_hav_def)}% <span className="rk">#{clash.b.havoc_rank}</span></td>
                  <td>{pct(clash.a.adj_hav_off)}% <span className="rk">#{clash.a.prot_rank}</span></td>
                  <td><b>{pct(clash.bDefHavVsA)}%</b></td>
                  <td>{pct(clash.b.adj_sack_def)}%</td>
                  <td>{pct(clash.a.adj_sack_off)}%</td>
                  <td><b>{pct(clash.bDefSackVsA)}%</b></td>
                  <td>{clash.b.def_td} TD · {clash.b.ints_forced} INT</td>
                </tr>
              </tbody>
            </table>
          </div>

          <h4>2. Fun offense &amp; fireworks vs. 3. Final-4-minutes Clutch DNA</h4>
          <div className="cfb-scroll">
            <table className="cfb-t">
              <thead>
                <tr>
                  <th className="l">Metric</th>
                  <th>{clash.a.team}</th>
                  <th>{clash.b.team}</th>
                  <th title={`Positive favors ${clash.a.team}, negative favors ${clash.b.team}`}>Edge ({clash.a.team})</th>
                </tr>
              </thead>
              <tbody>
                <tr className="secrow"><td className="l" colSpan={4}>Fun offense &amp; explosiveness</td></tr>
                <tr>
                  <td className="l">Fun Offense score (rank)</td>
                  <td>{signed(clash.a.fun_z, 2)} <span className="rk">#{clash.a.fun_rank}</span></td>
                  <td>{signed(clash.b.fun_z, 2)} <span className="rk">#{clash.b.fun_rank}</span></td>
                  <td className={edgeCls(clash.edges.fun)}>{signed(clash.edges.fun, 2)}</td>
                </tr>
                <tr>
                  <td className="l">Explosive rush % (10+ yds) vs opp Def allow%</td>
                  <td>{pct(clash.a.expl_r)}% <span className="muted">(D {pct(clash.a.def_expl_allow)}%)</span></td>
                  <td>{pct(clash.b.expl_r)}% <span className="muted">(D {pct(clash.b.def_expl_allow)}%)</span></td>
                  <td className={edgeCls(clash.a.expl_r - clash.b.expl_r, 0.015)}>{signed((clash.a.expl_r - clash.b.expl_r) * 100, 1)}%</td>
                </tr>
                <tr>
                  <td className="l">Deep shot share (20+ yds) / Pass execution</td>
                  <td>{pct(clash.a.deep_share)}% · {signed(clash.a.pass_exec, 2)}</td>
                  <td>{pct(clash.b.deep_share)}% · {signed(clash.b.pass_exec, 2)}</td>
                  <td className={edgeCls(clash.a.pass_exec - clash.b.pass_exec, 0.03)}>{signed(clash.a.pass_exec - clash.b.pass_exec, 2)}</td>
                </tr>
                <tr>
                  <td className="l">Tempo (plays/g) · 4th &amp; short Go% · Max single-game upside</td>
                  <td>{fixed(clash.a.pace, 1)} · {pct(clash.a.d4_go)}% · {signed(clash.a.max_upside, 0)}</td>
                  <td>{fixed(clash.b.pace, 1)} · {pct(clash.b.d4_go)}% · {signed(clash.b.max_upside, 0)}</td>
                  <td className="muted">{signed(clash.a.pace - clash.b.pace, 1)} plays</td>
                </tr>

                <tr className="secrow"><td className="l" colSpan={4}>Final-4-minutes Clutch DNA (Process vs. Outcome)</td></tr>
                <tr>
                  <td className="l">Process Clutch score (repeatable closer DNA)</td>
                  <td>{signed(clash.a.proc_clutch_z, 2)} <span className="rk">#{clash.a.clutch_rank}</span></td>
                  <td>{signed(clash.b.proc_clutch_z, 2)} <span className="rk">#{clash.b.clutch_rank}</span></td>
                  <td className={edgeCls(clash.edges.procClutch)}>{signed(clash.edges.procClutch, 2)}</td>
                </tr>
                <tr>
                  <td className="l">2-Minute drill passing (Off EPA / Def prevented)</td>
                  <td>Off {signed(clash.a.off_2min, 2)} · Def {signed(clash.a.def_2min, 2)}</td>
                  <td>Off {signed(clash.b.off_2min, 2)} · Def {signed(clash.b.def_2min, 2)}</td>
                  <td className={edgeCls((clash.a.off_2min + clash.a.def_2min) - (clash.b.off_2min + clash.b.def_2min), 0.05)}>
                    {signed((clash.a.off_2min + clash.a.def_2min) - (clash.b.off_2min + clash.b.def_2min), 2)}
                  </td>
                </tr>
                <tr>
                  <td className="l">4-Minute clock-icing Short Run (vs FBS avg)</td>
                  <td>{signed(clash.a.off_ice * 100, 1)}%</td>
                  <td>{signed(clash.b.off_ice * 100, 1)}%</td>
                  <td className={edgeCls(clash.a.off_ice - clash.b.off_ice, 0.02)}>{signed((clash.a.off_ice - clash.b.off_ice) * 100, 1)}%</td>
                </tr>
                <tr>
                  <td className="l">Special teams (kicking/punting) · Penalty discipline</td>
                  <td>ST {signed(clash.a.st_sc, 2)} · Pen {signed(clash.a.pen_sc, 0)}</td>
                  <td>ST {signed(clash.b.st_sc, 2)} · Pen {signed(clash.b.pen_sc, 0)}</td>
                  <td className={edgeCls(clash.a.st_sc - clash.b.st_sc, 0.1)}>{signed(clash.a.st_sc - clash.b.st_sc, 2)} ST</td>
                </tr>
                <tr>
                  <td className="l">Scoreboard 1-score W-L · Close-Q4 W-L (Q4 marg)</td>
                  <td>{rec(clash.a.os_w, clash.a.os_l)} · {rec(clash.a.cq4_w, clash.a.cq4_l)} ({signed(clash.a.cq4_m, 1)})</td>
                  <td>{rec(clash.b.os_w, clash.b.os_l)} · {rec(clash.b.cq4_w, clash.b.cq4_l)} ({signed(clash.b.cq4_m, 1)})</td>
                  <td className="muted">Outcome (noisy)</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

export default function FunModel() {
  const [params, setParams] = useSearchParams();
  const view = VIEWS.some(([k]) => k === params.get('view')) ? params.get('view') : 'overview';
  const { data, error } = useCfb('eye_test', 'power_model');

  useEffect(() => {
    document.title = 'Eye Test / Fun Model · CFB 2026 Team Metrics';
  }, []);

  const eye = data?.eye_test;
  const rowsAll = useMemo(() => eye?.teams || [], [eye]);
  const columns = useMemo(() => {
    if (view === 'overview') return overviewCols();
    if (view === 'fun') return funCols();
    if (view === 'havoc') return havocCols();
    if (view === 'clutch') return clutchCols();
    return [];
  }, [view]);

  if (!data) return <Status error={error} />;

  const defaultSort =
    view === 'overview' ? { key: 'grade', dir: 'desc' }
    : view === 'fun' ? { key: 'fun', dir: 'desc' }
    : view === 'havoc' ? { key: 'hav', dir: 'desc' }
    : { key: 'pc', dir: 'desc' };

  return (
    <>
      <h2>Eye Test / Fun Model</h2>
      <p className="asof">
        Companion model through {fmtDate(eye.games_through, true)} — quantifying <b>Fun Offenses</b>,{' '}
        <b>Strip-Sack / Havoc Defenses</b>, and <b>Final-4-Minutes Clutch DNA</b> separately from the{' '}
        <Link to="/cfb/model">serious 4-layer Power Model →</Link> ·{' '}
        <Link to="/cfb/lsu/postmortum">LSU 7–5 post-mortem →</Link> ·{' '}
        <Link to="/cfb/florida/postmortum">Florida 8–4 post-mortem →</Link> ·{' '}
        <Link to="/cfb/indiana/postmortum">Indiana 10–2 post-mortem →</Link>
      </p>
      <ViewLinks views={VIEWS} view={view} />

      {view === 'clash' ? (
        <EyeMatchupView eyeData={eye} powerModel={data.power_model} params={params} setParams={setParams} />
      ) : (
        <>
          <ConfFilter />
          <p className="note">
            {view === 'overview' && 'What fans actually react to when watching a big game: 35% Fun Offense (explosiveness, vertical passing, tempo) + 35% Strip-Sack Havoc Defense (opponent-adjusted sacks, TFL, hurries, PD, INTs) + 30% Process Clutch (built to win the final 4 minutes). Click any column header to sort.'}
            {view === 'fun' && 'Explosive runs, highlight yards beyond the line, downfield shot rate & passing execution, Boom upside, tempo, 4th-down guts, and QB run dynamism.'}
            {view === 'havoc' && 'Defenses that live in the backfield and flip games violently. Opponent-adjusted Havoc (Sacks + TFL + PD + 0.5·Hurries + INT) separates repeatable disruption from coin-flip fumble recoveries.'}
            {view === 'clutch' && 'Separates repeatable Process Clutch (2-minute passing Off & Def, 4-minute short-run clock icing, kicking, discipline) from noisy Outcome Clutch (1-score W-L & Q4 margins). Sort by Out−Proc to spot “Clutch Frauds” (+) vs. “Snakebitten” teams (−).'}
          </p>
          <SortTable
            key={`${view}-${params.toString()}`}
            columns={columns}
            rows={filterTeams(rowsAll, params)}
            rankRows={rowsAll}
            defaultSort={defaultSort}
          />
          {(view === 'clutch' || view === 'havoc') && <ReceiptsTable receipts={eye.receipts} />}
        </>
      )}
    </>
  );
}
