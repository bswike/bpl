import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { fixed, fmtDate, pct, signed, useCfb } from './data';
import { Status } from './ui';
import { GUIDE, ROLE_HEAD, SITE_MARK, costLabel, costIsClear, flagDetail, flagOut, gameLabel, quarter, starterOf } from './whoPlayedText';

function PlayerLink({ id, name }) {
  return <Link to={`/cfb/player/${id}`} className="pname">{name}</Link>;
}

/** The absences of an established starter and the quarterback changes inside a game, oldest first. */
function Flags({ flags, games, fit }) {
  const byId = new Map(games.map((g) => [g.game_id, g]));
  const head = [
    ['Game', 'The first game of the absence', true],
    ['Player', null, true],
    ['Out', 'Games missed in a row from this one; + = not back yet; left = replaced during the game', false],
    ['Typical cost', `Average result against this site's projection in the first game without a starter like this, ${fit.fitted_on[0]}-${fit.fitted_on[1]}, with one standard error. An average over many teams, not a figure for this player, and not a betting line.`, false],
    ['Result', null, false],
    ['vs Proj', `This team's final margin minus this site's projection for that game. Any one game lands about ${Math.round(fit.miss_sd)} points off on its own.`, false],
    ['Detail', 'From the box scores and the play-by-play, which never say why: injury, benching and suspension look alike', true],
  ];
  return (
    <div className="cfb-scroll">
      <table className="cfb-t wp-flags">
        <thead>
          <tr>
            {head.map(([h, title, left]) => <th key={h} className={left ? 'l' : undefined} title={title || undefined}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {flags.map((f) => {
            const g = byId.get(f.game_id);
            const clear = f.cost && costIsClear(f.cost);
            return (
              <tr key={`${f.game_id}-${f.id}-${f.kind}`}>
                <td className="l"><Link to={`/cfb/game/${g.game_id}`}>{gameLabel(g)}</Link></td>
                <td className="l"><PlayerLink id={f.id} name={f.name} /> <span className="muted">{f.pos}</span></td>
                <td>{flagOut(f)}</td>
                <td className={f.cost && !clear ? 'muted' : undefined} title={f.cost ? `${f.cost.games} such team-games${clear ? '' : '; too close to zero to call'}` : 'No cost is given for a change inside a game'}>
                  {f.cost ? costLabel(f.cost) : ''}
                </td>
                <td className={g.result === 'W' ? 'win' : 'loss'}>{g.result} {g.pf}-{g.pa}</td>
                <td>{signed(g.vs_proj)}</td>
                <td className="l">{flagDetail(f)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** One row per regular, one column per game: the number he put in his role's column, or that he had no line. */
function Grid({ games, players }) {
  const span = games.length + 1;
  const starters = games.map(starterOf);
  const section = (label) => (
    <tr className="secrow"><td className="l" colSpan={span}><span>{label}</span></td></tr>
  );
  const statRow = (label, title, cell) => (
    <tr>
      <td className="l st" style={{ left: 0 }} title={title}>{label}</td>
      {games.map((g) => <td key={g.game_id}>{cell(g)}</td>)}
    </tr>
  );
  return (
    <div className="cfb-scroll">
      <table className="cfb-t wp-grid">
        <thead>
          <tr>
            <th className="l st" style={{ left: 0 }} />
            {games.map((g) => (
              <th key={g.game_id} title={`${g.week === 'P' ? 'Postseason' : `Week ${g.week}`} · ${g.opp}${g.opp_fbs ? '' : ' (FCS)'}`}>
                {fmtDate(g.date)}{'\n'}{SITE_MARK[g.site]} {g.opp_abbr}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {section('Game')}
          <tr>
            <td className="l st" style={{ left: 0 }}>Result</td>
            {games.map((g) => (
              <td key={g.game_id} className={g.result === 'W' ? 'win' : 'loss'}>
                <Link to={`/cfb/game/${g.game_id}`} className="score" title="Box score">{g.result} {g.pf}-{g.pa}</Link>
              </td>
            ))}
          </tr>
          {statRow('vs Proj', GUIDE.vsProj, (g) => signed(g.vs_proj))}
          {section('Offense')}
          {statRow('Pass rate', GUIDE.passRate, (g) => pct(g.pass_rate))}
          {statRow('Success rate', GUIDE.succ, (g) => pct(g.succ))}
          {statRow('Yards/play', GUIDE.ypp, (g) => fixed(g.ypp, 1))}
          {ROLE_HEAD.map(([role, label]) => {
            const rows = players.filter((p) => p.role === role);
            if (!rows.length) return null;
            return (
              <Fragment key={role}>
                {section(label)}
                {rows.map((p) => (
                  <tr key={p.id}>
                    <td className="l st" style={{ left: 0 }}><PlayerLink id={p.id} name={p.name} /></td>
                    {p.cells.map((c, i) => {
                      const g = games[i];
                      if (c == null) {
                        return p.flagged.includes(i)
                          ? <td key={g.game_id} className="wp-out" title="An established starter with no line in this game">out</td>
                          : <td key={g.game_id} className="muted" title="No box-score line">·</td>;
                      }
                      const q = role === 'QB' ? g.qbs.find((x) => x.id === p.id) : null;
                      const started = q != null && starters[i] === p.id;
                      return (
                        <td key={g.game_id} className={started ? 'wp-start' : undefined}
                          title={q ? `Dropbacks ${q.from}-${q.to} of ${q.of}, ${quarter(q.q1)}${q.q2 !== q.q1 ? `-${quarter(q.q2)}` : ''}${started ? ' · took the first one' : ''}` : undefined}>
                          {c}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Who played for one team this season: the starters it went without, then its regulars game by game.
 * Data: avail/<team id>.json, from cfb/pipeline/availability.py.
 */
export default function WhoPlayed({ teamId, title = 'Who played' }) {
  const name = `avail/${teamId}`;
  const { data, error } = useCfb(name);
  const d = data?.[name];
  return (
    <section className="wp">
      <h3>{title}</h3>
      {!d ? <Status error={error} /> : (
        <>
          <p className="note">
            Through {fmtDate(d.games_through)}, from box scores and the play-by-play. They show who played, never why someone did not.
          </p>
          {d.flags.length > 0 ? (
            <>
              <Flags flags={d.flags} games={d.games} fit={d.fit} />
              <p className="note">
                <b>Out</b> = games missed in a row; + = not back yet; left = replaced during the game. <b>Typical cost</b> = the
                average result against this site’s projection in the first game without such a starter, {d.fit.fitted_on[0]}–{d.fit.fitted_on[1]},
                ± one standard error (grey = too close to zero to call). It is an average over many teams, not this player’s value and
                not a betting line; any one game lands about {Math.round(d.fit.miss_sd)} points off its projection on its own.
              </p>
            </>
          ) : (
            <p className="note">No game without an established quarterback, lead runner or lead receiver.</p>
          )}
          <Grid games={d.games} players={d.players} />
          <p className="note">
            Number = pass attempts, carries, catches or tackles; <b>bold</b> = took the game’s first dropback; 0 = on the field, nothing in
            that column; a dot = no box-score line (did not play, or a defender without a tackle);{' '}
            <span className="wp-out wp-key">out</span> = an established starter with no line. Offensive linemen never appear.
          </p>
          <details className="col-guide">
            <summary>Row guide</summary>
            <dl>
              {GUIDE.rows.map(([k, v]) => (
                <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
              ))}
            </dl>
          </details>
        </>
      )}
    </section>
  );
}
