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

const FG_TAG = {
  to: ['BLOCKED', 'pm-tag-bad'],
  bad: ['MISSED', 'pm-tag-warn'],
  good: ['60-YD MIRACLE', 'pm-tag-good'],
};

function fmtLines(lines) {
  if (!lines?.length) return '';
  const reg = lines.slice(0, 4).join('-');
  return lines.length > 4 ? `${reg} (${lines.slice(4).join('/')} OT)` : reg;
}

function fmtAuditVal(r, val) {
  if (r.fmt === 'epa') return signed(val, 3);
  if (r.key === 'third_down_luck') return `${signed(val * 100, 1)}%`;
  return `${pct(val)}%`;
}

function DossierCard({ g, idx, prefix, dossier }) {
  return (
    <section className="pm-dossier">
      <h4>
        {prefix} #{idx + 1} · Week {g.week} ({fmtDate(g.date)}):{' '}
        <Link to={`/cfb/game/${g.game_id}`}>
          Indiana {g.pf}, {SITE_TAG[g.site] === '@' ? 'at ' : ''}{g.opp} {g.pa}{g.overtime ? ' (OT)' : ''}
        </Link>
        {g.opp_power_rank && <span className="muted" style={{ fontWeight: 'normal' }}> · Opp Power #{g.opp_power_rank}</span>}
      </h4>
      <p className="pm-dossier-head"><b>{dossier.headline}</b></p>
      <p className="note">{dossier.verdict}</p>
      <div className="pm-dossier-meta">
        <span>Quarters: <b>{fmtLines(g.iu_lines)}</b> vs {fmtLines(g.opp_lines)}</span>
        <span>Thru Q3: <b>{signed(g.q3_diff, 0)}</b> · Q4: <b className={g.q4_diff < 0 ? 'loss' : g.q4_diff > 0 ? 'win' : ''}>{signed(g.q4_diff, 0)}</b></span>
        <span>Led: <b>{Math.round(g.led_pct * 100)}%</b> · EPA: Off <b>{signed(g.off_epa, 2)}</b> / Def <b>{signed(g.def_epa, 2)}</b></span>
        <span>Sacks A/M: <b>{g.sacks_allowed}/{g.sacks_made}</b> · TOs: <b>{g.iu_to}–{g.opp_to}</b> · FG: <b className={g.fg_m < g.fg_a ? 'loss' : ''}>{g.fg_m}/{g.fg_a}</b> · Flags: <b>{g.pen_str}</b></span>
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

export default function IndianaPostmortem() {
  const { data, error } = useCfb('indiana_postmortem');

  useEffect(() => {
    document.title = '2026 Indiana Post-Mortem: Seven Points (and Four Missed Kicks) From 12-0 · CFB';
  }, []);

  if (!data) return <Status error={error} />;

  const d = data.indiana_postmortem;
  const s = d.summary;
  const w = d.splits.wins;
  const l = d.splits.losses;
  const losses = d.games.filter((g) => g.loss_dossier);
  const escapes = d.games.filter((g) => g.escape_dossier);
  const title = d.b1g_title;
  const thirdDownRank = d.coaching_audit.find((r) => r.key === 'third_down_luck')?.rank;
  const lincolnLed = Math.round((d.games.find((g) => g.opp === 'Nebraska')?.led_pct ?? 0) * 100);

  return (
    <article className="pm-article">
      <h2>2026 Indiana Post-Mortem: Seven Points (and Four Missed Kicks) From 12–0</h2>
      <p className="asof">
        Pre-championship forensic audit of <TeamLink id={d.team_id}>Indiana</TeamLink> through {fmtDate(d.games_through, true)} ·{' '}
        AP #{s.ap_rank} / CFP #{s.cfp_rank} · <Link to="/cfb/model">Power Model #{s.power_rank}</Link> ·{' '}
        <Link to="/cfb/model/fun">Eye Test #{s.eye_rank} ({s.archetype} · Avalanche #{s.avalanche_rank})</Link> · ESPN FPI #{s.fpi_rank} · Actual record <b>{s.record}</b>
      </p>

      <div className="pm-summary">
        <div>
          <b>The Paradox:</b> Unlike <Link to="/cfb/lsu/postmortum">7–5 LSU</Link> or{' '}
          <Link to="/cfb/florida/postmortum">8–4 Florida</Link>, Indiana is alive and playing for the{' '}
          <b>Big Ten Championship</b> — yet the Hoosiers are just <b className="loss">7 combined points</b> (a 4-pt loss to #{s.osu_power_rank} Ohio State
          and a 3-pt OT loss at #{s.wash_power_rank} Washington) away from being <b>12–0</b>.
        </div>
        <div>
          <b>The Smoking Gun:</b> Indiana’s quarterbacks threw <b>{s.qb_td_int} TD-to-INT</b> (with <b>ZERO interceptions in both losses</b> and{' '}
          <b>ZERO interceptions on 59 deep passes all season!</b>), yet the kicking unit went <b className="loss">{s.fg_str} FG ({pct(s.fg_pct)}%)</b> —
          including <b className="loss">{s.loss_fg_str} in the two defeats</b> (a 32-yd shank vs OSU and <b>TWO kicks blocked by the same Washington lineman</b>,
          ending on a 37-yd OT walk-off block!).
        </div>
        <div>
          <b>The Thriller Reel:</b> <b>{s.one_score}</b> in 1-score games · <b>{s.ot_record} in overtime</b> (three OT games in five weeks!) ·{' '}
          <b>#{s.def_rank}</b> Power Defense ({s.sacks_tot} sacks, {s.tfl_tot} TFL, {s.ints_forced} INT — yet only <b>{s.fums_rec} fumble recoveries</b> all year!) ·{' '}
          Next up: <Link to={`/cfb/matchups?a=${d.team_id}&b=${title.opp_id}`}><b>Big Ten Title vs #{title.opp_power_rank} {title.opp}</b></Link> (this site’s projection: Indiana {signed(title.spread, 1)}).
        </div>
      </div>

      <h3>The short verdict: what stood between Indiana and an undefeated 12–0 masterpiece?</h3>
      <div className="prose">
        <p>
          Indiana’s 2026 tape is a masterclass in vertical explosiveness paired with a top-10 defense — plus one glaring
          special-teams Achilles’ heel and two subtle situational leaks that turned blowouts into nail-biters:
        </p>
        <ol className="pm-ol">
          <li>
            <b>A 10-miss kicking &amp; protection crisis:</b> Nico Radicic (15/22) and Paddy McAteer (3/6) combined for{' '}
            <b>18-of-28 on field goals (64.3%, ST −0.361)</b> — including <b>three misses from 32 yards or closer</b> (22, 31, 32) and{' '}
            <b>three blocked kicks in four weeks</b> (one before and two after the long snapper changed). Going <b>1-for-5 on field goals</b>{' '}
            left 12 points on the grass across two games lost by a combined 7 points.
          </li>
          <li>
            <b>No behind-the-line crutch — pure vertical artillery (what makes IU terrifying):</b> Indiana threw{' '}
            <b>dead last in America (#138 of 138!)</b> in at-or-behind-the-line passes (<b>8.9%</b> — the exact anti-Florida scheme), while ranking{' '}
            <b>#3 in Pass Depth Mix (+0.064)</b>, <b>#3 in Boom (+0.106)</b>, and <b>#14 in Deep Share (19.5%)</b>. Josh Hoover (23 TD / 2 INT,
            11.7 ADOT) and backup Grant Wilson (6 TD / 1 INT, 13.4 ADOT, <b>+1.43 EPA deep!</b>) threw <b>zero deep-ball picks all year</b>.
          </li>
          <li>
            <b>The 1st-down leak (#12) &amp; 3rd-down curse (#{thirdDownRank}):</b> Indiana’s passing game was lethal on 1st &amp; 10
            (<b>56.9% success, #11 in FBS</b> vs 42.4% rushing), yet IU still ran 54.8% of the time (<b>#12 worst 1st-down leak</b>).
            Then on 3rd down, IU converted just <b>39.0% (#84)</b> despite yardage predicting <b>44.4% (#22)</b> — a brutal{' '}
            <b>−5.4% 3rd-down shortfall (#{thirdDownRank})</b> that dropped to <b>32.3%</b> against Ohio State and Washington.
          </li>
          <li>
            <b>Bizarre bounce-of-the-ball defense &amp; overtime heroics:</b> Despite producing <b>38 sacks, 96 TFLs, and 13 INTs</b>{' '}
            (Power Def <b>#7</b>), Indiana recovered only <b>2 opponent fumbles all season</b> (meanwhile losing 2 Q3 fumbles vs Ohio State!).
            Still, Tobi Osunsanmi (10.0 sacks / 16.5 TFL) and the defense closed out Nebraska, Michigan OT, and Minnesota OT on fourth down.
          </li>
        </ol>
      </div>

      <h3>1. The Post-Mortem Trilogy: Indiana (10–2) vs. Florida (8–4) vs. LSU (7–5)</h3>
      <p className="note">
        Three completely different ways to experience a 2026 power-conference season. Compare directly with{' '}
        <Link to="/cfb/florida/postmortum">Florida’s post-mortem</Link> and{' '}
        <Link to="/cfb/lsu/postmortum">LSU’s post-mortem</Link>.
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Dimension</th>
              <th>Indiana (10–2)</th>
              <th>Florida (8–4)</th>
              <th>LSU (7–5)</th>
            </tr>
          </thead>
          <tbody>
            {d.tri_comparison.map((r) => (
              <tr key={r.metric}>
                <td className="l"><b>{r.metric}</b></td>
                <td><b>{r.iu}</b></td>
                <td className="muted">{r.uf}</td>
                <td className="muted">{r.lsu}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>2. The 12-game forensic log (6 one-score games, 3 OTs, 2 losses by 7 pts)</h3>
      <p className="note">
        Red rows = the two heartbreak losses (−4 vs #{s.osu_power_rank} Ohio State, −3 OT at #{s.wash_power_rank} Washington); green rows = the three wildest
        comebacks &amp; OT escapes (Nebraska, Michigan, Minnesota). Click any score for the full box score.
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th>Wk</th>
              <th className="l">Opponent</th>
              <th title="Opponent rank in this site's Power Model">Opp Pwr</th>
              <th className="l">Result</th>
              <th className="l" title="Quarter-by-quarter scoring: Indiana vs Opponent">Quarters (IU / Opp)</th>
              <th title="Score differential entering the 4th quarter">Thru Q3</th>
              <th title="4th-quarter scoring margin">Q4</th>
              <th title="Share of regulation spent leading">Led%</th>
              <th title="Indiana turnover-regressed offensive EPA/play">Off EPA</th>
              <th title="Indiana turnover-regressed defensive EPA/play allowed (lower is better)">Def EPA</th>
              <th title="Sacks allowed / Sacks made by Indiana defense">Sacks A/M</th>
              <th title="Indiana turnovers committed - opponent turnovers forced">TO</th>
              <th title="Indiana field goals made / attempted">FG</th>
              <th className="l" title="Indiana penalties-yards">Flags</th>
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
                <td className="l muted">{fmtLines(g.iu_lines)} / {fmtLines(g.opp_lines)}</td>
                <td className={g.q3_diff > 0 ? 'win' : g.q3_diff < 0 ? 'loss' : 'muted'}>{signed(g.q3_diff, 0)}</td>
                <td className={g.q4_diff > 0 ? 'win' : g.q4_diff < 0 ? 'loss' : 'muted'}><b>{signed(g.q4_diff, 0)}</b></td>
                <td>{Math.round(g.led_pct * 100)}%</td>
                <td>{signed(g.off_epa, 2)}</td>
                <td className={g.def_epa <= -0.1 ? 'win' : g.def_epa >= 0.2 ? 'loss' : ''}>{signed(g.def_epa, 2)}</td>
                <td className={g.sacks_made >= 4 ? 'win' : undefined}>{g.sacks_allowed} / {g.sacks_made}</td>
                <td className={g.iu_to > g.opp_to ? 'loss' : g.iu_to < g.opp_to ? 'win' : 'muted'}>{g.iu_to}–{g.opp_to}</td>
                <td className={g.fg_m < g.fg_a ? 'loss' : undefined}><b>{g.fg_m}/{g.fg_a}</b></td>
                <td className="l">{g.pen_str}</td>
                <td className="l muted">{g.qb_line}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <WhoPlayed teamId={d.team_id} title="Who played, game by game" />

      <h3>3. The Smoking Gun: 2026 Indiana Field Goal Horror Ledger (18/28 · 64.3%)</h3>
      <p className="note">
        Every single one of Indiana’s 10 missed field goals — plus Paddy McAteer’s surreal 60-yard buzzer-beater vs
        Minnesota. Notice the pattern: three misses from 32 yards or closer, three blocked kicks in four weeks, and{' '}
        <b>1-for-5 in the two losses</b>.
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t pm-plays">
          <thead>
            <tr>
              <th>Wk</th>
              <th className="l">Game</th>
              <th className="l">Clock</th>
              <th className="l">Kicker</th>
              <th>Dist</th>
              <th className="l">Result</th>
              <th className="l">Impact</th>
            </tr>
          </thead>
          <tbody>
            {d.fg_ledger.map((k, idx) => {
              const [lbl, cls] = FG_TAG[k.kind] || ['KICK', ''];
              return (
                <tr key={idx} className={k.result.startsWith('L') ? 'pm-loss-row' : k.kind === 'good' ? 'pm-win-row' : undefined}>
                  <td>W{k.week}</td>
                  <td className="l"><b>{k.opp}</b> <span className="muted">({k.result})</span></td>
                  <td className="l muted">{k.when}</td>
                  <td className="l">{k.kicker}</td>
                  <td><b>{k.dist} yds</b></td>
                  <td className="l"><span className={`pm-tag ${cls}`}>{lbl}</span> <span className="muted">{k.outcome}</span></td>
                  <td className="l pm-wrap">{k.impact}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3>4. The QB room &amp; star cast: why Indiana’s offense has ZERO drop-off</h3>
      <p className="note">
        Both Josh Hoover and backup Grant Wilson posted ~+0.39 EPA/att with ADOTs over 11.7 yards — and combined for{' '}
        <b>29 touchdowns against just 3 interceptions</b>.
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
              <th className="l">2026 role</th>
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
                <td className="win"><b>{q.td}/{q.ints}</b></td>
                <td className="win">{pct(q.int_rate)}%</td>
                <td className="win"><b>{signed(q.epa_att, 3)}</b></td>
                <td><b>{fixed(q.adot, 1)}</b></td>
                <td className="loss">{pct(q.los_share)}% ({signed(q.los_epa, 2)})</td>
                <td className="win">{pct(q.deep_share)}% ({pct(q.deep_cmp_pct)}% / {signed(q.deep_epa, 2)})</td>
                <td className="l muted">{q.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="cfb-scroll" style={{ marginTop: '10px' }}>
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Playmaker</th>
              <th className="l">Role</th>
              <th className="l">2026 Production</th>
              <th className="l">Signature moments</th>
            </tr>
          </thead>
          <tbody>
            {d.stars.map((st) => (
              <tr key={st.name}>
                <td className="l">
                  {st.athlete_id ? <Link to={`/cfb/player/${st.athlete_id}`}><b>{st.name}</b></Link> : <b>{st.name}</b>}
                </td>
                <td className="l muted">{st.role}</td>
                <td className="l"><b>{st.stat}</b></td>
                <td className="l muted">{st.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>5. What flipped in the two losses (10 wins vs. 2 losses)</h3>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l">Category</th>
              <th>10 Wins</th>
              <th>2 Losses</th>
              <th className="l">Diagnosis</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="l">Points for / against (avg margin)</td>
              <td className="win">{fixed(w.ppg, 1)}–{fixed(w.papg, 1)} ({signed(w.avg_margin, 1)})</td>
              <td className="loss">{fixed(l.ppg, 1)}–{fixed(l.papg, 1)} ({signed(l.avg_margin, 1)})</td>
              <td className="l muted">Combined margin across both defeats was just −7 points</td>
            </tr>
            <tr>
              <td className="l">Field goal kicking</td>
              <td>{w.fg_str} ({pct(w.fg_pct)}%)</td>
              <td className="loss"><b>{l.fg_str} ({pct(l.fg_pct)}%)</b></td>
              <td className="l muted">Missed 32 &amp; 55 vs OSU; had 46 &amp; 37-yd OT kicks blocked at Washington</td>
            </tr>
            <tr>
              <td className="l">3rd down / 4th down (total 4th-down EPA)</td>
              <td>{pct(w.d3_conv)}% · {w.d4_conv_str} ({signed(w.d4_epa, 1)})</td>
              <td className="loss"><b>{pct(l.d3_conv)}%</b> · {l.d4_conv_str} ({signed(l.d4_epa, 1)})</td>
              <td className="l muted">3rd-down stalls forced IU to settle for field goals — its single worst unit</td>
            </tr>
            <tr>
              <td className="l">Run success% / Stuff% / Explosive run%</td>
              <td className="win">{pct(w.run_succ)}% · {pct(w.stuff_pct)}% · {pct(w.expl_run_pct)}%</td>
              <td className="loss">{pct(l.run_succ)}% · {pct(l.stuff_pct)}% · {pct(l.expl_run_pct)}%</td>
              <td className="l muted">Run success fell nearly 10 points in the two losses</td>
            </tr>
            <tr>
              <td className="l">Pass success% / Pass EPA / Deep 20+ EPA</td>
              <td className="win">{pct(w.pass_succ)}% · {signed(w.pass_epa, 2)} · Deep {signed(w.deep_epa, 2)}</td>
              <td className="loss">{pct(l.pass_succ)}% · {signed(l.pass_epa, 2)} · Deep {signed(l.deep_epa, 2)}</td>
              <td className="l muted">Still zero INTs in losses, but short/intermediate completion rate dipped</td>
            </tr>
            <tr>
              <td className="l">Turnovers committed (net) / Sacks made</td>
              <td>{w.iu_to_tot} ({signed(w.to_margin, 0)}) · {w.sacks_made_pg}/g</td>
              <td>{l.iu_to_tot} ({signed(l.to_margin, 0)}) · <b>{l.sacks_made_pg}/g</b></td>
              <td className="l muted">IU actually WON turnover margin (+1) and had 4 sacks/g in its two losses!</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h3>6. Vertical-first DNA: passing depth &amp; coaching audit</h3>
      <p className="note">
        Dead last in FBS (#138 of 138) in at-or-behind-the-line throws — and <b>zero interceptions on 59 deep passes</b>{' '}
        all season! When Indiana did throw at or behind the line, those passes went for −0.50 EPA/att, so Curt Cignetti largely cut them out.
      </p>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr className="grp">
              <th className="blank" />
              <th className="g" colSpan={5}>10 Wins</th>
              <th className="g" colSpan={5}>2 Losses</th>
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
                <td className={r.w_epa < 0 ? 'loss' : 'win'}>{signed(r.w_epa, 2)}</td>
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
              <th>Indiana</th>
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

      <h3>7. Crime-scene dossiers — Part A: the 2 heartbreak losses (−7 pts combined)</h3>
      <p className="note">
        Every turning-point play below is written by hand, then checked against ESPN’s play-by-play each time this page
        is built (scores, down and distance, yard lines, names, yardage).
      </p>
      {losses.map((g, idx) => (
        <DossierCard key={g.game_id} g={g} idx={idx} prefix="Loss" dossier={g.loss_dossier} />
      ))}

      <h3>8. Thriller dossiers — Part B: the 3 wild escapes that saved the season</h3>
      <p className="note">
        From leading for just {lincolnLed}% of the night in Lincoln, to surviving a 13–6 Big House rock fight in OT, to dueling 60-yard
        field goals in the final 19 seconds against Minnesota.
      </p>
      {escapes.map((g, idx) => (
        <DossierCard key={g.game_id} g={g} idx={idx} prefix="Thriller" dossier={g.escape_dossier} />
      ))}

      <h3>9. What happens next: Big Ten Championship scouting report (vs. #{title.opp_power_rank} {title.opp})</h3>
      <div className="pm-summary">
        <div>
          <b>{fmtDate(title.date, true)} · {title.venue}:</b>{' '}
          <TeamLink id={d.team_id}><b>Indiana (10–2)</b></TeamLink> vs.{' '}
          <TeamLink id={title.opp_id}><b>{title.opp} ({title.opp_record})</b></TeamLink> —{' '}
          Power Model: <b className="proj">Indiana {signed(title.spread, 1)}</b> (margin +{fixed(title.margin, 1)}, win prob{' '}
          <b>{(title.win_prob * 100).toFixed(1)}%</b>) ·{' '}
          <Link to={`/cfb/matchups?a=${d.team_id}&b=${title.opp_id}`}>Open full situational matchup →</Link>
        </div>
        <div>
          <b>Matchup clash:</b> Indiana Off <b>#{s.off_rank}</b> / Def <b>#{s.def_rank}</b> (Eye #{s.eye_rank} {s.archetype}) vs.{' '}
          {title.opp} Off <b>#{title.opp_off_rank}</b> / Def <b>#{title.opp_def_rank}</b> (Eye #{title.opp_eye_rank} {title.opp_archetype}, QB {title.opp_qb}).
        </div>
      </div>
      <div className="prose">
        <ol className="pm-ol">
          {title.keys.map((k, idx) => <li key={idx}>{k}</li>)}
        </ol>
        <p className="note">
          Explore more: <TeamLink id={d.team_id}>Indiana team page</TeamLink> ·{' '}
          <Link to={`/cfb/matchups?a=${d.team_id}&b=${title.opp_id}`}>Indiana vs. UCLA Big Ten Title matchup</Link> ·{' '}
          <Link to="/cfb/florida/postmortum">2026 Florida post-mortem</Link> ·{' '}
          <Link to="/cfb/lsu/postmortum">2026 LSU post-mortem</Link> ·{' '}
          <Link to="/cfb/model/fun">Eye Test / Fun Model</Link>
        </p>
      </div>
    </article>
  );
}
