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
  good: ['SURVIVED', 'pm-tag-good'],
};

function fmtLines(lines) {
  if (!lines?.length) return '';
  const reg = lines.slice(0, 4).join('-');
  return lines.length > 4 ? `${reg} (${lines.slice(4).join('/')} OT)` : reg;
}

export default function LsuPostmortem() {
  const { data, error } = useCfb('lsu_postmortem');

  useEffect(() => {
    document.title = '2026 LSU Post-Mortem: How a Top-10 Roster Went 7-5 · CFB';
  }, []);

  if (!data) return <Status error={error} />;

  const d = data.lsu_postmortem;
  const s = d.summary;
  const w = d.splits.wins;
  const l = d.splits.losses;
  const losses = d.games.filter((g) => g.result === 'L');

  return (
    <article className="pm-article">
      <h2>2026 LSU Post-Mortem: How a Top-10 Team Went 7–5</h2>
      <p className="asof">
        Forensic breakdown of <TeamLink id={d.team_id}>LSU</TeamLink> through {fmtDate(d.games_through, true)} ·{' '}
        <Link to="/cfb/model">Power Model #{s.power_rank}</Link> ·{' '}
        <Link to="/cfb/model/fun">Eye Test #{s.eye_rank}</Link> · ESPN FPI #{s.fpi_rank} · Actual record <b>{s.record}</b>
      </p>

      <div className="pm-summary">
        <div>
          <b>The Paradox:</b> LSU beat its 7 defeated opponents by an average of <b>+{fixed(s.avg_win_margin, 1)} points</b>{' '}
          (not a single win closer than 15 points), finished <b>#{s.def_rank}</b> in defensive Power Rating and <b>#{s.havoc_rank}</b> in
          Strip-Sack Havoc, and played like a <b>{fixed(s.played_like, 1)}-win team</b> (Luck <b>{signed(s.luck, 2)}</b>) — yet finished 7–5.
        </div>
        <div>
          <b>The Smoking Gun:</b> Across its three November marquee games (<b>#5 Alabama</b>, <b>#4 Texas</b>, <b>#6 Tennessee</b>),
          LSU <b>led {s.nov_q1_q3_for}–{s.nov_q1_q3_against} through three quarters</b> — and was outscored{' '}
          <b className="loss">{s.nov_q4_for}–{s.nov_q4_against} in the fourth quarter</b>.
        </div>
        <div>
          <b>The Record in Close Spots:</b> <b>{s.one_score}</b> in 1-score games · <b>{s.close_q4}</b> in games within 10 pts entering Q4
          (avg Q4 margin <b>{signed(s.close_q4_margin, 1)}</b>) · FG <b>{s.fg_str}</b> ({pct(s.fg_pct)}%) · Active QB: <b>{s.active_qb}</b>.
        </div>
      </div>

      <h3>The short verdict: who is actually to blame?</h3>
      <div className="prose">
        <p>
          Was LSU’s 7–5 season bad play-calling, bad coaching, or pure bad luck? The play-by-play splits and exact
          fourth-quarter transcripts give a sharp answer — it was a four-part failure, not one cartoon villain:
        </p>
        <ol className="pm-ol">
          <li>
            <b>Sacks and a stalled run game against real SEC fronts (~45%):</b> Against its 7 wins, LSU allowed <b>{w.sacks_allowed_pg} sacks</b> and{' '}
            <b>{w.tfl_allowed_pg} TFLs</b> per game while rushing at a {pct(w.run_succ)}% success rate. Against its 5 losses (four of them Power Top-14
            teams), sacks allowed nearly tripled to <b>{l.sacks_allowed_pg}/game</b> (20 sacks in 5 games, peaking at <b>8 sacks / 13 TFLs</b> at
            Tennessee), run success crashed to <b>{pct(l.run_succ)}%</b>, and stuff rate jumped to <b>{pct(l.stuff_pct)}%</b>.
          </li>
          <li>
            <b>Zero vertical stretch (~20%):</b> Contrary to lazy narratives, LSU was <i>not</i> a stubborn run-run-pass staff
            (<b>#18 in FBS</b> in 1st &amp; 10 neutral pass rate). Its real scheme ceiling was horizontal passing: LSU threw 20+ air yards on
            just <b>9.9%</b> of attempts (<b>#127 of 138</b> in FBS) — and attempted only <b>11 deep passes total</b> across all 5 losses
            (5.9% of throws), while throwing <b>42 passes at or behind the line</b> for <b>−0.21 EPA/att</b>.
          </li>
          <li>
            <b>Late-game discipline &amp; 4th-down execution (~20%):</b> LSU committed <b>27 penalties for 191 yards</b> across the Texas
            and Tennessee losses alone, went <b>0-for-6 on 4th down</b> against Alabama and Tennessee (<b>−23.18 EPA</b> combined), took a
            punter delay-of-game before a 32-yard Alabama punt return that set up a touchdown on the next play, jumped offside <i>twice</i> on Ole Miss’s 2-point try, and punted on{' '}
            <b>4th &amp; 1 with 1:37 left</b> up 3 at Kentucky.
          </li>
          <li>
            <b>Catastrophic red-zone turnovers &amp; missed kicks (~15%):</b> LSU committed <b>11 turnovers</b> in its 5 losses, including{' '}
            <b>two end-zone interceptions</b> and a <b>missed 38-yard FG</b> against Texas (three trips inside the UT 20 for zero points in a
            1-point loss), a final-minute end-zone pick at Ole Miss, and <b>two fourth-quarter strip-sacks</b> in the final 5 minutes at
            Kentucky and Tennessee.
          </li>
        </ol>
      </div>

      <h3>1. Two seasons in one: the 12-game forensic log</h3>
      <p className="note">
        Every win by 15+ points; four of five losses to Power Top-14 opponents. Off/Def EPA are turnover-regressed EPA per play.
        Click any score for the full box score.
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th>Wk</th>
              <th className="l">Opponent</th>
              <th title="Opponent rank in this site's Power Model">Opp Pwr</th>
              <th className="l">Result</th>
              <th className="l" title="Quarter-by-quarter scoring: LSU vs Opponent">Quarters (LSU / Opp)</th>
              <th title="Score differential entering the 4th quarter">Thru Q3</th>
              <th title="4th-quarter scoring margin">Q4</th>
              <th title="Non-garbage scoring margin">NG</th>
              <th title="Share of regulation spent leading">Led%</th>
              <th title="LSU turnover-regressed offensive EPA/play">Off EPA</th>
              <th title="LSU turnover-regressed defensive EPA/play allowed (lower is better)">Def EPA</th>
              <th title="Sacks allowed by LSU / Sacks recorded by LSU defense">Sacks A/M</th>
              <th title="LSU turnovers committed - opponent turnovers forced">TO</th>
              <th title="LSU field goals made / attempted">FG</th>
              <th className="l" title="LSU penalties-yards">Flags</th>
            </tr>
          </thead>
          <tbody>
            {d.games.map((g) => (
              <tr key={g.game_id} className={g.result === 'L' ? 'pm-loss-row' : undefined}>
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
                <td className="l muted">{fmtLines(g.lsu_lines)} / {fmtLines(g.opp_lines)}</td>
                <td className={g.q3_diff > 0 ? 'win' : g.q3_diff < 0 ? 'loss' : 'muted'}>{signed(g.q3_diff, 0)}</td>
                <td className={g.q4_diff > 0 ? 'win' : g.q4_diff < 0 ? 'loss' : 'muted'}><b>{signed(g.q4_diff, 0)}</b></td>
                <td>{signed(g.ng_margin, 0)}</td>
                <td>{Math.round(g.led_pct * 100)}%</td>
                <td>{signed(g.off_epa, 2)}</td>
                <td>{signed(g.def_epa, 2)}</td>
                <td className={g.sacks_allowed >= 3 ? 'loss' : undefined}>{g.sacks_allowed} / {g.sacks_made}</td>
                <td className={g.lsu_to > g.opp_to ? 'loss' : g.lsu_to < g.opp_to ? 'win' : 'muted'}>{g.lsu_to}–{g.opp_to}</td>
                <td className={g.fg_m < g.fg_a ? 'loss' : undefined}>{g.fg_m}/{g.fg_a}</td>
                <td className={`l ${g.pen_n >= 10 ? 'loss' : ''}`}>{g.pen_str}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <WhoPlayed teamId={d.team_id} title="Who played, game by game" />

      <h3>2. What broke in the 5 losses (7 wins vs. 5 losses)</h3>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Category</th>
              <th>7 Wins</th>
              <th>5 Losses</th>
              <th className="l">Takeaway</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="l">Average final margin / Q4 margin</td>
              <td className="win">{signed(w.avg_margin, 1)} ({signed(w.avg_q4_diff, 1)} Q4)</td>
              <td className="loss">{signed(l.avg_margin, 1)} ({signed(l.avg_q4_diff, 1)} Q4)</td>
              <td className="l muted">Outscored 0–37 in Q4 across Alabama, Texas, and Tennessee</td>
            </tr>
            <tr>
              <td className="l">Sacks allowed / TFLs allowed per game</td>
              <td>{w.sacks_allowed_pg} / {w.tfl_allowed_pg}</td>
              <td className="loss"><b>{l.sacks_allowed_pg} / {l.tfl_allowed_pg}</b></td>
              <td className="l muted">20 sacks allowed in 5 losses (vs 10 in 7 wins)</td>
            </tr>
            <tr>
              <td className="l">LSU defense sacks / TFLs made per game</td>
              <td className="win">{w.sacks_made_pg} / {w.tfl_made_pg}</td>
              <td className="loss">{l.sacks_made_pg} / {l.tfl_made_pg}</td>
              <td className="l muted">Own #2 Havoc pass rush vanished vs Ole Miss (2/3), Kentucky (1/3), Alabama (2/3)</td>
            </tr>
            <tr>
              <td className="l">Run success% / Stuff% / Explosive run%</td>
              <td>{pct(w.run_succ)}% · {pct(w.stuff_pct)}% · {pct(w.expl_run_pct)}%</td>
              <td className="loss">{pct(l.run_succ)}% · {pct(l.stuff_pct)}% · {pct(l.expl_run_pct)}%</td>
              <td className="l muted">Line yards dropped from {fixed(w.line_ypc, 2)} to {fixed(l.line_ypc, 2)} YPC</td>
            </tr>
            <tr>
              <td className="l">Pass success% / Pass EPA per play</td>
              <td>{pct(w.pass_succ)}% · {signed(w.pass_epa, 2)}</td>
              <td className="loss">{pct(l.pass_succ)}% · {signed(l.pass_epa, 2)}</td>
              <td className="l muted">Neutral pass rate rose from {pct(w.neut_pass_pct)}% to {pct(l.neut_pass_pct)}%</td>
            </tr>
            <tr>
              <td className="l">Deep shots (20+ yds) / At-or-behind LOS EPA</td>
              <td>{w.deep_att} att ({pct(w.deep_share)}%) · LOS {signed(w.los_epa, 2)}</td>
              <td className="loss">{l.deep_att} att ({pct(l.deep_share)}%) · LOS {signed(l.los_epa, 2)}</td>
              <td className="l muted">42 throws at/behind LOS in losses went nowhere (−0.21 EPA/att)</td>
            </tr>
            <tr>
              <td className="l">3rd down / 4th down (total 4th-down EPA)</td>
              <td>{pct(w.d3_conv)}% · {w.d4_conv_str} ({signed(w.d4_epa, 1)})</td>
              <td className="loss">{pct(l.d3_conv)}% · {l.d4_conv_str} ({signed(l.d4_epa, 1)})</td>
              <td className="l muted">0-for-4 vs Alabama (−17.24 EPA) and 0-for-2 at Tennessee (−5.94 EPA)</td>
            </tr>
            <tr>
              <td className="l">Turnovers committed (net margin)</td>
              <td>{w.lsu_to_tot} ({signed(w.to_margin, 0)})</td>
              <td className="loss"><b>{l.lsu_to_tot} ({signed(l.to_margin, 0)})</b></td>
              <td className="l muted">11 giveaways in 5 losses — 2 end-zone INTs vs Texas, 3 fumbles at Tenn</td>
            </tr>
            <tr>
              <td className="l">Penalties per game / Field goals</td>
              <td>{w.pen_n_pg} for {w.pen_y_pg} yds · FG {w.fg_str}</td>
              <td className="loss">{l.pen_n_pg} for {l.pen_y_pg} yds · FG {l.fg_str}</td>
              <td className="l muted">11–93 vs Texas, 16–98 at Tennessee; missed 38-yd FG in 1-pt Texas loss</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h3>3. The horizontal trap: passing by air-yard depth</h3>
      <p className="note">
        LSU ranked <b>#127 out of 138 FBS teams</b> in 20+ yard throw rate (9.9%). Against inferior opponents, quick screens
        and shallow throws moved the sticks; against fast SEC defenses, everything at the line of scrimmage died on contact.
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr className="grp">
              <th className="blank" />
              <th className="g" colSpan={5}>7 Wins</th>
              <th className="g" colSpan={5}>5 Losses</th>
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

      <h3>4. Coaching &amp; play-calling audit (LSU vs. FBS)</h3>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Signal</th>
              <th>LSU</th>
              <th>FBS median</th>
              <th>Rank</th>
              <th className="l">Diagnosis</th>
            </tr>
          </thead>
          <tbody>
            {d.coaching_audit.map((r) => (
              <tr key={r.key}>
                <td className="l">{r.label}</td>
                <td><b>{pct(r.value)}%</b></td>
                <td className="muted">{pct(r.fbs_median)}%</td>
                <td>#{r.rank}/138</td>
                <td className="l muted">{r.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>5. Crime-scene dossiers: the exact plays that decided all 5 losses</h3>
      <p className="note">
        Every turning-point play below is written by hand, then checked against ESPN’s play-by-play each time this page
        is built (scores, down and distance, yard lines, names, yardage).
      </p>

      {losses.map((g, idx) => (
        <section key={g.game_id} className="pm-dossier">
          <h4>
            Loss #{idx + 1} · Week {g.week} ({fmtDate(g.date)}):{' '}
            <Link to={`/cfb/game/${g.game_id}`}>
              LSU {g.pf}, {SITE_TAG[g.site] === '@' ? 'at ' : ''}{g.opp} {g.pa}{g.overtime ? ' (OT)' : ''}
            </Link>
            {g.opp_power_rank && <span className="muted" style={{ fontWeight: 'normal' }}> · Opp Power #{g.opp_power_rank}</span>}
          </h4>
          <p className="pm-dossier-head"><b>{g.dossier.headline}</b></p>
          <p className="note">{g.dossier.verdict}</p>
          <div className="pm-dossier-meta">
            <span>Quarters: <b>{fmtLines(g.lsu_lines)}</b> vs {fmtLines(g.opp_lines)}</span>
            <span>Thru Q3: <b>{signed(g.q3_diff, 0)}</b> · Q4: <b className={g.q4_diff < 0 ? 'loss' : ''}>{signed(g.q4_diff, 0)}</b></span>
            <span>EPA: Off <b>{signed(g.off_epa, 2)}</b> / Def <b>{signed(g.def_epa, 2)}</b></span>
            <span>Sacks allowed: <b>{g.sacks_allowed}</b> · TOs: <b>{g.lsu_to}–{g.opp_to}</b> · Flags: <b>{g.pen_str}</b> · FG: <b>{g.fg_m}/{g.fg_a}</b></span>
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
                {g.dossier.moments.map((m, mi) => {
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
      ))}

      <h3>6. Why the models still love LSU — and what it teaches us</h3>
      <div className="prose">
        <p>
          Both our <Link to="/cfb/model">Power Model (#{s.power_rank})</Link>, our{' '}
          <Link to="/cfb/model/fun">Eye Test / Fun Model (#{s.eye_rank})</Link>, and ESPN’s independent FPI (#{s.fpi_rank})
          all look at the exact same 12 games and reach the same conclusion: <b>LSU played like a borderline playoff team
          that repeatedly shot itself in the foot in the final 10 minutes.</b>
        </p>
        <p>
          Weighting 60 minutes of opponent-adjusted play-by-play is mathematically the right
          way to predict <i>future</i> games — across 2026 Weeks 4–13, that approach cut MAE by 0.80 points over raw
          SRS. But LSU’s 2026 season is the ultimate reminder of the gap between <b>“who is better over 100 snaps”</b> and{' '}
          <b>“who survives a 12-game SEC schedule”</b>: an elite defense and top-20 passing efficiency can still go 7–5 when
          sacks pile up and the run game stalls against real SEC fronts, there is no vertical passing threat to bail you out, and penalties,
          4th-down misfires, and red-zone interceptions arrive in the fourth quarter.
        </p>
        <p className="note">
          Explore more: <TeamLink id={d.team_id}>LSU team page</TeamLink> ·{' '}
          <Link to="/cfb/florida/postmortum">2026 Florida post-mortem</Link> ·{' '}
          <Link to="/cfb/indiana/postmortum">2026 Indiana post-mortem</Link> ·{' '}
          <Link to="/cfb/model">Power Model ratings</Link> ·{' '}
          <Link to="/cfb/model/fun">Eye Test / Fun Model</Link> ·{' '}
          <Link to="/cfb/matchups">Head-to-head matchup builder</Link>
        </p>
      </div>
    </article>
  );
}
