import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { fixed, fmtDate, pct, signed, useCfb } from './data';
import { Status, TeamLink } from './ui';
import WhoPlayed from './WhoPlayed';

const SITE_TAG = { Home: 'vs', Away: '@', Neutral: 'n' };

const KIND_LABEL = {
  to: ['TURNOVER', 'pm-tag-bad'],
  flag: ['PENALTY', 'pm-tag-warn'],
  coach: ['4TH DOWN', 'pm-tag-warn'],
  bad: ['KILLER', 'pm-tag-bad'],
  good: ['CLUTCH', 'pm-tag-good'],
};

function fmtLines(lines) {
  if (!lines?.length) return '';
  const reg = lines.slice(0, 4).join('-');
  return lines.length > 4 ? `${reg} (${lines.slice(4).join('/')} OT)` : reg;
}

function fmtAuditVal(r, val) {
  return r.fmt === 'epa' ? signed(val, 3) : `${pct(val)}%`;
}

function DossierCard({ g, idx, prefix, dossier }) {
  return (
    <section className="pm-dossier">
      <h4>
        {prefix} #{idx + 1} · Week {g.week} ({fmtDate(g.date)}):{' '}
        <Link to={`/cfb/game/${g.game_id}`}>
          Florida {g.pf}, {SITE_TAG[g.site] === '@' ? 'at ' : ''}{g.opp} {g.pa}{g.overtime ? ' (OT)' : ''}
        </Link>
        {g.opp_power_rank && <span className="muted" style={{ fontWeight: 'normal' }}> · Opp Power #{g.opp_power_rank}</span>}
      </h4>
      <p className="pm-dossier-head"><b>{dossier.headline}</b></p>
      <p className="note">{dossier.verdict}</p>
      <div className="pm-dossier-meta">
        <span>Quarters: <b>{fmtLines(g.uf_lines)}</b> vs {fmtLines(g.opp_lines)}</span>
        <span>Thru Q3: <b>{signed(g.q3_diff, 0)}</b> · Q4: <b className={g.q4_diff < 0 ? 'loss' : g.q4_diff > 0 ? 'win' : ''}>{signed(g.q4_diff, 0)}</b></span>
        <span>Led: <b>{Math.round(g.led_pct * 100)}%</b> · EPA: Off <b>{signed(g.off_epa, 2)}</b> / Def <b>{signed(g.def_epa, 2)}</b></span>
        <span>Sacks A/M: <b>{g.sacks_allowed}/{g.sacks_made}</b> · TOs: <b>{g.uf_to}–{g.opp_to}</b> · Flags: <b>{g.pen_str}</b> · FG: <b>{g.fg_m}/{g.fg_a}</b></span>
      </div>
      <div className="cfb-scroll">
        <table className="cfb-t pm-plays">
          <thead>
            <tr>
              <th className="l">Clock</th>
              <th className="l">Spot</th>
              <th className="l">Type</th>
              <th className="l">What happened</th>
            </tr>
          </thead>
          <tbody>
            {dossier.moments.map((m, mi) => {
              const [lbl, cls] = KIND_LABEL[m.kind] || ['PLAY', ''];
              return (
                <tr key={mi}>
                  <td className="l"><b>{m.when}</b></td>
                  <td className="l muted">{m.spot}</td>
                  <td className="l"><span className={`pm-tag ${cls}`}>{lbl}</span></td>
                  <td className="l pm-wrap">{m.text}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function FloridaPostmortem() {
  const { data, error } = useCfb('florida_postmortem');

  useEffect(() => {
    document.title = '2026 Florida Post-Mortem: Three Seasons in One, Zero Close Losses & 4-0 Cardiac Magic · CFB';
  }, []);

  if (!data) return <Status error={error} />;

  const d = data.florida_postmortem;
  const s = d.summary;
  const w = d.splits.wins;
  const l = d.splits.losses;
  const losses = d.games.filter((g) => g.loss_dossier);
  const escapes = d.games.filter((g) => g.escape_dossier);

  return (
    <article className="pm-article">
      <h2>2026 Florida Post-Mortem: Three Seasons in One, Zero Close Losses &amp; 4–0 Cardiac Magic</h2>
      <p className="asof">
        Forensic breakdown of <TeamLink id={d.team_id}>Florida</TeamLink> through {fmtDate(d.games_through, true)} ·{' '}
        AP #{s.ap_rank} / CFP #{s.cfp_rank} · <Link to="/cfb/model">Power Model #{s.power_rank}</Link> ·{' '}
        <Link to="/cfb/model/fun">Eye Test #{s.eye_rank} ({s.archetype})</Link> · ESPN FPI #{s.fpi_rank} · Actual record <b>{s.record}</b>
      </p>

      <div className="pm-summary">
        <div>
          <b>The Paradox:</b> Florida is the exact bizarro-world mirror image of{' '}
          <Link to="/cfb/lsu/postmortum">7–5 LSU</Link>. The Gators finished <b>#{s.power_rank}</b> in Power Rating and played like a{' '}
          <b>{fixed(s.played_like, 1)}-win team</b> (Luck <b className="win">{signed(s.luck, 2)}</b>) — yet walked away <b>8–4</b> and
          ranked <b>#{s.ap_rank} AP / #{s.cfp_rank} CFP</b> by going <b className="win">{s.one_score} in 1-score games</b> and beating{' '}
          <b>#4 Texas in Austin</b> with a backup quarterback.
        </div>
        <div>
          <b>The Wildest Rollercoaster in the Top 25:</b> Game-to-game residual volatility of <b>{fixed(s.game_sd, 1)} pts</b> —
          max upside of <b className="win">{signed(s.max_upside, 1)}</b> (52–28 rout of #11 Ole Miss), contrasted with{' '}
          <b>ZERO close losses</b>: all four defeats came by <b>16 to 28 points</b> (avg loss margin <b className="loss">{fixed(s.avg_loss_margin, 1)}</b>).
        </div>
        <div>
          <b>The Closer Engine:</b> <b>{s.close_q4}</b> when within 10 pts entering Q4 (avg Q4 margin <b className="win">{signed(s.close_q4_margin, 1)}</b>) ·{' '}
          <b>#{s.havoc_rank}</b> in Strip-Sack Havoc ({s.sacks_tot} sacks, {s.tfl_tot} TFL, {s.def_td} Def TDs) ·{' '}
          Kicker Patrick Durkin <b>{s.fg_str} FG</b> ({pct(s.fg_pct)}%) · Active QB: <b>{s.active_qb}</b>.
        </div>
      </div>

      <h3>The short verdict: how did one team contain BOTH a Top-10 ceiling and a 28-point floor?</h3>
      <div className="prose">
        <p>
          Unlike LSU’s consistent season ruined by 4th-quarter meltdowns, 2026 Florida was <b>three completely different
          football teams wearing the same helmet</b>. Four structural forces explain the whole 8–4 ride:
        </p>
        <ol className="pm-ol">
          <li>
            <b>A midseason defensive rebirth out of thin air:</b> Through Week 6, Florida played pure Big-12 shootout defense
            (<b>29.0 PA/g</b>, <b>+0.138 Def EPA/play</b>, <b>+0.307 Opp Pass EPA/att</b>) against an average opponent rank of #31.
            Starting in Week 7 AT #4 Texas — against a <i>harder</i> gauntlet (#4 Texas, #1 Georgia, #17 Oklahoma, @ Kentucky, Vandy, @ FSU) —
            Florida flipped into a legitimate top-15 SEC defense: <b>20.8 PA/g</b>, <b className="win">−0.102 Def EPA/play</b>{' '}
            (a massive <b>−0.240 EPA/play</b> turnaround!) and <b>+0.016 Opp Pass EPA/att</b>.
          </li>
          <li>
            <b>The QB carousel whiplash (Aaron Philo vs. Tramell Jones Jr.):</b> Philo was electric early (<b>+0.327 EPA/att</b>,{' '}
            <b>50.0% / +0.96 EPA</b> on deep balls), cratered with two early picks against #1 Georgia, and then returned in Weeks 11–13
            to win three straight with <b>0 passing TDs AND 0 interceptions</b>. In between, backup Tramell Jones Jr. delivered the upset
            of the year at #4 Texas (22/35, 2 TD, 0 INT + a game-icing 3rd &amp; 7 scramble) before getting swallowed whole by Georgia
            and Oklahoma (<b>0 TD, 3 INT, and a 66-yd scoop-and-score</b>).
          </li>
          <li>
            <b>Two self-imposed offensive handcuffs:</b> Florida’s staff had the <b>#18 worst 1st-down play-calling leak in FBS</b>{' '}
            (running <b>64.2%</b> on 1st &amp; 10 even though passing succeeded 51.8% vs rushing 40.0%) AND threw the{' '}
            <b>#5 highest share of behind-the-line passes in America (29.5%)</b> — creating the <b>#134 pass depth mix</b> in FBS despite
            ranking <b>#23 in passing execution</b> whenever QBs threw downfield! When SEC fronts stuffed Florida’s run game
            (<b>30.8% stuffed in losses!</b>), the offense died completely.
          </li>
          <li>
            <b>An elite clutch triangle (Havoc + 4th-Down Guts + Automatic Kicking):</b> Even when Florida led for only about a fifth
            of the game at Texas (Led 18%), Kentucky (Led 20%), and Vanderbilt (Led 18%), they refused to fold — riding{' '}
            <b>Jayden Woods</b> (10 sacks), <b>Myles Graham</b> (Arch Manning strip-sack + 57-yd scoop-and-score),{' '}
            <b>Jadan Baugh</b> (73.9% short-yardage hammer), aggressive 4th-down calls (<b>#27 Go%</b>), and{' '}
            <b>Patrick Durkin’s 18/19 FG kicking</b> to a flawless 4–0 in one-score games.
          </li>
        </ol>
      </div>

      <h3>1. Bizarro twins: 8–4 Florida vs. 7–5 LSU</h3>
      <p className="note">
        Side-by-side proof of how two SEC programs produced completely opposite seasons in 2026. Compare with the{' '}
        <Link to="/cfb/lsu/postmortum">full 2026 LSU post-mortem →</Link>
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Dimension</th>
              <th>Florida (8–4)</th>
              <th>LSU (7–5)</th>
              <th className="l">Why it’s a mirror image</th>
            </tr>
          </thead>
          <tbody>
            {d.mirror_vs_lsu.map((r) => (
              <tr key={r.metric}>
                <td className="l"><b>{r.metric}</b></td>
                <td><b>{r.uf}</b></td>
                <td className="muted">{r.lsu}</td>
                <td className="l muted">{r.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>2. Three seasons in one: the Three-Act arc &amp; 12-game forensic log</h3>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Act</th>
              <th>W-L</th>
              <th>PPG</th>
              <th>PA/g</th>
              <th>Off EPA</th>
              <th>Def EPA</th>
              <th>Sacks/g</th>
              <th>TO (Net)</th>
              <th>FG</th>
              <th className="l">What happened</th>
            </tr>
          </thead>
          <tbody>
            {d.acts.map((a) => (
              <tr key={a.key}>
                <td className="l"><b>{a.label}</b></td>
                <td><b>{a.record}</b></td>
                <td>{fixed(a.ppg, 1)}</td>
                <td>{fixed(a.papg, 1)}</td>
                <td className={a.off_epa > 0.1 ? 'win' : a.off_epa < 0 ? 'loss' : ''}>{signed(a.off_epa, 3)}</td>
                <td className={a.def_epa < -0.05 ? 'win' : a.def_epa > 0.05 ? 'loss' : ''}><b>{signed(a.def_epa, 3)}</b></td>
                <td>{fixed(a.sacks_made_pg, 1)}</td>
                <td className={a.to_margin < 0 ? 'loss' : 'win'}>{a.uf_to_tot} ({signed(a.to_margin, 0)})</td>
                <td>{a.fg_str}</td>
                <td className="l muted">{a.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="note" style={{ marginTop: '8px' }}>
        Green rows = the four 1-score cardiac escapes (4–0); red rows = the four 16–28 point blowout losses. Off/Def EPA
        are turnover-regressed EPA per play. Click any score for the full box score.
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th>Wk</th>
              <th className="l">Opponent</th>
              <th title="Opponent rank in this site's Power Model">Opp Pwr</th>
              <th className="l">Result</th>
              <th className="l" title="Quarter-by-quarter scoring: Florida vs Opponent">Quarters (UF / Opp)</th>
              <th title="Score differential entering the 4th quarter">Thru Q3</th>
              <th title="4th-quarter scoring margin">Q4</th>
              <th title="Share of regulation spent leading">Led%</th>
              <th title="Florida turnover-regressed offensive EPA/play">Off EPA</th>
              <th title="Florida turnover-regressed defensive EPA/play allowed (lower is better)">Def EPA</th>
              <th title="Sacks allowed by Florida / Sacks recorded by Florida defense">Sacks A/M</th>
              <th title="Florida turnovers committed - opponent turnovers forced">TO</th>
              <th title="Florida field goals made / attempted">FG</th>
              <th className="l" title="Florida penalties-yards">Flags</th>
              <th className="l">QB Line</th>
            </tr>
          </thead>
          <tbody>
            {d.games.map((g) => (
              <tr
                key={g.game_id}
                className={g.result === 'L' ? 'pm-loss-row' : g.escape_dossier ? 'pm-win-row' : undefined}
              >
                <td>W{g.week}</td>
                <td className="l">
                  <span className="muted">{SITE_TAG[g.site]} </span>
                  {g.opp_fbs ? <TeamLink id={g.opp_id}>{g.opp}</TeamLink> : g.opp}
                </td>
                <td>{g.opp_power_rank ? `#${g.opp_power_rank}` : <span className="muted">FCS</span>}</td>
                <td className={`l ${g.result === 'W' ? 'win' : 'loss'}`}>
                  <Link to={`/cfb/game/${g.game_id}`} className="score">
                    {g.result} {g.pf}-{g.pa}{g.overtime ? ' OT' : ''}
                  </Link>
                </td>
                <td className="l muted">{fmtLines(g.uf_lines)} / {fmtLines(g.opp_lines)}</td>
                <td className={g.q3_diff > 0 ? 'win' : g.q3_diff < 0 ? 'loss' : 'muted'}>{signed(g.q3_diff, 0)}</td>
                <td className={g.q4_diff > 0 ? 'win' : g.q4_diff < 0 ? 'loss' : 'muted'}><b>{signed(g.q4_diff, 0)}</b></td>
                <td>{Math.round(g.led_pct * 100)}%</td>
                <td>{signed(g.off_epa, 2)}</td>
                <td className={g.def_epa <= -0.05 ? 'win' : g.def_epa >= 0.2 ? 'loss' : ''}>{signed(g.def_epa, 2)}</td>
                <td className={g.sacks_made >= 5 ? 'win' : g.sacks_allowed >= 3 ? 'loss' : undefined}>
                  {g.sacks_allowed} / {g.sacks_made}
                </td>
                <td className={g.uf_to > g.opp_to ? 'loss' : g.uf_to < g.opp_to ? 'win' : 'muted'}>{g.uf_to}–{g.opp_to}</td>
                <td className={g.fg_m < g.fg_a ? 'loss' : undefined}>{g.fg_m}/{g.fg_a}</td>
                <td className={`l ${g.pen_n >= 10 ? 'loss' : ''}`}>{g.pen_str}</td>
                <td className="l muted">{g.qb_line}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <WhoPlayed teamId={d.team_id} title="Who played, game by game" />

      <h3>3. The midseason defensive rebirth (Weeks 1–6 vs. Weeks 7–13)</h3>
      <p className="note">
        Usually when a defense improves midseason, it’s because the schedule got softer. Florida’s got <b>harder</b>{' '}
        (average FBS opponent Power rank jumped from #{fixed(d.def_transform[0].avg_opp_pwr, 1)} to #{fixed(d.def_transform[1].avg_opp_pwr, 1)}, adding #4 Texas, #1 Georgia, and #17 Oklahoma) —
        and the defense STILL cut opponent EPA/play by <b>0.240 points per snap</b>.
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Stretch</th>
              <th>W-L</th>
              <th>Avg Opp Pwr</th>
              <th>PA/g</th>
              <th>Def EPA</th>
              <th>Opp Pass EPA</th>
              <th>Opp Pass%</th>
              <th>Stuff%</th>
              <th>Sacks/g</th>
              <th className="l">Opponents</th>
            </tr>
          </thead>
          <tbody>
            {d.def_transform.map((x, idx) => (
              <tr key={x.label}>
                <td className="l"><b>{x.label}</b></td>
                <td>{x.record}</td>
                <td>#{fixed(x.avg_opp_pwr, 1)}</td>
                <td className={idx === 1 ? 'win' : 'loss'}><b>{fixed(x.papg, 1)}</b></td>
                <td className={idx === 1 ? 'win' : 'loss'}><b>{signed(x.def_epa, 3)}</b></td>
                <td className={idx === 1 ? 'win' : 'loss'}>{signed(x.opp_pass_epa, 3)}</td>
                <td>{pct(x.opp_pass_succ)}%</td>
                <td>{pct(x.stuff_pct)}%</td>
                <td>{fixed(x.sacks_made_pg, 1)}</td>
                <td className="l muted">{x.opp_note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>4. The QB carousel: Aaron Philo vs. Tramell Jones Jr.</h3>
      <p className="note">
        Notice the wild contrast: Philo was dramatically more efficient downfield (+0.96 EPA on 20+ yd throws vs Jones’s 0.00),
        and threw less than half as many interceptions per attempt (2.3% vs 5.2%) — yet Jones authored the single greatest
        quarterback performance of Florida’s year in Austin before running headfirst into Georgia and Oklahoma.
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Quarterback</th>
              <th>G</th>
              <th>Cmp/Att</th>
              <th>Cmp%</th>
              <th>Yds</th>
              <th>TD/INT</th>
              <th>INT%</th>
              <th>EPA/att</th>
              <th>ADOT</th>
              <th>LOS% (EPA)</th>
              <th>Deep% (Cmp / EPA)</th>
              <th className="l">Season arc</th>
            </tr>
          </thead>
          <tbody>
            {d.qbs.map((q) => (
              <tr key={q.player}>
                <td className="l">
                  {q.athlete_id ? <Link to={`/cfb/player/${q.athlete_id}`}><b>{q.player}</b></Link> : <b>{q.player}</b>}
                </td>
                <td>{q.games}</td>
                <td>{q.cmp}/{q.att}</td>
                <td>{pct(q.cmp_pct)}%</td>
                <td>{q.yds}</td>
                <td>{q.td}/{q.ints}</td>
                <td className={q.int_rate >= 0.04 ? 'loss' : 'win'}>{pct(q.int_rate)}%</td>
                <td className={q.epa_att >= 0.25 ? 'win' : ''}><b>{signed(q.epa_att, 3)}</b></td>
                <td>{fixed(q.adot, 1)}</td>
                <td>{pct(q.los_share)}% ({signed(q.los_epa, 2)})</td>
                <td className={q.deep_epa >= 0.5 ? 'win' : 'loss'}>
                  {pct(q.deep_share)}% ({pct(q.deep_cmp_pct)}% / {signed(q.deep_epa, 2)})
                </td>
                <td className="l muted">{q.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>5. Boom or bust: 8 wins vs. 4 blowout losses</h3>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Category</th>
              <th>8 Wins</th>
              <th>4 Losses</th>
              <th className="l">Why Florida either won or got blown out</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="l">Points for / against (avg margin · Q4)</td>
              <td className="win">{fixed(w.ppg, 1)}–{fixed(w.papg, 1)} ({signed(w.avg_margin, 1)} · {signed(w.avg_q4_diff, 1)} Q4)</td>
              <td className="loss">{fixed(l.ppg, 1)}–{fixed(l.papg, 1)} ({signed(l.avg_margin, 1)} · {signed(l.avg_q4_diff, 1)} Q4)</td>
              <td className="l muted">Zero middle ground: avg loss margin was −20.5 pts</td>
            </tr>
            <tr>
              <td className="l">Run success% / Stuff% / Run EPA</td>
              <td className="win">{pct(w.run_succ)}% · {pct(w.stuff_pct)}% · {signed(w.run_epa, 2)}</td>
              <td className="loss"><b>{pct(l.run_succ)}% · {pct(l.stuff_pct)}% · {signed(l.run_epa, 2)}</b></td>
              <td className="l muted">Nearly 1 in 3 runs stuffed at/behind the line in losses (line YPC fell {fixed(w.line_ypc, 2)} → {fixed(l.line_ypc, 2)})</td>
            </tr>
            <tr>
              <td className="l">Pass success% / Pass EPA per play</td>
              <td className="win">{pct(w.pass_succ)}% · {signed(w.pass_epa, 2)}</td>
              <td className="loss">{pct(l.pass_succ)}% · {signed(l.pass_epa, 2)}</td>
              <td className="l muted">Deep shots (20+ yds) plummeted from {pct(w.deep_cmp_pct)}% (+{fixed(w.deep_epa, 2)}) to {pct(l.deep_cmp_pct)}% ({signed(l.deep_epa, 2)})</td>
            </tr>
            <tr>
              <td className="l">3rd down / 4th down (total 4th-down EPA)</td>
              <td className="win">{pct(w.d3_conv)}% · {w.d4_conv_str} ({signed(w.d4_epa, 1)})</td>
              <td className="loss">{pct(l.d3_conv)}% · {l.d4_conv_str} ({signed(l.d4_epa, 1)})</td>
              <td className="l muted">19.3-point EPA swing on 4th down alone between wins and losses</td>
            </tr>
            <tr>
              <td className="l">Sacks allowed / Sacks made per game</td>
              <td className="win">{w.sacks_allowed_pg} allow / <b>{w.sacks_made_pg} made</b></td>
              <td className="loss">{l.sacks_allowed_pg} allow / {l.sacks_made_pg} made</td>
              <td className="l muted">7 sacks at Auburn, 5 at Texas, 6 at FSU — vs just {l.sacks_made_pg}/g in the 4 losses</td>
            </tr>
            <tr>
              <td className="l">Turnovers committed (net margin)</td>
              <td className="win">{w.uf_to_tot} ({signed(w.to_margin, 0)})</td>
              <td className="loss"><b>{l.uf_to_tot} ({signed(l.to_margin, 0)})</b></td>
              <td className="l muted">9 giveaways vs 1 takeaway across the 4 losses (0–0 Mizzou, 3–0 SC, 4–1 UGA, 2–0 OU)</td>
            </tr>
            <tr>
              <td className="l">Field goals / Penalties per game</td>
              <td>FG <b>{w.fg_str}</b> · {w.pen_n_pg} for {w.pen_y_pg} yds</td>
              <td className="loss">FG {l.fg_str} · {l.pen_n_pg} for {l.pen_y_pg} yds</td>
              <td className="l muted">Durkin went 15-for-15 in wins (and even survived 16–138 flags at Auburn!)</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h3>6. The screen-pass handcuff: passing depth &amp; coaching audit</h3>
      <p className="note">
        Florida ranked <b>#5 in FBS</b> in throwing at or behind the line of scrimmage (29.5% of passes) and{' '}
        <b>#134 in pass depth mix</b> — yet ranked <b>#23 in passing execution</b>! Notice how Intermediate (10–19 yds)
        still posted <b>+0.54 EPA/att even in losses</b>, while behind-the-line throws went negative (−0.04).
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr className="grp">
              <th className="blank" />
              <th className="g" colSpan={5}>8 Wins</th>
              <th className="g" colSpan={5}>4 Losses</th>
            </tr>
            <tr>
              <th className="l">Air-yard depth</th>
              <th>Att</th>
              <th>Share</th>
              <th>Cmp%</th>
              <th>EPA/att</th>
              <th>INT</th>
              <th>Att</th>
              <th>Share</th>
              <th>Cmp%</th>
              <th>EPA/att</th>
              <th>INT</th>
            </tr>
          </thead>
          <tbody>
            {d.depth.map((r) => (
              <tr key={r.key}>
                <td className="l">{r.label}</td>
                <td>{r.w_att}</td>
                <td>{pct(r.w_share)}%</td>
                <td>{pct(r.w_cmp)}%</td>
                <td>{signed(r.w_epa, 2)}</td>
                <td>{r.w_int}</td>
                <td>{r.l_att}</td>
                <td>{pct(r.l_share)}%</td>
                <td>{pct(r.l_cmp)}%</td>
                <td className={r.l_epa < 0 ? 'loss' : 'win'}><b>{signed(r.l_epa, 2)}</b></td>
                <td>{r.l_int}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="cfb-scroll" style={{ marginTop: '10px' }}>
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Coaching / scheme signal</th>
              <th>Florida</th>
              <th>FBS median</th>
              <th>Rank</th>
              <th className="l">Diagnosis</th>
            </tr>
          </thead>
          <tbody>
            {d.coaching_audit.map((r) => (
              <tr key={r.key}>
                <td className="l">{r.label}</td>
                <td><b>{fmtAuditVal(r, r.value)}</b></td>
                <td className="muted">{fmtAuditVal(r, r.fbs_median)}</td>
                <td>#{r.rank}/138</td>
                <td className="l muted">{r.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>7. The four closers who saved 8–4</h3>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Player</th>
              <th className="l">Role</th>
              <th className="l">2026 Line</th>
              <th className="l">Signature moments</th>
            </tr>
          </thead>
          <tbody>
            {d.heroes.map((h) => (
              <tr key={h.name}>
                <td className="l">
                  {h.athlete_id ? <Link to={`/cfb/player/${h.athlete_id}`}><b>{h.name}</b></Link> : <b>{h.name}</b>}
                </td>
                <td className="l muted">{h.role}</td>
                <td className="l"><b>{h.stat}</b></td>
                <td className="l muted">{h.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>8. Crime-scene dossiers — Part A: the 4 blowout autopsies</h3>
      <p className="note">
        Every turning-point play below is written by hand, then checked against ESPN’s play-by-play each time this page
        is built (scores, down and distance, yard lines, names, yardage). Notice the pattern:
        Missouri and South Carolina exposed the early shootout defense; Georgia and Oklahoma wasted elite defensive efforts
        with catastrophic turnovers.
      </p>
      {losses.map((g, idx) => (
        <DossierCard key={g.game_id} g={g} idx={idx} prefix="Loss" dossier={g.loss_dossier} />
      ))}

      <h3>9. Miracle dossiers — Part B: the 4 cardiac 1-score escapes (4–0)</h3>
      <p className="note">
        To understand why Florida finished 8–4 instead of 5–7, you have to watch how they closed all four nail-biters —
        leading for only about a fifth of the game in three of them.
      </p>
      {escapes.map((g, idx) => (
        <DossierCard key={g.game_id} g={g} idx={idx} prefix="Escape" dossier={g.escape_dossier} />
      ))}

      <h3>10. The 2027 takeaway: fragile luck or sleeping giant?</h3>
      <div className="prose">
        <p>
          The serious <Link to="/cfb/model">Power Model (#{s.power_rank})</Link> warns that going <b>4–0 in one-score games</b>{' '}
          with a <b>+1.23 Luck</b> cushion almost never repeats automatically — if Florida flips just two coin flips in 2027,
          an 8–4 record becomes 6–6 overnight.
        </p>
        <p>
          Yet the <Link to="/cfb/model/fun">Eye Test (#{s.eye_rank}, Complete Closer)</Link> spots why Gator fans should be
          genuinely excited: <b>Florida’s second-half defensive transformation (−0.102 Def EPA against Texas, Georgia, Oklahoma,
          Kentucky, Vandy, and FSU) and #9 Strip-Sack Havoc pass rush are real, repeatable SEC traits.</b> And the offense’s
          biggest problems are <i>fixable coaching choices</i> — stop running into 30% stuff rates on 1st &amp; 10 (#18 worst leak),
          cut the 29.5% behind-the-line screen diet (#5 highest in FBS), and let <b>Aaron Philo</b> (#23 pass execution, +0.96 EPA deep)
          throw downfield on early downs. Pair Act I’s offense with Act III’s defense, and Florida stops needing miracles to win 10 games.
        </p>
        <p className="note">
          Explore more: <TeamLink id={d.team_id}>Florida team page</TeamLink> ·{' '}
          <Link to="/cfb/lsu/postmortum">2026 LSU post-mortem</Link> ·{' '}
          <Link to="/cfb/indiana/postmortum">2026 Indiana post-mortem</Link> ·{' '}
          <Link to="/cfb/model">Power Model ratings</Link> ·{' '}
          <Link to="/cfb/model/fun">Eye Test / Fun Model</Link> ·{' '}
          <Link to="/cfb/matchups?a=57&b=99">Florida vs. LSU matchup</Link>
        </p>
      </div>
    </article>
  );
}
