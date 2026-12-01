import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import SortTable from './SortTable';
import { filterTeams, pct, signed, useCfb } from './data';
import { colConf, colT50, colTeamOrLabel } from './columns';
import { ConfFilter, Counted, Status, ViewLinks } from './ui';

// Success by down and distance, for runs and for pass plays (cfb/pipeline/downs.py). The defense table is what
// opposing offenses did, so lower is better there and its sorting and ranks run the other way.

const VIEWS = [
  ['def', 'Defense', 'downs_defense', 'defense'],
  ['off', 'Offense', 'downs_offense', 'offense'],
];
const GROUPS = [
  ['d1_10', '1st & 10', '1st down with 10 to go'],
  ['d2_short', '2nd & 1-3', '2nd down with 1-3 to go'],
  ['d2_mid', '2nd & 4-6', '2nd down with 4-6 to go'],
  ['d2_long', '2nd & 7+', '2nd down with 7 or more to go'],
  ['d3_short', '3rd & 1-2', '3rd down with 1-2 to go'],
  ['d3_mid', '3rd & 3-6', '3rd down with 3-6 to go'],
  ['d3_long', '3rd & 7+', '3rd down with 7 or more to go'],
];
const SUCCESS = 'the play gained 50% of the yards to go on 1st down, 70% on 2nd, all of them on 3rd or 4th, or scored';

const basisOf = (r) => r.top50_basis;

function statCols(view) {
  const def = view === 'def';
  const high = !def; // an offense wants these high and a defense low, so the first-click sort and the ranks turn around
  const rate = (key, label, group, field, n, title, extra) => ({
    key, label, group, desc: high, title,
    value: (r) => r[field],
    render: (r) => <Counted n={r[n]}>{pct(r[field])}</Counted>,
    ...extra,
  });
  const all = 'All plays';
  const cols = [
    { key: 'plays', label: 'Plays', group: all, desc: true, title: `Runs and pass plays${def ? ' faced' : ''}. A pass play is an attempt or a sack; plays wiped out by a penalty are not counted.`, value: (r) => r.plays },
    rate('succ', 'Succ%', all, 'succ_pct', 'plays', `Success rate: ${SUCCESS}`, { rank: true }),
    { key: 'epa', label: 'EPA/play', group: all, desc: high, rank: true, title: 'Expected points added per play', value: (r) => r.epa, render: (r) => signed(r.epa, 2) },
    rate('run', 'Run', 'All downs', 'run_succ_pct', 'run_plays', 'Success rate on runs (scrambles count as runs)', { rank: true }),
    rate('pass', 'Pass', 'All downs', 'pass_succ_pct', 'pass_plays', 'Success rate on pass plays: attempts and sacks', { rank: true }),
  ];
  for (const [k, label, what] of GROUPS) {
    cols.push(
      rate(`${k}r`, 'Run', label, `${k}_run_succ_pct`, `${k}_run_plays`, `Success rate on runs on ${what}`),
      rate(`${k}p`, 'Pass', label, `${k}_pass_succ_pct`, `${k}_pass_plays`, `Success rate on pass plays on ${what}`),
    );
  }
  cols.push(
    rate('d3', '3rd', 'Conversions', 'd3_conv_pct', 'd3_plays', 'Third-down conversion rate: the play gained the yards to go or scored', { rank: true }),
    rate('d4', '4th', 'Conversions', 'd4_conv_pct', 'd4_plays', 'Fourth-down conversion rate on the ones the offense went for'),
  );
  return cols;
}

export default function Downs() {
  const [params] = useSearchParams();
  const view = VIEWS.some(([k]) => k === params.get('view')) ? params.get('view') : 'def';
  const [, , table, side] = VIEWS.find(([k]) => k === view);
  const { data, error } = useCfb('teams', 'meta', table);

  const columns = useMemo(() => [colT50(basisOf), colTeamOrLabel, colConf(), ...statCols(view)], [view]);
  // each row carries its team's identity (rank, conference) so the shared columns and filters work
  const all = useMemo(() => {
    if (!data) return [];
    const teams = new Map(data.teams.map((t) => [t.team_id, t]));
    return data[table].map((r) => ({ ...teams.get(r.team_id), ...r }));
  }, [data, table]);
  // FBS as a whole, with its play count shown per team so it reads like the rows under it
  const avg = data?.meta.downs.fbs[side];
  const topRow = useMemo(() => avg && { ...avg, team: 'FBS average', plays: Math.round(avg.plays / Math.max(all.length, 1)) }, [avg, all.length]);

  if (!data) return <Status error={error} />;
  return (
    <>
      <h2>Down &amp; Distance</h2>
      <ViewLinks views={VIEWS} view={view} />
      <ConfFilter />
      <p className="note">
        Success rate on runs and on pass plays (attempts and sacks; scrambles are runs). Success = 50% of the yards to go on
        1st down, 70% on 2nd, all on 3rd or 4th, or a TD.
        {view === 'def' && ' Rows show what opponents did, so lower is better.'}
      </p>
      <SortTable
        key={params.toString()}
        columns={columns}
        rows={filterTeams(all, params)}
        rankRows={all}
        topRow={topRow}
        defaultSort={{ key: 'succ', dir: view === 'def' ? 'asc' : 'desc' }}
      />
    </>
  );
}
