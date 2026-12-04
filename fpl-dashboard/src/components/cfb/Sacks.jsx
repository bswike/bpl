import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import SortTable from './SortTable';
import { filterTeams, fixed, pct, signed, useCfb } from './data';
import { colConf, colPlayer, colT50, colTeam } from './columns';
import { ConfFilter, Counted, Status, ViewLinks } from './ui';

// Sacks (cfb/pipeline/sacks.py): how often a pass play ends in one, who took it and who made it. The play-by-play charts
// no pressures, blitzes or blocking, and its "QB hurried by" note follows the home stat crew rather than the defense, so
// only sacks are shown and nothing here says why a sack happened.

const VIEWS = [
  ['off', 'Offense', 'sacks_offense'],
  ['def', 'Defense', 'sacks_defense'],
  ['qb', 'Quarterbacks', 'sacks_passers'],
  ['defenders', 'Defenders', 'sacks_players'],
];
const THIN = 50; // a situation with fewer pass plays than this is greyed (the count is in the cell's tooltip)
const SITUATIONS = [
  ['early', '1st-2nd', 'on first and second down'],
  ['third', '3rd-4th', 'on third and fourth down'],
  ['long', '3rd-4th & 7+', 'on third or fourth down with 7 or more yards to go'],
  ['late', '4th qtr', 'in the fourth quarter and overtime'],
];

const basisOf = (r) => r.top50_basis;

/** Columns for the offense, defense and quarterback views: sacks per pass play. */
function rateCols(view) {
  const def = view === 'def';
  // hi(true): the offense wants this number high. On the defense table the good direction flips, and with it the
  // first-click sort and the small ranks.
  const hi = (offenseWantsHigh) => (def ? !offenseWantsHigh : offenseWantsHigh);
  const all = 'All pass plays';
  const cols = [
    { key: 'plays', label: 'Plays', group: all, desc: true, title: `Pass plays${def ? ' faced' : ''}: pass attempts plus sacks. A scramble is written as a run and is not counted.`, value: (r) => r.plays },
    { key: 'sacks', label: 'Sacks', group: all, desc: hi(false), title: `Sacks ${def ? 'made' : 'taken'}, counted from play-by-play (can differ from the box score by a sack or two). Intentional grounding counts, as in official scoring.`, value: (r) => r.sacks },
    { key: 'pct', label: 'Sack%', group: all, desc: hi(false), rank: true, title: 'Sacks per pass play', value: (r) => r.sack_pct, render: (r) => pct(r.sack_pct) },
    {
      key: 'soe', label: 'Sack+/-', group: all, desc: hi(false), rank: true,
      title: 'Sack % above or below what an average team has on the same downs and distances',
      value: (r) => r.sack_oe, render: (r) => signed(r.sack_oe * 100),
    },
    { key: 'yps', label: 'Yds/Sk', group: all, desc: hi(false), title: 'Yards lost per sack. Intentional grounding has no sack yardage and is left out.', value: (r) => r.yds_per_sack, render: (r) => fixed(r.yds_per_sack) },
    { key: 'epa', label: 'EPA/G', group: all, desc: hi(true), title: 'Expected points added on sack plays, per game: what sacks cost the offense, fumbles on them included', value: (r) => r.epa_pg, render: (r) => signed(r.epa_pg) },
    { key: 'fum', label: 'Fum', group: all, desc: hi(false), title: 'Sacks on which the ball was fumbled', value: (r) => r.fum },
    { key: 'lost', label: 'Lost', group: all, desc: hi(false), title: 'Of those, fumbles the offense lost', value: (r) => r.fum_lost },
  ];
  for (const [k, label, when] of SITUATIONS) {
    cols.push({
      key: k, label, group: 'Sack% by situation', desc: hi(false), title: `Sacks per pass play ${when}`,
      value: (r) => r[`${k}_sack_pct`],
      render: (r) => <Counted n={r[`${k}_plays`]} what="pass plays" thin={THIN}>{pct(r[`${k}_sack_pct`])}</Counted>,
    });
  }
  return cols;
}

/** Columns for the Defenders view: sacks credited to each player. */
const SACKER_COLS = [
  { key: 'pos', label: 'Pos', left: true, title: 'Position, as the play-by-play feed’s roster lists him', value: (r) => r.pos },
  { key: 'sacks', label: 'Sacks', desc: true, title: 'Sacks credited to him in the play-by-play; a shared sack counts half. Can differ from the box score by half a sack or one.', value: (r) => r.sacks, render: (r) => fixed(r.sacks) },
  { key: 'solo', label: 'Solo', desc: true, title: 'Sacks credited to him alone', value: (r) => r.solo },
  { key: 'yds', label: 'Yds', desc: true, title: 'Yards lost on his sacks (half on a shared one)', value: (r) => r.yds, render: (r) => fixed(r.yds) },
  { key: 'third', label: '3rd-4th', desc: true, title: 'His sacks on third or fourth down', value: (r) => r.third, render: (r) => fixed(r.third) },
  { key: 'late', label: '4th qtr', desc: true, title: 'His sacks in the fourth quarter or overtime', value: (r) => r.late, render: (r) => fixed(r.late) },
  { key: 'fum', label: 'Fum', desc: true, title: 'His sacks on which the ball was fumbled (half on a shared one)', value: (r) => r.fum, render: (r) => fixed(r.fum) },
  { key: 'epa', label: 'EPA', desc: true, rank: true, title: 'Expected points his sacks took from the offense (half on a shared one)', value: (r) => r.epa, render: (r) => fixed(r.epa) },
  { key: 'gms', label: 'Gms', desc: true, title: 'Games in which he was credited with at least half a sack', value: (r) => r.games },
];

const DEFAULT_SORT = { off: { key: 'pct', dir: 'asc' }, def: { key: 'pct', dir: 'desc' }, qb: { key: 'pct', dir: 'asc' }, defenders: { key: 'sacks', dir: 'desc' } };

export default function Sacks() {
  const [params] = useSearchParams();
  const view = VIEWS.some(([k]) => k === params.get('view')) ? params.get('view') : 'off';
  const table = VIEWS.find(([k]) => k === view)[2];
  const { data, error } = useCfb('teams', 'meta', table);
  const players = view === 'qb' || view === 'defenders';

  const columns = useMemo(
    () => (players
      ? [colT50(basisOf), colPlayer, { ...colTeam, sticky: undefined }, ...(view === 'defenders' ? SACKER_COLS : rateCols(view))]
      : [colT50(basisOf), colTeam, colConf(), ...rateCols(view)]),
    [view, players],
  );
  // each row carries its team's identity (rank, conference) so the shared columns and filters work
  const all = useMemo(() => {
    if (!data) return [];
    const teams = new Map(data.teams.map((t) => [t.team_id, t]));
    return data[table].map((r) => ({ ...teams.get(r.team_id), ...r }));
  }, [data, table]);

  if (!data) return <Status error={error} />;
  const m = data.meta.sacks;
  return (
    <>
      <h2>Sacks</h2>
      <ViewLinks views={VIEWS} view={view} />
      <ConfFilter />
      <p className="note">
        {view === 'defenders'
          ? 'Sacks as the play-by-play credits them; a shared sack counts half.'
          : 'Sack% = sacks per pass play (attempts + sacks). A scramble is written as a run, so it isn’t a pass play here.'}
        {' '}Only sacks are shown: the feed charts no pressures or blitzes, and its QB-hurry note follows the home stat crew.
        {view === 'def' && ' Rows show what the defense did to opposing passers.'}
        {view === 'qb' && m?.min_pass_plays_per_team_game && ` Min. ${m.min_pass_plays_per_team_game} pass plays per team game.`}
        {view === 'defenders' && m?.min_sacks && ` Min. ${m.min_sacks} sacks.`}
      </p>
      <SortTable
        key={params.toString()}
        columns={columns}
        rows={filterTeams(all, params)}
        rankRows={all}
        rowKey={players ? (r) => r.athlete_id : undefined}
        defaultSort={DEFAULT_SORT[view]}
      />
    </>
  );
}
