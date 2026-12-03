import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fixed, fmtDate, pct, signed, useCfb } from './data';
import { commonOpponentsReport, predictMatchup } from './powerModel';
import { TeamLink } from './ui';

const SITES = [
  ['neutral', 'Neutral site'],
  ['homeA', null],
  ['homeB', null],
];

const SITE_TAG = { H: 'vs', A: '@', N: 'n' };

function edgeClass(val, tol = 0.005) {
  if (val == null || Math.abs(val) < tol) return 'muted';
  return val > 0 ? 'win' : 'loss';
}

function SituationalBattleTable({ offTeam, defTeam, unit }) {
  const shiftPct = unit.markovShift * 100;
  return (
    <div className="pm-battle">
      <h4>
        {offTeam.team} offense vs {defTeam.team} defense
      </h4>
      <p className="note">
        Neutral play-calling tendencies paired with opponent-adjusted unit ratings.
        {Math.abs(shiftPct) >= 0.3 && (
          <>
            {' '}1st-down matchup shifts expected 2nd/3rd-down snaps{' '}
            <b>{signed(shiftPct, 1)}%</b> {shiftPct > 0 ? 'toward short/medium' : 'toward long'}.
          </>
        )}
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Situation</th>
              <th title="Offense's shrunk neutral play-calling share (run% or pass%) in this down-and-distance spot">Call%</th>
              <th title="Opponent-adjusted offensive success rate vs an average defense">Off Succ%</th>
              <th title="Opponent-adjusted defensive success rate allowed vs an average offense">Def Allow%</th>
              <th title="Projected success rate in this head-to-head matchup">Proj Succ%</th>
              <th title="Projected winsorized EPA per play in this head-to-head matchup">Proj EPA</th>
              <th title="Projected EPA/play minus FBS average for this situation (green favors offense, red favors defense)">Edge vs avg</th>
            </tr>
          </thead>
          <tbody>
            {unit.battles.map((b) => {
              const callLean = b.callRate - b.lgCallRate;
              const callCls = Math.abs(callLean) >= 0.05 ? (b.kind === 'pass' ? (callLean > 0 ? 'lean-pass' : 'lean-run') : (callLean > 0 ? 'lean-run' : 'lean-pass')) : undefined;
              return (
                <tr key={b.bkt}>
                  <td className="l">{b.label}</td>
                  <td className={callCls} title={`FBS avg: ${pct(b.lgCallRate)}%`}>{pct(b.callRate)}%</td>
                  <td>{pct(b.offSucc)}%</td>
                  <td>{pct(b.defSucc)}%</td>
                  <td><b>{pct(b.expSucc)}%</b></td>
                  <td>{signed(b.expEpa, 2)}</td>
                  <td className={edgeClass(b.edgeEpa, 0.015)}>{signed(b.edgeEpa, 2)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DepthClashTable({ offTeam, defTeam, depths }) {
  return (
    <div className="pm-battle">
      <h4>{offTeam.team} throws vs {defTeam.team} coverage</h4>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Air-yard depth</th>
              <th title="Offense's shrunk share of throws at this depth">Throw%</th>
              <th title="FBS average share of throws at this depth">FBS%</th>
              <th title="Opponent-adjusted offense EPA/att">Off EPA</th>
              <th title="Opponent-adjusted defense EPA/att allowed">Def Allow</th>
              <th title="Projected EPA/att in this matchup">Proj EPA</th>
              <th title="Projected EPA/att vs FBS average for this throw depth">Edge</th>
            </tr>
          </thead>
          <tbody>
            {depths.map((d) => (
              <tr key={d.depth}>
                <td className="l">{d.label}</td>
                <td>{pct(d.throwShare)}%</td>
                <td className="muted">{pct(d.lgThrowShare)}%</td>
                <td>{signed(d.offEpa, 2)}</td>
                <td>{signed(d.defEpa, 2)}</td>
                <td><b>{signed(d.expEpa, 2)}</b></td>
                <td className={edgeClass(d.edgeEpa, 0.02)}>{signed(d.edgeEpa, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CommonOpponentsSection({ a, b, sitA, sitB }) {
  const [selectedOpp, setSelectedOpp] = useState('all');
  const [side, setSide] = useState('off');

  const fullReport = useMemo(
    () => commonOpponentsReport(sitA, sitB, a.team_id, b.team_id, null),
    [sitA, sitB, a.team_id, b.team_id],
  );
  const validSelected = selectedOpp !== 'all' && fullReport.shared.some((s) => String(s.oppId) === selectedOpp)
    ? selectedOpp
    : 'all';
  const oppFilter = validSelected === 'all' ? null : Number(validSelected);

  const report = useMemo(
    () => (oppFilter == null ? fullReport : commonOpponentsReport(sitA, sitB, a.team_id, b.team_id, oppFilter)),
    [fullReport, oppFilter, sitA, sitB, a.team_id, b.team_id],
  );

  const hasShared = report.shared.length > 0;
  const rows = side === 'off' ? report.offRows : report.defRows;
  const fmtGameScore = (g) => `${SITE_TAG[g.site]} ${g.m > 0 ? 'W' : 'L'} ${g.pf}-${g.pa}`;

  return (
    <>
      <h3>Common opponents &amp; situational comparison</h3>

      {report.headToHead.length > 0 && (
        <p className="note">
          <b>Already met this season:</b>{' '}
          {report.headToHead.map(({ gameA }, idx) => (
            <span key={gameA.gid}>
              {idx > 0 && '; '}
              <Link to={`/cfb/game/${gameA.gid}`}>
                {fmtDate(gameA.d)}: {a.team} {gameA.m > 0 ? 'won' : 'lost'} {gameA.pf}-{gameA.pa} (NG {signed(gameA.ng, 0)}, Off EPA {signed(gameA.oe, 2)}, Def EPA {signed(gameA.de, 2)})
              </Link>
            </span>
          ))}
          .
        </p>
      )}

      {!hasShared ? (
        <p className="note">
          {a.team} and {b.team} have no common regular-season opponents in 2026. The Power Model bridges them across the
          full 891-game schedule graph via Ridge opponent adjustment.
        </p>
      ) : (
        <>
          <p className="note">
            {a.team} and {b.team} share <b>{report.shared.length}</b> common opponent{report.shared.length === 1 ? '' : 's'} this season.
            Positive edge favors {a.team}; negative favors {b.team}.
          </p>

          <div className="cfb-scroll">
            <table className="cfb-t">
              <thead>
                <tr className="grp">
                  <th className="blank" />
                  <th className="g" colSpan={4}>{a.team}</th>
                  <th className="g" colSpan={4}>{b.team}</th>
                  <th className="g" colSpan={2}>Edge ({a.team} − {b.team})</th>
                </tr>
                <tr>
                  <th className="l">Shared opponent</th>
                  <th className="l">Result</th>
                  <th title="Non-garbage scoring margin">NG Marg</th>
                  <th title="Turnover-regressed offensive EPA/play in this game">Off EPA</th>
                  <th title="Turnover-regressed defensive EPA/play allowed in this game (lower is better)">Def EPA</th>
                  <th className="l">Result</th>
                  <th title="Non-garbage scoring margin">NG Marg</th>
                  <th title="Turnover-regressed offensive EPA/play in this game">Off EPA</th>
                  <th title="Turnover-regressed defensive EPA/play allowed in this game (lower is better)">Def EPA</th>
                  <th title="Scoring margin difference vs this opponent">Marg</th>
                  <th title="Non-garbage margin difference vs this opponent">NG</th>
                </tr>
              </thead>
              <tbody>
                {report.shared.map((s) => (
                  <tr
                    key={s.oppId}
                    className={oppFilter === s.oppId ? 'onrow' : undefined}
                  >
                    <td className="l">
                      {s.fbs ? <TeamLink id={s.oppId}>{s.opp}</TeamLink> : s.opp}
                    </td>
                    <td className={`l ${s.gameA.m > 0 ? 'win' : 'loss'}`}>
                      <Link to={`/cfb/game/${s.gameA.gid}`} className="score">{fmtGameScore(s.gameA)}</Link>
                    </td>
                    <td>{signed(s.gameA.ng, 0)}</td>
                    <td>{signed(s.gameA.oe, 2)}</td>
                    <td>{signed(s.gameA.de, 2)}</td>
                    <td className={`l ${s.gameB.m > 0 ? 'win' : 'loss'}`}>
                      <Link to={`/cfb/game/${s.gameB.gid}`} className="score">{fmtGameScore(s.gameB)}</Link>
                    </td>
                    <td>{signed(s.gameB.ng, 0)}</td>
                    <td>{signed(s.gameB.oe, 2)}</td>
                    <td>{signed(s.gameB.de, 2)}</td>
                    <td className={edgeClass(s.marginDiff, 0.5)}>{signed(s.marginDiff, 0)}</td>
                    <td className={edgeClass(s.ngDiff, 0.5)}>{signed(s.ngDiff, 0)}</td>
                  </tr>
                ))}
                {report.shared.length > 1 && (
                  <tr className="totrow">
                    <td className="l">Average ({report.shared.length} shared)</td>
                    <td className="l">{signed(report.summary.avgMarginA, 1)}</td>
                    <td>{signed(report.summary.avgNgA, 1)}</td>
                    <td>{signed(report.summary.avgOffEpaA, 2)}</td>
                    <td>{signed(report.summary.avgDefEpaA, 2)}</td>
                    <td className="l">{signed(report.summary.avgMarginB, 1)}</td>
                    <td>{signed(report.summary.avgNgB, 1)}</td>
                    <td>{signed(report.summary.avgOffEpaB, 2)}</td>
                    <td>{signed(report.summary.avgDefEpaB, 2)}</td>
                    <td className={edgeClass(report.summary.avgMarginA - report.summary.avgMarginB, 0.5)}>
                      {signed(report.summary.avgMarginA - report.summary.avgMarginB, 1)}
                    </td>
                    <td className={edgeClass(report.summary.avgNgA - report.summary.avgNgB, 0.5)}>
                      {signed(report.summary.avgNgA - report.summary.avgNgB, 1)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="pm-bar">
            <div className="links">
              Situational split:{' '}
              <button type="button" className={`linkbtn${side === 'off' ? ' pm-on' : ''}`} onClick={() => setSide('off')}>
                Offense vs shared defenses
              </button>
              {' · '}
              <button type="button" className={`linkbtn${side === 'def' ? ' pm-on' : ''}`} onClick={() => setSide('def')}>
                Defense vs shared offenses
              </button>
            </div>
            {report.shared.length > 1 && (
              <label className="pm-opp-pick">
                Opponent:{' '}
                <select value={validSelected} onChange={(e) => setSelectedOpp(e.target.value)}>
                  <option value="all">All {report.shared.length} shared opponents</option>
                  {report.shared.map((s) => (
                    <option key={s.oppId} value={String(s.oppId)}>{s.opp}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <p className="note">
            {side === 'off'
              ? `How ${a.team}’s offense and ${b.team}’s offense each performed on 1st & 10, Short, Medium, and Long Run/Pass against the exact same defense(s). Green edge favors ${a.team}; small samples (<5 plays) are muted.`
              : `How ${a.team}’s defense and ${b.team}’s defense each held the exact same offense(s) on 1st & 10, Short, Medium, and Long Run/Pass. Lower allowed is better; green edge means ${a.team}’s defense performed better.`}
          </p>

          <div className="cfb-scroll">
            <table className="cfb-t">
              <thead>
                <tr className="grp">
                  <th className="blank" />
                  <th className="g" colSpan={3}>{a.team} ({side === 'off' ? 'Off' : 'Def allowed'})</th>
                  <th className="g" colSpan={3}>{b.team} ({side === 'off' ? 'Off' : 'Def allowed'})</th>
                  <th className="g" colSpan={2}>Edge ({a.team} vs {b.team})</th>
                </tr>
                <tr>
                  <th className="l">Situation</th>
                  <th>Plays</th>
                  <th>Succ%</th>
                  <th>EPA/p</th>
                  <th>Plays</th>
                  <th>Succ%</th>
                  <th>EPA/p</th>
                  <th title={side === 'off' ? `${a.team} Succ% minus ${b.team} Succ%` : `${b.team} Succ% allowed minus ${a.team} Succ% allowed (positive favors ${a.team})`}>Succ diff</th>
                  <th title={side === 'off' ? `${a.team} EPA/play minus ${b.team} EPA/play` : `${b.team} EPA allowed minus ${a.team} EPA allowed (positive favors ${a.team})`}>EPA diff</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const small = r.a.plays < 5 || r.b.plays < 5;
                  return (
                    <tr key={r.bkt} className={small ? 'muted' : undefined}>
                      <td className="l">{r.label}</td>
                      <td>{r.a.plays}</td>
                      <td>{r.a.succPct != null ? `${pct(r.a.succPct)}%` : '–'}</td>
                      <td>{r.a.epa != null ? signed(r.a.epa, 2) : '–'}</td>
                      <td>{r.b.plays}</td>
                      <td>{r.b.succPct != null ? `${pct(r.b.succPct)}%` : '–'}</td>
                      <td>{r.b.epa != null ? signed(r.b.epa, 2) : '–'}</td>
                      <td className={small ? 'muted' : edgeClass(r.succDiff, 0.02)}>
                        {r.succDiff != null ? `${signed(r.succDiff * 100, 1)}%` : '–'}
                      </td>
                      <td className={small ? 'muted' : edgeClass(r.epaDiff, 0.04)}>
                        {r.epaDiff != null ? signed(r.epaDiff, 2) : '–'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

/**
 * Full Power Model projection, layer-by-layer breakdown, 8 situational battlegrounds,
 * 4 air-yard passing depth clashes, and Common Opponents situational ledger.
 *
 * @param {object} props
 * @param {object} props.a           Team A row from teams.json
 * @param {object} props.b           Team B row from teams.json
 * @param {'neutral'|'homeA'|'homeB'} [props.defaultSite='neutral']
 */
export default function MatchupModel({ a, b, defaultSite = 'neutral' }) {
  const [site, setSite] = useState(defaultSite);
  const sitKeyA = `sit/${a.team_id}`;
  const sitKeyB = `sit/${b.team_id}`;
  const { data } = useCfb('power_model', sitKeyA, sitKeyB);

  const pred = useMemo(
    () => (data?.power_model ? predictMatchup(data.power_model, a.team_id, b.team_id, site) : null),
    [data, a.team_id, b.team_id, site],
  );

  if (!pred) return null;

  const { teamA, teamB, parts } = pred;
  const favName = pred.margin >= 0 ? a.team : b.team;
  const layerRows = [
    ['Macro game control', parts.macro, 'Fumble-adjusted margin, non-garbage margin & 3,600-sec average lead'],
    ['Situational play-by-play', parts.pbp, 'Turnover-regressed EPA/play (pace-scaled) + 8-bucket down & distance efficiency'],
    ['Style & passing-depth clash', parts.clash, `Neutral play-calling clash (${signed(parts.clashSit, 2)}) + air-yard coverage clash (${signed(parts.clashDep, 2)})`],
    ['Trench & yards/play', parts.trench, 'Opponent-adjusted yards/play + rushing line yards/carry (OL vs DL blocking)'],
    ['Active QB adjustment', parts.qb, `${teamA.active_qb || 'N/A'} (${signed(teamA.qb_adj, 2)}) vs ${teamB.active_qb || 'N/A'} (${signed(teamB.qb_adj, 2)})`],
    ['Special teams & penalties', parts.stPen, 'Empirical-Bayes FG% over expected, punting average & opponent-adjusted penalty yards'],
    ['Home-field edge', parts.hfa, site === 'neutral' ? 'Neutral venue' : site === 'homeA' ? `Home game for ${a.team}` : `Home game for ${b.team}`],
  ];

  return (
    <section className="pm-section">
      <h3>
        Power Model matchup{' '}
        <span className="muted" style={{ fontWeight: 'normal', fontSize: '12px' }}>
          (<Link to="/cfb/model">full ratings &amp; backtest</Link>)
        </span>
      </h3>

      <div className="pm-bar">
        <div className="links">
          Venue:{' '}
          {SITES.map(([k, lbl], idx) => (
            <span key={k}>
              {idx > 0 && ' · '}
              <button
                type="button"
                className={`linkbtn${site === k ? ' pm-on' : ''}`}
                onClick={() => setSite(k)}
              >
                {lbl || `At ${k === 'homeA' ? a.team : b.team}`}
              </button>
            </span>
          ))}
        </div>
      </div>

      <div className="pm-summary">
        <div>
          <span className="muted">Projected spread: </span>
          <b className="proj">{pred.spreadText}</b>
          <span className="muted">
            {' '}({favName} by {fixed(Math.abs(pred.margin), 2)} pts)
          </span>
        </div>
        <div>
          <span className="muted">Win prob: </span>
          <b>{a.team} {(pred.winProbA * 100).toFixed(1)}%</b>
          {' · '}
          <b>{b.team} {(pred.winProbB * 100).toFixed(1)}%</b>
        </div>
        <div>
          <span className="muted">Power ranks: </span>
          {a.team} #{teamA.power_rank} ({signed(teamA.power_rating, 1)}: Off #{teamA.off_rank}, Def #{teamA.def_rank})
          {' · '}
          {b.team} #{teamB.power_rank} ({signed(teamB.power_rating, 1)}: Off #{teamB.off_rank}, Def #{teamB.def_rank})
        </div>
        <div>
          <span className="muted">Expected pace: </span>
          {a.team} {fixed(pred.paceA, 1)} plays · {b.team} {fixed(pred.paceB, 1)} plays
          {teamA.active_qb && teamB.active_qb && (
            <>
              <span className="muted"> · Active QBs: </span>
              {teamA.active_qb} vs {teamB.active_qb}
            </>
          )}
        </div>
      </div>

      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Model layer</th>
              <th title={`Points favoring ${a.team} (+) or ${b.team} (−)`}>Edge ({a.team})</th>
              <th className="l">What drives it</th>
            </tr>
          </thead>
          <tbody>
            {layerRows.map(([label, val, desc]) => (
              <tr key={label}>
                <td className="l">{label}</td>
                <td className={edgeClass(val, 0.05)}>{signed(val, 2)}</td>
                <td className="l muted">{desc}</td>
              </tr>
            ))}
            <tr className="totrow">
              <td className="l">Projected margin ({a.team} − {b.team})</td>
              <td className={edgeClass(pred.margin, 0.05)}>{signed(pred.margin, 2)}</td>
              <td className="l">{pred.spreadText} · site model estimate, not a betting line</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h3>Situational battlegrounds (down, distance &amp; run/pass)</h3>
      <div className="pm-pair">
        <SituationalBattleTable offTeam={a} defTeam={b} unit={pred.offA} />
        <SituationalBattleTable offTeam={b} defTeam={a} unit={pred.offB} />
      </div>

      <h3>Air-yard passing depth clash</h3>
      <div className="pm-pair">
        <DepthClashTable offTeam={a} defTeam={b} depths={pred.offA.depths} />
        <DepthClashTable offTeam={b} defTeam={a} depths={pred.offB.depths} />
      </div>

      <CommonOpponentsSection a={a} b={b} sitA={data[sitKeyA]} sitB={data[sitKeyB]} />
    </section>
  );
}
