import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fmtDate, groupUpcomingGames, isValidId, rec, useCfb } from './data';
import { SeasonMatchup } from './Game';
import { formatModelSpread } from './powerModel';
import { Status, TeamLink } from './ui';

function SideLabel({ id, name, team, latestPoll }) {
  const rank = team ? (latestPoll === 'CFP' ? team.cfp_rank : team.ap_rank) : null;
  return (
    <>
      {rank != null && <span className="orank">{rank}</span>}
      {team ? <TeamLink id={id}>{team.team}</TeamLink> : name}
    </>
  );
}

export default function Matchups() {
  const { data, error } = useCfb('teams', 'upcoming', 'meta', 'power_model');
  const [params, setParams] = useSearchParams();
  const [copied, setCopied] = useState(false);

  const aId = Number(params.get('a'));
  const bId = Number(params.get('b'));
  const teamsById = useMemo(() => (data ? new Map(data.teams.map((t) => [t.team_id, t])) : new Map()), [data]);
  const sortedTeams = useMemo(
    () => (data ? [...data.teams].sort((x, y) => x.team.localeCompare(y.team)) : []),
    [data],
  );
  const upcomingGames = useMemo(
    () => (data ? groupUpcomingGames(data.upcoming, teamsById) : []),
    [data, teamsById],
  );
  const powerByGame = useMemo(
    () => (data?.power_model?.upcoming ? new Map(data.power_model.upcoming.map((u) => [u.game_id, u])) : new Map()),
    [data],
  );

  const teamA = isValidId(aId) ? teamsById.get(aId) : null;
  const teamB = isValidId(bId) ? teamsById.get(bId) : null;

  useEffect(() => {
    if (teamA && teamB) document.title = `${teamA.team} vs ${teamB.team} · Matchup · CFB`;
    else document.title = 'Matchups · CFB 2026 Team Metrics';
  }, [teamA, teamB]);

  if (!data) return <Status error={error} />;

  const setPair = (nextA, nextB) => {
    setParams((prev) => {
      const p = new URLSearchParams(prev);
      if (nextA) p.set('a', String(nextA)); else p.delete('a');
      if (nextB) p.set('b', String(nextB)); else p.delete('b');
      return p;
    }, { replace: true });
  };
  const swap = () => setPair(teamB?.team_id || '', teamA?.team_id || '');
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard unavailable */ }
  };

  const latestPoll = data.meta.latest_poll?.poll;
  const optionLabel = (t) => `${t.team} (${rec(t.wins, t.losses)}${t.ap_rank ? `, #${t.ap_rank}` : ''})`;

  return (
    <>
      <h2>Matchups</h2>

      <h3>Any two teams</h3>
      <p className="note">
        Pick any two FBS teams for the <Link to="/cfb/model">Power Model</Link> projection (spread, win probability
        and what the margin is made of), the situational and pass-depth tables, their common opponents, and every
        season stat and signal side by side.
      </p>
      <div className="matchup-pick">
        <label>
          Team A
          <select value={teamA ? String(teamA.team_id) : ''} onChange={(e) => setPair(e.target.value, teamB?.team_id || '')}>
            <option value="">— pick a team —</option>
            {sortedTeams.map((t) => <option key={t.team_id} value={t.team_id}>{optionLabel(t)}</option>)}
          </select>
        </label>
        <label>
          Team B
          <select value={teamB ? String(teamB.team_id) : ''} onChange={(e) => setPair(teamA?.team_id || '', e.target.value)}>
            <option value="">— pick a team —</option>
            {sortedTeams.map((t) => <option key={t.team_id} value={t.team_id}>{optionLabel(t)}</option>)}
          </select>
        </label>
        {(teamA || teamB) && (
          <div className="matchup-actions">
            {teamA && teamB && <button type="button" className="linkbtn" onClick={swap}>Swap</button>}
            {teamA && teamB && (
              <>
                {' · '}
                <button type="button" className="linkbtn" onClick={copyLink}>{copied ? 'Link copied' : 'Copy link'}</button>
              </>
            )}
            {' · '}
            <button type="button" className="linkbtn" onClick={() => setPair('', '')}>Clear</button>
          </div>
        )}
      </div>

      {teamA && teamB && teamA.team_id === teamB.team_id && (
        <p className="note">Pick two different teams to compare a matchup.</p>
      )}
      {teamA && teamB && teamA.team_id !== teamB.team_id && (
        <SeasonMatchup a={teamA} b={teamB} teams={data.teams} meta={data.meta} />
      )}

      <h3>Upcoming schedule</h3>
      {upcomingGames.length === 0 ? (
        <p className="muted">No upcoming games on the schedule right now.</p>
      ) : (
        <>
          <div className="cfb-scroll">
            <table className="cfb-t">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="l">Game</th>
                  <th className="l">Matchup</th>
                  <th className="l">Venue</th>
                  <th title="This site’s projected spread from the Power Model. Not a betting line.">Power Model</th>
                  <th title="Projected win probability for the favored team from the Power Model">Win%</th>
                  <th title="The site’s older projection: SRS on margin capped at 24, no preseason numbers. Not a betting line.">Old SRS</th>
                  <th className="l" />
                </tr>
              </thead>
              <tbody>
                {upcomingGames.map((g) => {
                  const pm = powerByGame.get(g.game_id);
                  const pmSpread = pm ? formatModelSpread(pm.spread, pm.a_team, pm.b_team) : '';
                  const pmFavWp = pm ? Math.max(pm.win_prob, 1 - pm.win_prob) : null;
                  return (
                    <tr key={g.game_id}>
                      <td>{fmtDate(g.date)}</td>
                      <td className="l">{g.note || ''}</td>
                      <td className="l">
                        <SideLabel id={g.aId} name={g.aName} team={g.aTeam} latestPoll={latestPoll} />
                        {g.neutral ? ' vs ' : ' @ '}
                        <SideLabel id={g.bId} name={g.bName} team={g.bTeam} latestPoll={latestPoll} />
                      </td>
                      <td className="l muted">{g.venue || ''}</td>
                      <td className="proj">{pmSpread}</td>
                      <td>{pmFavWp != null ? `${(pmFavWp * 100).toFixed(1)}%` : ''}</td>
                      <td className="muted">{g.spread || ''}</td>
                      <td className="l">
                        {g.bothFbs ? <Link to={`/cfb/game/${g.game_id}`}>Matchup →</Link> : <span className="muted">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="note">
            Power Model = this site’s projection from opponent-adjusted results, play quality and preseason numbers
            (<Link to="/cfb/model?view=backtest">how it is made and tested</Link>). Old SRS = the older margin-only projection.
            Neither is a betting line.
          </p>
        </>
      )}
    </>
  );
}
