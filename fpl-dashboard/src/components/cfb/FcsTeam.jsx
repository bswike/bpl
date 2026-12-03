import { Fragment, useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { fixed, fmtDate, pct, pollWeeks, rec, signed, useCfb } from './data';
import { Counted, Status, TeamLink } from './ui';

// The page of an FCS team that is featured on the site (cfb/pipeline/fcs_team.py; Lamar, whose head coach NIU hired).
// The site covers the FBS, so such a team is not in the ratings or ranked against anyone here. Everything on this
// page comes from ESPN's box scores and play-by-play of the team's own games, plus hand-entered facts about its coach.
// The run/pass and success tables use the FBS tables' definitions, with no EPA.

const SPOTS = [
  ['d1_10', '1st & 10'], ['d2_short', '2nd & 1-3'], ['d2_mid', '2nd & 4-6'], ['d2_long', '2nd & 7+'],
  ['d3_short', '3rd & 1-2'], ['d3_mid', '3rd & 3-6'], ['d3_long', '3rd & 7+'],
];
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
const share = (x) => (x == null ? '' : pct(x));

/** A cell with its own class (a win or a loss), for Table. */
const marked = (className, content) => ({ marked: className, content });

/**
 * A plain table. head: column names, or [name, tooltip]; rows: arrays of cells; left: the columns set flush left
 * (the first one unless told otherwise).
 */
function Table({ head, rows, left = [0] }) {
  const side = (j) => (left.includes(j) ? 'l' : undefined);
  return (
    <div className="cfb-scroll">
      <table className="cfb-t">
        <thead>
          <tr>{head.map((h, j) => (Array.isArray(h) ? <th key={j} className={side(j)} title={h[1]}>{h[0]}</th> : <th key={j} className={side(j)}>{h}</th>))}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (c?.marked
                ? <td key={j} className={[side(j), c.marked].filter(Boolean).join(' ')}>{c.content}</td>
                : <td key={j} className={side(j)}>{c}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Per-game box numbers for one side: the team's own, or what its opponents did against it. */
function boxRow(label, s) {
  const g = s.games;
  const per = (x, digits = 1) => fixed(x / g, digits);
  return [
    label, per(s.points), per(s.yards), fixed(s.yards_per_play, 2), per(s.rush_att), per(s.rush_yds), fixed(s.rush_ypc, 2),
    `${per(s.pass_cmp)}-${per(s.pass_att)}`, pct(s.pass_cmp_pct), per(s.pass_yds), fixed(s.pass_ypa, 2), fixed(s.sacks_allowed, 0),
    `${pct(s.d3_pct)}`, `${s.d4_conv}-${s.d4_att}`, s.turnovers, per(s.penalty_yds), clock(s.top_seconds / g),
  ];
}

function Coach({ coach, seasons, team }) {
  const w = seasons.reduce((a, s) => a + s.w, 0);
  const l = seasons.reduce((a, s) => a + s.l, 0);
  return (
    <>
      <h3>Head coach: {coach.name}</h3>
      <table className="kv">
        <tbody>
          <tr><th>At {team.team}</th><td>{rec(w, l)} in {seasons.length} seasons. {coach.hired}</td></tr>
          <tr><th>Next</th><td>{coach.next}</td></tr>
          {coach.honors?.length > 0 && <tr><th>Honors</th><td>{coach.honors.join(' · ')}</td></tr>}
          <tr><th>Born</th><td>{coach.born}</td></tr>
          <tr><th>Played</th><td>{coach.played}</td></tr>
        </tbody>
      </table>

      <h3>Season by season at {team.team}</h3>
      <Table
        head={['Season', 'W-L', ['Conf', 'Southland record'], 'Finish', ['PF/G', 'Points scored per game'], ['PA/G', 'Points allowed per game'],
          ['1-score', 'Record in games decided by 8 points or fewer'], 'Home', 'Away', ['vs FBS', 'Games against FBS teams'], 'Note']}
        left={[0, 9, 10]}
        rows={seasons.map((s) => [
          s.season, rec(s.w, s.l), s.conf ?? '', s.finish ?? '', fixed(s.pf / s.games), fixed(s.pa / s.games), s.one_score, s.home, s.away,
          s.vs_fbs.join('; '), <span key="n" className="muted">{s.note}</span>,
        ])}
      />

      <h3>Head coach before {team.team}</h3>
      <Table
        head={['School', 'Seasons', 'W-L', 'Note']}
        left={[0, 3]}
        rows={coach.head_coach_before.map((h) => [h.school, h.years, rec(h.w, h.l), <span key="n" className="muted">{h.note}</span>])}
      />
      <p className="note">
        Career: {coach.career.map(([years, school, role], i) => (
          <Fragment key={i}>{i > 0 && ' · '}<b>{years}</b> {school} ({role.charAt(0).toLowerCase() + role.slice(1)})</Fragment>
        ))}.
      </p>
    </>
  );
}

export default function FcsTeam() {
  const { id } = useParams();
  const key = `fcs/${Number(id)}`;
  const { data, error } = useCfb(key, 'meta', 'teams');
  const d = data?.[key];
  useEffect(() => { if (d) document.title = `${d.team.team} · CFB`; }, [d]);

  if (error) return <p>No team with id {id}. <Link to="/cfb">Back to ratings</Link></p>;
  if (!d) return <Status />;

  const { team: t, offense: o, defense: df } = d;
  const played = d.games.filter((g) => g.result);
  const next = d.games.filter((g) => !g.result);
  const fbs = data.meta.tendencies.fbs.neutral;
  const ranked = d.poll.weeks.filter((w) => w.rank != null);
  const latest = d.poll.weeks[d.poll.weeks.length - 1];
  const chk = d.checks.against_box_scores;

  const tendencyRow = (label, r, counted = true) => [
    label,
    share(r.pass_pct),
    r.pass_oe == null ? '' : signed(r.pass_oe * 100),
    ...SPOTS.map(([k]) => (counted ? <Counted key={k} n={r[`${k}_plays`]}>{share(r[`${k}_pass_pct`])}</Counted> : share(r[`${k}_pass_pct`]))),
    counted ? <Counted key="g" n={r.d4_n} what="4th downs">{share(r.d4_go_pct)}</Counted> : share(r.d4_go_pct),
    counted ? <Counted key="s" n={r.d4_short_n} what="4th downs">{share(r.d4_short_go_pct)}</Counted> : share(r.d4_short_go_pct),
    share(r.gun_share),
  ];
  const successRow = (label, r, kind) => [
    label,
    share(r[`${kind}_succ_pct`]),
    ...SPOTS.map(([k]) => <Counted key={k} n={r[`${k}_${kind}_plays`]}>{share(r[`${k}_${kind}_succ_pct`])}</Counted>),
  ];
  const drivesRow = (label, r) => [label, r.drives, share(r.td_pct), share(r.score_pct), share(r.punt_pct), share(r.giveaway_pct), share(r.three_and_out_pct), fixed(r.yards_per_drive)];
  const moreRow = (label, r, s) => [label, share(s.succ_pct), share(r.run_10_pct), share(r.run_stuff_pct), share(r.pass_20_pct), share(r.sack_pct), r.plays_20];

  return (
    <>
      <h2>{t.display_name} <span className="muted">({t.conference}, FCS)</span></h2>
      <p className="note">
        {d.why}{' '}
        {d.linked_fbs.map((x) => (
          <Fragment key={x.team_id}>See <TeamLink id={x.team_id}>{data.teams.find((y) => y.team_id === x.team_id)?.team ?? 'its page'}</TeamLink>. </Fragment>
        ))}
        {t.team} plays in the FCS, so it is not rated or ranked with the teams on this site. This page is built from ESPN’s box
        scores and play-by-play of its {played.length} games in {d.season}, through {fmtDate(d.games_through)}.
      </p>
      <table className="kv">
        <tbody>
          <tr><th>Record</th><td>{rec(t.wins, t.losses)} ({t.conf_w}-{t.conf_l} {t.conference}) <span className="muted">{d.seasons[d.seasons.length - 1].note}</span></td></tr>
          <tr><th>Points</th><td>{fixed(o.points / o.games)} scored, {fixed(df.points / df.games)} allowed per game</td></tr>
          <tr>
            <th>{d.poll.name}</th>
            <td>{latest.rank ? `#${latest.rank}` : 'Unranked'} <span className="muted">{fmtDate(latest.released)}</span></td>
          </tr>
          {ranked.length > 0 && (
            <tr>
              <th>By week</th>
              <td className="poll-trail">
                {d.poll.weeks.map((w, i) => (
                  <Fragment key={w.week}>
                    {i > 0 && <span className="muted"> → </span>}
                    <span title={w.label}><span className="muted">{pollWeeks(w.week)}</span> {w.rank ? <b>#{w.rank}</b> : <span className="muted">NR</span>}</span>
                  </Fragment>
                ))}
              </td>
            </tr>
          )}
          {next.map((g) => (
            <tr key={g.game_id}>
              <th>Next</th>
              <td>{fmtDate(g.date)} {g.site === 'Away' ? 'at' : 'vs'} {g.opp}{g.note ? `, ${g.note}` : ''}{g.venue ? ` (${g.venue})` : ''}</td>
            </tr>
          ))}
          <tr><th>Home</th><td>{d.program.stadium}</td></tr>
        </tbody>
      </table>

      <Coach coach={d.coach} seasons={d.seasons} team={t} />

      <h3>{d.season} games</h3>
      <Table
        head={['Date', 'Opponent', '', 'Result', ['Yds', 'Total yards'], ['Opp', 'Opponent’s total yards'], ['Rush', 'Rushing yards (sacks count against them)'],
          ['Pass', 'Passing yards'], ['3rd', 'Third downs converted'], ['Gave', 'Turnovers committed'], ['Took', 'Turnovers forced'], ['TOP', 'Time of possession']]}
        left={[1]}
        rows={played.map((g) => [
          fmtDate(g.date),
          <>{g.opp_is_fbs ? <TeamLink id={g.opp_id}>{g.opp}</TeamLink> : g.opp}{g.conf_game ? '' : <span className="muted" title="Not a conference game"> nc</span>}{g.note ? <span className="muted"> {g.note}</span> : ''}</>,
          g.site === 'Home' ? '' : g.site === 'Away' ? '@' : 'n',
          marked(g.result === 'W' ? 'win' : 'loss', (
            <>
              {g.result}{' '}
              {g.opp_is_fbs ? <Link className="score" to={`/cfb/game/${g.game_id}`}>{g.pf}-{g.pa}</Link> : <a className="score" href={g.espn} target="_blank" rel="noreferrer">{g.pf}-{g.pa}</a>}
            </>
          )),
          g.box.yards, g.opp_box.yards, g.box.rush_yds, g.box.pass_yds, `${g.box.d3_conv}-${g.box.d3_att}`, g.box.turnovers, g.opp_box.turnovers, clock(g.box.top_seconds),
        ])}
      />
      <p className="note">nc = not a conference game. A score opens the box score: on this site for the FBS opponent, on ESPN for the rest.</p>

      <h3>Per game</h3>
      <Table
        head={['', 'Pts', 'Yds', ['Yds/play', 'Yards per play'], ['Rush', 'Rushing attempts'], ['Rush yds', 'Rushing yards'], ['Yds/rush', 'Yards per rushing attempt'],
          ['Cmp-Att', 'Completions and pass attempts'], 'Cmp%', ['Pass yds', 'Passing yards'], ['Yds/att', 'Yards per pass attempt'],
          ['Sacks', 'Sacks allowed, season total'], ['3rd%', 'Third-down conversion rate'], ['4th', 'Fourth downs converted and tried, season total'],
          ['TO', 'Turnovers committed, season total'], ['Pen yds', 'Penalty yards'], ['TOP', 'Time of possession']]}
        rows={[boxRow(t.team, o), boxRow('Opponents', df)]}
      />
      <p className="note">
        Box-score numbers, where a sack counts as a rushing attempt and its yards come off the rushing total. Points by quarter:{' '}
        {t.team} {d.by_quarter.for.slice(0, 4).join(', ')}{d.by_quarter.for[4] ? ` (OT ${d.by_quarter.for[4]})` : ''}; opponents{' '}
        {d.by_quarter.against.slice(0, 4).join(', ')}{d.by_quarter.against[4] ? ` (OT ${d.by_quarter.against[4]})` : ''}.
      </p>

      <h3>Drives</h3>
      <Table
        head={['', 'Drives', ['TD%', 'Share of drives that ended in a touchdown'], ['Score%', 'Share that ended in a touchdown or a field goal'], 'Punt%',
          ['Gave%', 'Share that ended in an interception or a lost fumble'], ['3 & out%', 'Share that ended in a punt after three plays or fewer'], ['Yds/drive', 'Yards per drive']]}
        rows={[drivesRow(`${t.team} offense`, d.drives.offense), drivesRow('Opponents', d.drives.opponents)]}
      />
      <p className="note">Drives the clock ended (end of a half or the game) are left out.</p>

      <h3>Run/pass tendencies <span className="muted">(neutral situations)</span></h3>
      <Table
        head={['', ['Pass%', 'Share of called plays that were pass plays (attempts and sacks)'],
          ['Pass+/-', 'Pass rate above or below what FBS offenses do on the same downs and distances, in points'],
          ...SPOTS.map(([, label]) => [label, `Pass rate on ${label}`]),
          ['4th go%', 'Share of 4th downs they went for'], ['4th & 1-2 go%', 'Share of 4th downs with 1-2 to go they went for'], ['Shotgun', 'Share of plays the stat crew tagged Shotgun']]}
        rows={[tendencyRow(`${t.team} offense`, d.tendencies.neutral.offense), tendencyRow('Opponents', d.tendencies.neutral.opponents), tendencyRow('FBS average', fbs, false)]}
      />
      <p className="note">
        Same definitions as the <Link to="/cfb/tendencies">Tendencies</Link> page: quarters 1-3 with the score within 14, a scramble counts as a run. Grey = fewer than 10 plays.
        The FBS average is there for scale; {t.team}’s opponents were FCS teams in all but one game.
      </p>

      <h3>Success by down and distance</h3>
      <Table
        head={['', 'All', ...SPOTS.map(([, label]) => label)]}
        rows={[
          successRow(`${t.team} runs`, d.success.offense, 'run'), successRow(`${t.team} pass plays`, d.success.offense, 'pass'),
          successRow('Opponents’ runs', d.success.opponents, 'run'), successRow('Opponents’ pass plays', d.success.opponents, 'pass'),
        ]}
      />
      <Table
        head={['', ['Success%', 'Success rate on all runs and pass plays'], ['Runs 10+%', 'Share of runs that gained 10 or more'],
          ['Stuffed%', 'Share of runs stopped for no gain or a loss'], ['Passes 20+%', 'Share of pass attempts completed for 20 or more'],
          ['Sack%', 'Sacks as a share of pass plays'], ['20+ plays', 'Plays of 20 or more yards']]}
        rows={[moreRow(`${t.team} offense`, d.more.offense, d.success.offense), moreRow('Opponents', d.more.opponents, d.success.opponents)]}
      />
      <p className="note">
        A play succeeds with 50% of the yards to go on 1st down, 70% on 2nd, all of them on 3rd or 4th, or a touchdown, as on the{' '}
        <Link to="/cfb/downs">Down &amp; Distance</Link> page. There is no EPA for these games.
      </p>

      <h3>Players</h3>
      <Table
        head={['Passing', 'G', 'Cmp', 'Att', 'Cmp%', 'Yds', 'Yds/att', 'TD', 'Int']}
        rows={d.players.passing.map((p) => [p.name, p.g, p.cmp, p.att, pct(p.cmp / p.att), p.yds, fixed(p.yds / p.att), p.td, p.int])}
      />
      <Table
        head={['Rushing', 'G', 'Car', 'Yds', 'Yds/car', 'TD', 'Long']}
        rows={d.players.rushing.map((p) => [p.name, p.g, p.car, p.yds, fixed(p.yds / p.car), p.td, p.long])}
      />
      <Table
        head={['Receiving', 'G', 'Rec', 'Yds', 'Yds/rec', 'TD', 'Long']}
        rows={d.players.receiving.map((p) => [p.name, p.g, p.rec, p.yds, fixed(p.yds / p.rec), p.td, p.long])}
      />
      <Table
        head={['Defense', 'G', 'Tackles', 'Solo', ['TFL', 'Tackles for loss'], 'Sacks', ['PD', 'Passes defended'], 'Int']}
        rows={d.players.defense.map((p) => [p.name, p.g, p.tackles, p.solo, fixed(p.tfl), fixed(p.sacks), p.pd, p.int])}
      />
      <Table
        head={['Kicking', 'G', 'FG', 'Long', 'XP', 'Pts']}
        rows={d.players.kicking.map((p) => [p.name, p.g, `${p.fg}-${p.fga}`, p.long, `${p.xp}-${p.xpa}`, p.pts])}
      />
      <p className="note">Season totals summed from the box scores. A quarterback’s rushing line includes his sacks.</p>

      <h3>Program</h3>
      <div className="prose">
        <ul>
          {d.program.facts.map((f) => <li key={f}>{f}</li>)}
        </ul>
      </div>

      <h3>Sources and checks</h3>
      <div className="prose">
        <ul>
        {d.sources.map(([label, url]) => <li key={url}><a href={url} target="_blank" rel="noreferrer">{label}</a></li>)}
        <li>Games, box scores, play-by-play and the {d.poll.name}: ESPN.</li>
        <li>
          The plays were read from ESPN’s play-by-play ({d.checks.plays_read.toLocaleString('en-US')} snaps in {d.checks.games_with_plays} games) and checked against the box
          scores: pass attempts match exactly in {chk.pass_attempts_exact} of {chk.team_games} team-games and are within {chk.pass_attempts_largest_gap} in the rest; third-down
          attempts are within one in {chk.third_down_attempts_within_one}.
        </li>
        </ul>
      </div>
    </>
  );
}
