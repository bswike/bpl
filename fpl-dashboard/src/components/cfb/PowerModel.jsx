import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import SortTable from './SortTable';
import { filterTeams, fixed, fmtDate, num, pct, signed, useCfb } from './data';
import { colConf, colRecord, colTeam } from './columns';
import { BKTS, BKT_LABEL, DEPTHS, DEPTH_SHORT, SIT_SHORT } from './powerModel';
import { ConfFilter, Status, ViewLinks } from './ui';

const VIEWS = [
  ['ratings', 'Power ratings'],
  ['sit_off', 'Situational offense'],
  ['sit_def', 'Situational defense'],
  ['depth', 'Pass depth'],
  ['backtest', 'Tests and method'],
];

const colPowerRk = {
  key: 'prk',
  label: 'Rk',
  title: 'Power Model rank (1 = highest neutral-site power rating)',
  value: (r) => r.power_rank,
  render: (r) => r.power_rank,
  sticky: '0',
};

const part = (key, label, title) => ({
  key,
  label,
  group: 'Parts of Power',
  desc: true,
  title,
  value: (r) => r[key],
  render: (r) => signed(r[key], 1),
});

function ratingsCols() {
  return [
    colPowerRk,
    colTeam,
    colConf(),
    colRecord('wl', 'W-L', 'wins', 'losses', { title: 'Overall regular-season record' }),
    {
      key: 'pwr',
      label: 'Power',
      group: 'Power Model',
      desc: true,
      title: 'This site’s projected margin against an average FBS team on a neutral field, in points. The sum of Results, Plays and Prior. Regular-season games only.',
      value: (r) => r.power_rating,
      render: (r) => <b>{signed(r.power_rating, 1)}</b>,
    },
    part('results_part', 'Results', 'What the scoreboard says: final margin capped at 35 and average lead over the 60 minutes, adjusted for opponent and site'),
    part('plays_part', 'Plays', 'What the plays say: early-down success rate and explosive plays (runs of 10+, passes of 20+), adjusted for opponent'),
    part('prior_part', 'Prior', 'The part of the rating that still rests on preseason numbers (last three seasons, 247 talent rank, program history, returning production): the team’s own and, through the schedule, its opponents’. Shrinks as games are played.'),
    {
      key: 'pre',
      label: 'Pre',
      group: 'Preseason',
      desc: true,
      title: 'The rating before the first game, from preseason numbers alone',
      value: (r) => r.pre_rating,
      render: (r) => signed(r.pre_rating, 1),
    },
    {
      key: 'chg',
      label: 'Change',
      group: 'Preseason',
      desc: true,
      title: 'Power minus the preseason rating',
      value: (r) => r.vs_pre,
      render: (r) => signed(r.vs_pre, 1),
    },
    {
      key: 'off',
      label: 'Off',
      group: 'Units',
      desc: true,
      rank: true,
      title: 'Offense against an average FBS defense, in rough points a game: a hand-weighted blend of opponent-adjusted expected points per play (turnovers evened out), success by situation, yards per play, line yards and the current quarterback. Descriptive, not part of Power.',
      value: (r) => r.off_rating,
      render: (r) => signed(r.off_rating, 1),
    },
    {
      key: 'def',
      label: 'Def',
      group: 'Units',
      desc: true,
      rank: true,
      title: 'Defense against an average FBS offense, in rough points a game (higher is better): a hand-weighted blend of opponent-adjusted expected points per play allowed (turnovers evened out), success by situation, yards per play and line yards. Descriptive, not part of Power.',
      value: (r) => r.def_rating,
      render: (r) => signed(r.def_rating, 1),
    },
    {
      key: 'old',
      label: 'Old*',
      group: 'Compare',
      title: 'Rank in the site’s older Model* (70/30 Colley + SRS capped at 24)',
      value: (r) => r.model_rank ?? null,
      render: (r) => num(r.model_rank),
    },
    {
      key: 'cfp',
      label: 'CFP',
      group: 'Compare',
      title: 'Latest CFP committee rank',
      value: (r) => r.cfp_rank ?? null,
      render: (r) => num(r.cfp_rank),
    },
    {
      key: 'ap',
      label: 'AP',
      group: 'Compare',
      title: 'Latest AP Top 25 rank',
      value: (r) => r.ap_rank ?? null,
      render: (r) => num(r.ap_rank),
    },
    {
      key: 'fpi',
      label: 'FPI rk',
      group: 'Compare',
      title: 'ESPN FPI rank (an outside yardstick, never an input)',
      value: (r) => r.fpi_rank ?? null,
      render: (r) => num(r.fpi_rank),
    },
  ];
}

function situationalCols(side, metric) {
  const isOff = side === 'off';
  const isSucc = metric === 'succ';
  const field = isOff ? (isSucc ? 'sit_off_s' : 'sit_off_e') : (isSucc ? 'sit_def_s' : 'sit_def_e');
  const cols = [
    colPowerRk,
    colTeam,
    colConf(),
    {
      key: isOff ? 'off' : 'def',
      label: isOff ? 'Off' : 'Def',
      desc: true,
      title: isOff ? 'Offense unit rating: rough points a game against an average FBS defense, a blend of opponent-adjusted play-by-play numbers' : 'Defense unit rating: rough points a game saved against an average FBS offense, a blend of opponent-adjusted play-by-play numbers',
      value: (r) => (isOff ? r.off_rating : r.def_rating),
      render: (r) => signed(isOff ? r.off_rating : r.def_rating, 1),
    },
  ];
  for (const bkt of BKTS) {
    const [sit, kind] = bkt.split('_');
    const grp = SIT_SHORT[sit];
    const lbl = kind === 'run' ? 'Run' : 'Pass';
    cols.push({
      key: bkt,
      label: lbl,
      group: grp,
      desc: isOff, // offense: higher is better; defense: lower allowed is better
      title: `${isOff ? 'Opponent-adjusted offensive' : 'Opponent-adjusted defensive allowed'} ${isSucc ? 'success rate (%)' : 'winsorized EPA/play'} on ${BKT_LABEL[bkt]} vs an average FBS opponent (hierarchically shrunk toward team ${kind} unit)`,
      value: (r) => r[field]?.[bkt] ?? null,
      render: (r) => {
        const v = r[field]?.[bkt];
        return isSucc ? `${pct(v)}%` : signed(v, 2);
      },
    });
  }
  return cols;
}

function depthCols() {
  const cols = [colPowerRk, colTeam, colConf()];
  for (const d of DEPTHS) {
    cols.push({
      key: `o_${d}`,
      label: DEPTH_SHORT[d],
      group: 'Offense EPA/att (opp-adj)',
      desc: true,
      title: `Opponent-adjusted, INT-regressed passing EPA per attempt on ${DEPTH_SHORT[d]} throws vs an average defense`,
      value: (r) => r.dep_off?.[d] ?? null,
      render: (r) => signed(r.dep_off?.[d], 2),
    });
  }
  for (const d of DEPTHS) {
    cols.push({
      key: `d_${d}`,
      label: DEPTH_SHORT[d],
      group: 'Defense EPA/att allowed (opp-adj)',
      desc: false,
      title: `Opponent-adjusted, INT-regressed passing EPA per attempt allowed on ${DEPTH_SHORT[d]} throws vs an average offense (lower is better)`,
      value: (r) => r.dep_def?.[d] ?? null,
      render: (r) => signed(r.dep_def?.[d], 2),
    });
  }
  for (const d of DEPTHS) {
    cols.push({
      key: `w_${d}`,
      label: DEPTH_SHORT[d],
      group: 'Throw share %',
      desc: true,
      title: `Empirical-Bayes shrunk share of team’s passing attempts aimed ${DEPTH_SHORT[d]}`,
      value: (r) => r.vec?.dep_w?.[d] ?? null,
      render: (r) => `${pct(r.vec?.dep_w?.[d])}%`,
    });
  }
  return cols;
}

const share = (k, n) => (n ? `${((k / n) * 100).toFixed(1)}%` : '');
const gapOf = (r) => (r.model_mae == null || r.line_mae == null ? null : r.model_mae - r.line_mae);

/** One row of a test table: average miss of the model and of the closing line over the same games. */
function TestRow({ label, r, className, full }) {
  return (
    <tr className={className}>
      <td className="l">{label}</td>
      <td>{r.games.toLocaleString()}</td>
      <td><b>{fixed(r.model_mae, 2)}</b></td>
      <td>{fixed(r.line_mae, 2)}</td>
      <td>{signed(gapOf(r), 2)}</td>
      {full && (
        <>
          <td>{share(r.model_right, r.games)}</td>
          <td>{share(r.line_right, r.games)}</td>
          <td>{r.ats_w}-{r.ats_l} <span className="muted">({share(r.ats_w, r.ats_w + r.ats_l)})</span></td>
        </>
      )}
    </tr>
  );
}

function BacktestView({ model }) {
  const { backtest: bt, benchmarks, meta } = model;
  const w = meta.weights;
  const now = bt.this_season;
  const span = `${bt.first_season}–${model.season}`;
  const weekRow = (label, r, className) => (
    <tr key={label} className={className}>
      <td className="l">{label}</td>
      <td>{r.games.toLocaleString()}</td>
      <td><b>{fixed(r.model_mae, 2)}</b></td>
      <td>{fixed(r.line_mae, 2)}</td>
      <td>{fixed(r.fpi_mae, 2)}</td>
      <td>{fixed(r.old_mae, 2)}</td>
    </tr>
  );

  return (
    <>
      <h3>Out of sample, season by season</h3>
      <p className="note">
        Every game is projected from games played before its week, with weights fitted only on seasons before it.
        Average miss in points over FBS-vs-FBS games that had a closing betting line. The line is the yardstick here
        and never an input. The model does not beat it.
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Season</th>
              <th>Games</th>
              <th title="Average miss of this site’s projected margin, in points (lower is better)">Power Model</th>
              <th title="Average miss of the closing betting line, in points">Closing line</th>
              <th title="Power Model minus closing line: how many points a game the model gives up to the line">Gap</th>
              <th title="Share of games where the Power Model had the winner">Winners</th>
              <th title="Share of games where the closing line had the winner">Line winners</th>
              <th title="Record of the side the Power Model was on against the closing spread, pushes left out. 52.4% breaks even at standard odds.">Against the spread</th>
            </tr>
          </thead>
          <tbody>
            {bt.seasons.map((r) => (
              <TestRow
                key={r.season}
                label={r.final ? r.season : `${r.season}, through ${fmtDate(model.games_through)}`}
                r={r}
                full
              />
            ))}
            <TestRow label={span} r={bt.pooled} className="totrow" full />
          </tbody>
        </table>
      </div>

      <h3>By part of the season, {span}</h3>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Games in</th>
              <th>Games</th>
              <th title="Average miss of this site’s projected margin, in points">Power Model</th>
              <th title="Average miss of the closing betting line, in points">Closing line</th>
              <th title="Power Model minus closing line">Gap</th>
            </tr>
          </thead>
          <tbody>
            {bt.phases.map((r) => <TestRow key={r.key} label={r.label.replace('-', '–')} r={r} />)}
          </tbody>
        </table>
      </div>
      <p className="note">
        The model gives up the most to the line in September and in bowl season, and the least in the second half of
        the regular season.
      </p>

      <h3>{model.season}, week by week</h3>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Week</th>
              <th>Games</th>
              <th title="Average miss of this site’s projected margin, in points">Power Model</th>
              <th title="Average miss of the closing betting line, in points">Closing line</th>
              <th title="Average miss of ESPN FPI as it stood before that week: the gap in FPI plus 2.5 points for the home team">ESPN FPI</th>
              <th title="Average miss of the site’s older SRS (margin capped at 24, no preseason numbers), from week 4 once it has games to work with">Old SRS</th>
            </tr>
          </thead>
          <tbody>
            {now.weeks.map((r) => weekRow(r.week === 99 ? 'Bowls' : `W${r.week}`, r))}
            {weekRow('Weeks 4–13', now.w4_13, 'totrow')}
          </tbody>
        </table>
      </div>
      <p className="note">
        Outside check: across the {model.teams.length} FBS teams the ratings correlate at r = {fixed(benchmarks.fpi_correlation, 3)} with
        ESPN FPI and share {benchmarks.fpi_top25_overlap} of its top 25 and {benchmarks.cfp_top25_overlap} of the CFP committee’s.
      </p>

      <div className="prose">
        <h3>How a rating is made</h3>
        <dl>
          <dt>1. Four numbers from every game</dt>
          <dd>
            Final margin capped at 35, average lead over the 60 minutes, early-down success-rate margin and
            explosive-play margin (runs of 10+, passes of 20+), each put on a points scale.
          </dd>
          <dt>2. Opponent adjustment</dt>
          <dd>
            Each measure gets a rating from the games played so far, pulled toward average by {meta.settings.lam} games’
            worth, with older games fading slowly and FCS games counting {meta.settings.w_fcs}.
          </dd>
          <dt>3. Preseason numbers</dt>
          <dd>
            Last season’s ratings, the two seasons before, the 247 talent rank, the program’s level four to eight
            seasons back, and the share of last season’s passing, rushing and receiving that is back on the field. They
            go through the same equation, so they fade as games pile up.
          </dd>
          <dt>4. Fitted weights</dt>
          <dd>
            One least-squares fit of the final margin on those ratings, over {meta.games_fitted.toLocaleString()} games
            from {meta.fitted_on[0]}–{meta.fitted_on[1]}: Results = {fixed(w.D_m35, 2)} × margin + {fixed(w.D_al, 2)} × lead,
            Plays = {fixed(w.D_ed_sr, 2)} × early-down success + {fixed(w.D_expl, 2)} × explosive plays, home field{' '}
            {fixed(meta.home_edge, 1)} points. No weight is set by hand. Win probability assumes projections miss by{' '}
            {fixed(meta.sd, 1)} points (one standard deviation).
          </dd>
        </dl>
        <p className="note">
          Tested and left out because they did not improve the projections: turnovers, late-down success, penalties,
          sacks, special teams, quarterback changes, play-calling matchups, bye weeks, poll ranks and
          transfer-portal production. The situational and pass-depth tables here and on
          the <Link to="/cfb/matchups">Matchups</Link> page are descriptive and not part of a rating. Bowls and playoff
          games are projected from the regular-season ratings and do not move them. Projections are this site’s
          estimate, not betting lines.
        </p>
        <p className="note">
          Changed in December 2026: this engine replaced a four-layer model with hand-set weights. On weeks 4–13
          of {span} that one missed by 12.24 points a game to this one’s {fixed(bt.w4_13.model_mae, 2)}, which is a
          tie; this one is simpler and every weight is fitted.
        </p>
      </div>
    </>
  );
}

export default function PowerModel() {
  const [params] = useSearchParams();
  const [sitMetric, setSitMetric] = useState('succ');
  const view = VIEWS.some(([k]) => k === params.get('view')) ? params.get('view') : 'ratings';
  const { data, error } = useCfb('teams', 'power_model');

  useEffect(() => {
    document.title = 'Power Model · CFB 2026 Team Metrics';
  }, []);

  const model = data?.power_model;
  const rowsAll = useMemo(() => {
    if (!data) return [];
    const byId = new Map(data.teams.map((t) => [t.team_id, t]));
    return data.power_model.teams.map((t) => ({ ...byId.get(t.team_id), ...t }));
  }, [data]);

  const columns = useMemo(() => {
    if (view === 'ratings') return ratingsCols();
    if (view === 'sit_off') return situationalCols('off', sitMetric);
    if (view === 'sit_def') return situationalCols('def', sitMetric);
    if (view === 'depth') return depthCols();
    return [];
  }, [view, sitMetric]);

  if (!data) return <Status error={error} />;

  const all = model.backtest.pooled;
  const defaultSort =
    view === 'ratings' ? { key: 'pwr', dir: 'desc' }
    : view === 'sit_off' ? { key: 'off', dir: 'desc' }
    : view === 'sit_def' ? { key: 'def', dir: 'desc' }
    : { key: 'prk', dir: 'asc' };

  return (
    <>
      <h2>Power Model</h2>
      <p className="asof">
        Regular-season games through {fmtDate(model.games_through, true)} · Out of sample since {model.backtest.first_season}:
        off by <b>{fixed(all.model_mae, 1)}</b> points a game over {all.games.toLocaleString()} games, closing line{' '}
        {fixed(all.line_mae, 1)} · <Link to="/cfb/matchups">Run a matchup →</Link> ·{' '}
        <Link to="/cfb/model/fun">Eye Test / Fun Model →</Link>
      </p>
      <ViewLinks views={VIEWS} view={view} />

      {view === 'backtest' ? (
        <BacktestView model={model} />
      ) : (
        <>
          <div className="pm-bar">
            <ConfFilter />
            {(view === 'sit_off' || view === 'sit_def') && (
              <div className="links">
                Metric:{' '}
                <button type="button" className={`linkbtn${sitMetric === 'succ' ? ' pm-on' : ''}`} onClick={() => setSitMetric('succ')}>
                  Success %
                </button>
                {' · '}
                <button type="button" className={`linkbtn${sitMetric === 'epa' ? ' pm-on' : ''}`} onClick={() => setSitMetric('epa')}>
                  EPA / play
                </button>
              </div>
            )}
          </div>
          <p className="note">
            {view === 'ratings' && 'Power = this site’s projected margin against an average FBS team on a neutral field: Results + Plays + Prior. Off and Def are separate unit ratings and not part of it. Not a betting line.'}
            {view === 'sit_off' && `Opponent-adjusted offensive ${sitMetric === 'succ' ? 'success rate' : 'winsorized EPA/play'} vs an average FBS defense across all 8 down-and-distance × run/pass battlegrounds (hierarchically shrunk toward each team’s overall Run/Pass unit). Higher is better. Descriptive: not part of Power.`}
            {view === 'sit_def' && `Opponent-adjusted defensive ${sitMetric === 'succ' ? 'success rate' : 'winsorized EPA/play'} allowed vs an average FBS offense across all 8 down-and-distance × run/pass battlegrounds. Lower allowed is better. Descriptive: not part of Power.`}
            {view === 'depth' && 'Opponent-adjusted, INT-regressed passing EPA per attempt by air-yard throw depth (vs an average FBS opponent), alongside each offense’s shrunk throw-depth share. Descriptive: not part of Power.'}
          </p>
          <SortTable
            key={`${view}-${sitMetric}-${params.toString()}`}
            columns={columns}
            rows={filterTeams(rowsAll, params)}
            rankRows={rowsAll}
            defaultSort={defaultSort}
          />
        </>
      )}
    </>
  );
}
