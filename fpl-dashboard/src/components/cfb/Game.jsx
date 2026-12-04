import { useEffect } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { BOX_SHARDS, CURRENT_SEASON, PLAYER_CATS, fmtDate, isValidId, rec, teamHref, useCfb } from './data';
import MatchupModel from './MatchupModel';
import { Matchup } from './Profile';
import { FcsName, Status, TeamLink, ViewLinks } from './ui';

// A game page. A played game shows its box score, and for a current-season game between two FBS teams a second view
// sets the teams' season numbers against each other. A game still to be played has only that matchup view.

const VIEWS = [['box', 'Box score'], ['matchup', 'Season matchup']];

function TeamName({ side, season }) {
  return side.fbs ? <Link to={teamHref(side.id, season)}>{side.name}</Link> : <FcsName id={side.id} name={side.name} />;
}

function PlayerTable({ title, cols, rows, season }) {
  return (
    <div className="cfb-scroll">
      <table className="cfb-t box-p">
        <thead>
          <tr>
            <th className="l">{title}</th>
            {cols.map((c) => <th key={c}>{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((r, i) => (
              <tr key={i}>
                <td className="l">{r[1] ? <Link to={`/cfb/player/${r[1]}?season=${season}`}>{r[0]}</Link> : r[0]}</td>
                {r.slice(2).map((v, j) => <td key={j}>{v}</td>)}
              </tr>
            ))
          ) : (
            <tr><td className="l muted" colSpan={cols.length + 1}>None</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Records and rankings of the two teams side by side, then the Power Model & strips. a, b: rows of teams.json. */
export function SeasonMatchup({ a, b, teams, meta, defaultSite = 'neutral' }) {
  const rows = [
    ['Record', (t) => `${rec(t.wins, t.losses)}${t.conf_w != null ? ` (${t.conf_w}-${t.conf_l} ${t.conference})` : ` (${t.conference})`}`],
    [`AP, ${fmtDate(meta.ap_poll.released)}`, (t) => (t.ap_rank ? `#${t.ap_rank}` : t.ap_status || 'Unranked')],
    [`CFP, ${fmtDate(meta.cfp.released)}`, (t) => (t.cfp_rank ? `#${t.cfp_rank}` : 'Unranked')],
    ['Model* (Colley/SRS)', (t) => `#${t.model_rank}`],
    ['247 talent (preseason)', (t) => `#${t.talent_rank}`],
  ];
  return (
    <>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            <tr>
              <th className="l" />
              <th><TeamLink id={a.team_id}>{a.team}</TeamLink></th>
              <th><TeamLink id={b.team_id}>{b.team}</TeamLink></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, show]) => (
              <tr key={label}>
                <td className="l">{label}</td>
                <td>{show(a)}</td>
                <td>{show(b)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <MatchupModel key={`${a.team_id}-${b.team_id}-${defaultSite}`} a={a} b={b} defaultSite={defaultSite} />
      <Matchup a={a} b={b} teams={teams} />
    </>
  );
}

/** A game not yet played: who, when, the model's spread, then the matchup. rows: its rows in upcoming.json. */
function Upcoming({ rows, teams, meta }) {
  const g = rows[0];
  const byId = new Map(teams.map((t) => [t.team_id, t]));
  const mine = byId.get(g.team_id);
  const opp = g.opp_id == null ? null : byId.get(g.opp_id);
  const oppName = opp ? opp.team : g.opp;
  // the visitor is listed first, as on the box scores
  const [first, second] = g.site === 'Home' ? [oppName, mine.team] : [mine.team, oppName];
  const spread = g.proj_spread == null ? null
    : g.proj_spread === 0 ? 'pick’em'
      : g.proj_spread < 0 ? `${mine.team} ${g.proj_spread}` : `${oppName} ${-g.proj_spread}`;

  useEffect(() => { document.title = `${first} ${g.site === 'Neutral' ? 'vs' : '@'} ${second} · CFB`; }, [first, second, g.site]);

  return (
    <>
      <h2 className="box-head">{first}{g.site === 'Neutral' ? ' vs ' : ' @ '}{second}</h2>
      <p className="muted">
        {fmtDate(g.date, true)}
        {g.note ? ` · ${g.note}` : ''}
        {g.venue ? ` · ${g.venue}` : ''}
        {g.site === 'Neutral' ? ' · neutral site' : ''}
        {' · not yet played'}
      </p>
      {spread && <p>Colley/SRS baseline: <span className="proj">{spread}</span> <span className="muted">(the Power Model projection is below; neither is a betting line)</span></p>}
      {opp ? (
        <SeasonMatchup
          a={g.site === 'Home' ? opp : mine}
          b={g.site === 'Home' ? mine : opp}
          teams={teams}
          meta={meta}
          defaultSite={g.site === 'Neutral' ? 'neutral' : 'homeB'}
        />
      ) : (
        <p className="note">
          {g.opp_id == null ? 'The opponent is not set yet, so there is no matchup to show.' : `${g.opp} is an FCS team, so there are no season numbers to set against it.`}{' '}
          <TeamLink id={mine.team_id}>{mine.team}’s page</TeamLink> has that team’s numbers.
        </p>
      )}
    </>
  );
}

export default function Game() {
  const { gameId } = useParams();
  const [params] = useSearchParams();
  const id = Number(gameId);
  const valid = isValidId(id);
  const key = valid ? `box/${id % BOX_SHARDS}` : null;
  const box = useCfb(key);
  const season = useCfb(valid ? 'teams' : null, valid ? 'upcoming' : null, valid ? 'meta' : null);
  const b = valid ? box.data?.[key]?.[String(id)] : null;

  useEffect(() => {
    if (b) document.title = `${b.away.name} ${b.away.score}, ${b.home.name} ${b.home.score} · CFB`;
  }, [b]);

  if (!valid) return <p>No box score for game {gameId}. <Link to="/cfb">Back to ratings</Link></p>;

  // no box score: a game still to be played, if the schedule has it
  if (!b && (box.data || box.error)) {
    if (!season.data && !season.error) return <Status />;
    const rows = season.data?.upcoming.filter((g) => g.game_id === id) ?? [];
    if (rows.length) return <Upcoming rows={rows} teams={season.data.teams} meta={season.data.meta} />;
    return <p>No box score for game {gameId}. <Link to="/cfb">Back to ratings</Link></p>;
  }
  if (!b) return <Status />;

  const { away, home } = b;
  const periods = Math.max(away.lines.length, home.lines.length);
  const label = (i) => (i < 4 ? String(i + 1) : i === 4 ? 'OT' : `${i - 3}OT`);
  const winner = away.score > home.score ? 'away' : 'home';
  // season numbers exist only for this season's FBS teams
  const teamsById = season.data && b.season === CURRENT_SEASON ? new Map(season.data.teams.map((t) => [t.team_id, t])) : null;
  const pair = teamsById && away.fbs && home.fbs ? [teamsById.get(away.id), teamsById.get(home.id)] : null;
  const canMatch = !!(pair && pair[0] && pair[1]);
  const view = canMatch && params.get('view') === 'matchup' ? 'matchup' : 'box';
  // asked for the matchup before the season tables are in: wait for them, don't flash the box score
  const waiting = params.get('view') === 'matchup' && b.season === CURRENT_SEASON && !season.data && !season.error;

  return (
    <>
      <h2 className="box-head">
        <span className={winner === 'away' ? 'win-name' : undefined}><TeamName side={away} season={b.season} /> {away.score}</span>
        {b.neutral ? ' vs ' : ' @ '}
        <span className={winner === 'home' ? 'win-name' : undefined}><TeamName side={home} season={b.season} /> {home.score}</span>
      </h2>
      <p className="muted">
        {fmtDate(b.date, true)} · {b.season_type === 'Postseason' ? `${b.season} postseason` : `${b.season} week ${b.week}`}
        {b.note ? ` · ${b.note}` : ''}
        {b.venue ? ` · ${b.venue}` : ''}
        {b.neutral ? ' · neutral site' : ''}
      </p>
      {canMatch && <ViewLinks views={VIEWS} view={view} />}

      {waiting ? <Status /> : view === 'matchup' ? (
        <>
          <p className="note">Season numbers through {fmtDate(season.data.meta.games_through)}, this game included.</p>
          <SeasonMatchup
            a={pair[0]}
            b={pair[1]}
            teams={season.data.teams}
            meta={season.data.meta}
            defaultSite={b.neutral ? 'neutral' : 'homeB'}
          />
        </>
      ) : (
        <>
          {periods > 0 && (
            <div className="cfb-scroll">
              <table className="cfb-t">
                <thead>
                  <tr>
                    <th className="l">Team</th>
                    {Array.from({ length: periods }, (_, i) => <th key={i}>{label(i)}</th>)}
                    <th>T</th>
                  </tr>
                </thead>
                <tbody>
                  {[away, home].map((s) => (
                    <tr key={s.id}>
                      <td className="l">{s.name}</td>
                      {Array.from({ length: periods }, (_, i) => <td key={i}>{s.lines[i] ?? ''}</td>)}
                      <td><b>{s.score}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3>Team stats</h3>
          <div className="cfb-scroll">
            <table className="cfb-t">
              <thead>
                <tr>
                  <th className="l" />
                  <th>{away.name}</th>
                  <th>{home.name}</th>
                </tr>
              </thead>
              <tbody>
                {b.team_stats.map(([labelText, a, h]) => (
                  <tr key={labelText}>
                    <td className="l">{labelText}</td>
                    <td>{a}</td>
                    <td>{h}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3>Player stats</h3>
          {PLAYER_CATS.filter(([k]) => b.players[k]).map(([k, title]) => {
            const p = b.players[k];
            return (
              <div key={k} className="box-cat">
                <PlayerTable title={`${away.name} ${title}`} cols={p.cols} rows={p.away} season={b.season} />
                <PlayerTable title={`${home.name} ${title}`} cols={p.cols} rows={p.home} season={b.season} />
              </div>
            );
          })}
          {!b.players.defensive && (
            <p className="note">No defensive stats for this game.</p>
          )}
        </>
      )}
    </>
  );
}
