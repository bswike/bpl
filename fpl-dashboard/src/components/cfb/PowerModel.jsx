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
  ['backtest', 'Backtest & methodology'],
];

const colPowerRk = {
  key: 'prk',
  label: 'Rk',
  title: 'Power Model rank (1 = highest neutral-site power rating)',
  value: (r) => r.power_rank,
  render: (r) => r.power_rank,
  sticky: '0',
};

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
      title: 'Projected neutral-site margin vs an average FBS team (points, centered at 0). Combines fumble-adjusted game control, turnover-regressed play-by-play, situational efficiency, trench blocking, active QB, and special teams.',
      value: (r) => r.power_rating,
      render: (r) => <b>{signed(r.power_rating, 1)}</b>,
    },
    {
      key: 'off',
      label: 'Off',
      group: 'Power Model',
      desc: true,
      rank: true,
      title: 'Opponent-adjusted offensive points above an average FBS offense (turnover-regressed EPA, situational success, trench/YPP, and active QB)',
      value: (r) => r.off_rating,
      render: (r) => signed(r.off_rating, 1),
    },
    {
      key: 'def',
      label: 'Def',
      group: 'Power Model',
      desc: true,
      rank: true,
      title: 'Opponent-adjusted defensive points prevented vs an average FBS defense (higher = better defense)',
      value: (r) => r.def_rating,
      render: (r) => signed(r.def_rating, 1),
    },
    {
      key: 'macro',
      label: 'Macro',
      group: 'Components',
      desc: true,
      title: 'Game-control & score-margin layer (smooth-capped fumble-luck-adjusted margin, non-garbage margin, and 3,600-second regulation average lead)',
      value: (r) => r.macro_rating,
      render: (r) => signed(r.macro_rating, 1),
    },
    {
      key: 'pbp',
      label: 'PBP',
      group: 'Components',
      desc: true,
      title: 'Opponent-adjusted turnover-regressed EPA/play and situational down-and-distance efficiency layer',
      value: (r) => r.pbp_rating,
      render: (r) => signed(r.pbp_rating, 1),
    },
    {
      key: 'trench',
      label: 'Trench',
      group: 'Components',
      desc: true,
      title: 'Opponent-adjusted yards per play and rushing line yards per carry (offensive line vs defensive front)',
      value: (r) => r.trench_rating,
      render: (r) => signed(r.trench_rating, 1),
    },
    {
      key: 'qb',
      label: 'QB',
      group: 'Components',
      desc: true,
      title: 'Active starting QB adjustment (points): opponent-adjusted EPA/att delta of the team’s most recent starting passer vs the team’s season passing average, shrunk for sample size',
      value: (r) => r.qb_adj,
      render: (r) => (
        <span title={r.active_qb ? `Active QB: ${r.active_qb} (${r.active_qb_att} att)` : undefined}>
          {Math.abs(r.qb_adj) >= 0.05 ? signed(r.qb_adj, 1) : <span className="muted">0.0</span>}
        </span>
      ),
    },
    {
      key: 'st',
      label: 'ST/Pen',
      group: 'Components',
      desc: true,
      title: 'Special teams (FG% over expected, punting average) plus opponent-adjusted penalty yards',
      value: (r) => r.st_pen_rating,
      render: (r) => signed(r.st_pen_rating, 1),
    },
    {
      key: 'prior',
      label: 'Prior',
      group: 'Preseason',
      desc: true,
      title: 'Zero-leakage preseason prior from 2025 regular-season SRS + 2026 247Sports Team Talent Composite (coefficients fit on 2015–2024 seasons)',
      value: (r) => r.prior_rating,
      render: (r) => signed(r.prior_rating, 1),
    },
    {
      key: 'vsp',
      label: 'vs Prior',
      group: 'Preseason',
      desc: true,
      title: 'Current Power rating minus preseason prior (positive = biggest overperformers vs preseason expectation)',
      value: (r) => r.vs_prior,
      render: (r) => signed(r.vs_prior, 1),
    },
    {
      key: 'old',
      label: 'Old*',
      group: 'Compare',
      title: 'Baseline site Model* rank (70/30 Colley + 24-pt capped SRS)',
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
      title: 'ESPN FPI rank (shown strictly as an external benchmark; never used as a model input)',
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
      title: isOff ? 'Overall Power Model offense rating (points vs avg)' : 'Overall Power Model defense rating (points prevented vs avg)',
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

function BacktestView({ model }) {
  const { backtest, benchmarks, meta } = model;
  const winKeys = ['w4_13', 'w5_13', 'w8_13'];

  return (
    <>
      <h3>Strict walk-forward validation (2026 FBS-vs-FBS games)</h3>
      <p className="note">
        Every week <em>w</em> from Week 4 through Week 13 is predicted strictly out-of-sample: all ratings, situational
        buckets, play-calling tendencies, active-QB adjustments, and league averages are refit using only completed games
        with week &lt; <em>w</em>. Preseason prior weights were fit on 2015–2024 seasons (zero 2026 leakage).
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Window</th>
              <th>Games</th>
              <th className="l">Model</th>
              <th title="Mean Absolute Error in points (lower is better)">MAE</th>
              <th title="Root Mean Squared Error in points (lower is better)">RMSE</th>
              <th title="Pearson correlation between predicted and actual margin (higher is better)">Corr (r)</th>
              <th title="Variance explained (r²)">R²</th>
              <th title="Straight-up winner accuracy">Win Acc</th>
              <th title="Logistic win-probability log loss (lower is better)">Log Loss</th>
              <th title="Brier score on win probabilities (lower is better)">Brier</th>
              <th title="Calibration slope (actual margin regressed on predicted margin; 1.00 = perfectly calibrated)">Slope</th>
            </tr>
          </thead>
          <tbody>
            {winKeys.flatMap((k) => {
              const w = backtest.windows[k];
              return [
                <tr key={`${k}-p`} className="inrow">
                  <td className="l" rowSpan={2}>{w.label}</td>
                  <td rowSpan={2}>{w.power.games}</td>
                  <td className="l"><b>Power Model</b></td>
                  <td><b>{fixed(w.power.mae, 3)}</b></td>
                  <td><b>{fixed(w.power.rmse, 3)}</b></td>
                  <td><b>{fixed(w.power.r, 4)}</b></td>
                  <td><b>{(w.power.r2 * 100).toFixed(1)}%</b></td>
                  <td><b>{(w.power.acc * 100).toFixed(1)}%</b></td>
                  <td><b>{fixed(w.power.log_loss, 4)}</b></td>
                  <td><b>{fixed(w.power.brier, 4)}</b></td>
                  <td>{fixed(w.power.slope, 3)}</td>
                </tr>,
                <tr key={`${k}-o`}>
                  <td className="l muted">Old Site SRS (cap=24)</td>
                  <td className="muted">{fixed(w.old_srs.mae, 3)}</td>
                  <td className="muted">{fixed(w.old_srs.rmse, 3)}</td>
                  <td className="muted">{fixed(w.old_srs.r, 4)}</td>
                  <td className="muted">{(w.old_srs.r2 * 100).toFixed(1)}%</td>
                  <td className="muted">{(w.old_srs.acc * 100).toFixed(1)}%</td>
                  <td className="muted">{fixed(w.old_srs.log_loss, 4)}</td>
                  <td className="muted">{fixed(w.old_srs.brier, 4)}</td>
                  <td className="muted">{fixed(w.old_srs.slope, 3)}</td>
                </tr>,
              ];
            })}
          </tbody>
        </table>
      </div>

      <h3>External sanity check (never used as inputs)</h3>
      <p className="note">
        Across all 138 FBS teams through {fmtDate(model.games_through, true)}, our independent Power Model correlates
        at <b>r = {fixed(benchmarks.fpi_correlation, 4)}</b> with ESPN FPI ({benchmarks.fpi_top25_overlap}/25 Top-25 overlap)
        and overlaps on {benchmarks.cfp_top25_overlap}/25 of the CFP committee’s Top 25 — built purely from play-by-play,
        box scores, game control, 2025 SRS, and 247Sports talent.
      </p>

      <h3>Week-by-week out-of-sample results</h3>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th>Week</th>
              <th>FBS Games</th>
              <th>Power MAE</th>
              <th>Old SRS MAE</th>
              <th>MAE Gain</th>
              <th>Power Win%</th>
              <th>Old SRS Win%</th>
            </tr>
          </thead>
          <tbody>
            {backtest.by_week.map((w) => {
              const gain = w.old_mae - w.power_mae;
              return (
                <tr key={w.week}>
                  <td>W{w.week}</td>
                  <td>{w.games}</td>
                  <td><b>{fixed(w.power_mae, 2)}</b></td>
                  <td className="muted">{fixed(w.old_mae, 2)}</td>
                  <td className={gain >= 0 ? 'win' : 'loss'}>{signed(gain, 2)}</td>
                  <td><b>{(w.power_acc * 100).toFixed(1)}%</b></td>
                  <td className="muted">{(w.old_acc * 100).toFixed(1)}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="prose">
        <h3>Architecture: 4-layer opponent-adjusted situational model</h3>
        <dl>
          <dt>1. Zero-leakage Bayesian preseason prior</dt>
          <dd>
            Every team starts anchored to a prior estimated from 2025 regular-season SRS and 2026 247Sports Team Talent
            Composite (<code>15.19 + 0.467 × prev_srs − 3.778 × ln(talent + 3)</code>, fit on 1,282 team-seasons from
            2015–2024, R² = 0.503). Acting as a Bayesian prior with weight 2.5 games, it naturally fades as 2026 games
            accumulate while stabilizing cross-conference bridges and early-season predictions.
          </dd>
          <dt>2. Macro game control &amp; fumble-luck regression (52% core weight)</dt>
          <dd>
            Split-half testing on 2026 showed lost fumbles are pure coin-flip luck (r = −0.06), whereas 3,600-second
            regulation average lead (r = 0.69) and non-garbage margin (r = 0.65) are the most repeatable macro signals.
            Layer 1 solves weighted Ridge ratings for smooth-capped fumble-adjusted margin, smooth-capped fumble-adjusted
            non-garbage margin, and regulation average lead, downweighting FCS games (0.35×) and games where a team’s
            current starting QB did not lead passing (0.70×).
          </dd>
          <dt>3. Hierarchical 8-bucket situational engine &amp; Markov 1st-down shift (48% core weight)</dt>
          <dd>
            Solves opponent-adjusted Offense and Defense ratings for turnover-regressed EPA/play (scaled by expected
            matchup pace, FBS avg {meta.lg_pace} plays/side) plus all 8 down-and-distance × run/pass battlegrounds
            (1st &amp; 10, Short, Medium, Long × Run/Pass) for both Success% and winsorized EPA/play. Rather than
            shrinking thin buckets like Short Pass toward zero, Hierarchical Empirical Bayes Ridge shrinks each bucket
            toward that team’s own overall Run/Pass unit rating. In any matchup, expected 1st-down success dynamically
            shifts expected 2nd/3rd-down snap shares from Long toward Short and Medium.
          </dd>
          <dt>4. Non-additive style clashes, trench blocking, active QB &amp; special teams</dt>
          <dd>
            Adds explicit interaction terms when an offense’s neutral play-calling tendencies (shrunk with 25-snap
            ballast) or air-yard throw-depth shares (4 buckets: behind line, 1–9, 10–19, 20+) exploit or run into an
            opponent’s specific situational or coverage weaknesses — plus opponent-adjusted yards/play, rushing line
            yards/carry (OL vs DL blocking), active starting QB efficiency delta, empirical-Bayes kicking/punting, and
            opponent-adjusted penalty yards. Ridge compression is removed via a single calibration multiplier
            ({meta.weights.scale}×).
          </dd>
        </dl>
        <p className="note">
          Use the <Link to="/cfb/matchups">Matchups</Link> page to run this model head-to-head on any two FBS teams —
          including the 8-bucket situational battlegrounds, passing-depth clash, and Common Opponents deep situational
          ledger. Projections are this site’s analytical estimate, not betting lines.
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

  const w4 = model.backtest.windows.w4_13;
  const defaultSort =
    view === 'ratings' ? { key: 'pwr', dir: 'desc' }
    : view === 'sit_off' ? { key: 'off', dir: 'desc' }
    : view === 'sit_def' ? { key: 'def', dir: 'desc' }
    : { key: 'prk', dir: 'asc' };

  return (
    <>
      <h2>Power Model</h2>
      <p className="asof">
        Opponent-adjusted, matchup-aware ratings through {fmtDate(model.games_through, true)} · Walk-forward W4–13 MAE{' '}
        <b>{fixed(w4.power.mae, 2)}</b> vs old SRS {fixed(w4.old_srs.mae, 2)} · Win Acc{' '}
        <b>{(w4.power.acc * 100).toFixed(1)}%</b> vs {(w4.old_srs.acc * 100).toFixed(1)}% ·{' '}
        <Link to="/cfb/matchups">Run head-to-head matchup →</Link> ·{' '}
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
            {view === 'ratings' && 'Power = projected neutral-site margin (points) vs an average FBS team. Combines fumble-adjusted game control, turnover-regressed play-by-play, 8-bucket situational ratings, trench blocking, active starting QB, and special teams. Not a betting line.'}
            {view === 'sit_off' && `Opponent-adjusted offensive ${sitMetric === 'succ' ? 'success rate' : 'winsorized EPA/play'} vs an average FBS defense across all 8 down-and-distance × run/pass battlegrounds (hierarchically shrunk toward each team’s overall Run/Pass unit). Higher is better.`}
            {view === 'sit_def' && `Opponent-adjusted defensive ${sitMetric === 'succ' ? 'success rate' : 'winsorized EPA/play'} allowed vs an average FBS offense across all 8 down-and-distance × run/pass battlegrounds. Lower allowed is better.`}
            {view === 'depth' && 'Opponent-adjusted, INT-regressed passing EPA per attempt by air-yard throw depth (vs an average FBS opponent), alongside each offense’s shrunk throw-depth share.'}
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
