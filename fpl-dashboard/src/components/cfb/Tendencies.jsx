import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import SortTable from './SortTable';
import { filterTeams, lean, pct, signed, useCfb } from './data';
import { colConf, colT50, colTeam } from './columns';
import { ConfFilter, Status, TeamLink, ViewLinks } from './ui';

// Run/pass mix by down and distance (cfb/pipeline/tendencies.py). The play-by-play does not mark scrambles, so a
// called pass that ended in a scramble is a run here: the split is what happened, not what was called.

const VIEWS = [
  ['neutral', 'Neutral situations', 'tendencies_neutral'],
  ['all', 'All snaps', 'tendencies_all'],
];
const THIN = 10; // a cell with fewer plays than this is greyed and never shaded (the count is in the cell's tooltip)

const basisOf = (r) => r.top50_basis;
// the pinned FBS-average row has no team page to link to
const teamCol = { ...colTeam, render: (r) => (r.team_id == null ? r.team : <TeamLink id={r.team_id}>{r.team}</TeamLink>) };

const counted = (n, text, what) => <span className={n < THIN ? 'muted' : undefined} title={n < THIN ? `${n} ${what}: small sample` : `${n} ${what}`}>{text}</span>;

function statCols(avg) {
  // a pass-rate column: shaded where it leans clearly away from the FBS average in the pinned row (see lean in data.js)
  const pass = (key, label, group, field, n, what) => ({
    key, label, group, desc: true,
    title: `Share of plays that were passes ${what}`,
    value: (r) => r[field],
    render: (r) => counted(r[n], pct(r[field]), 'plays'),
    cellClass: (r) => { const side = lean(r[field], r[n], avg[field], THIN); return side && `lean-${side}`; },
  });
  const all = 'All plays';
  return [
    { key: 'plays', label: 'Plays', group: all, desc: true, title: 'Called plays: pass attempts and sacks plus runs. Spikes and kneel-downs are not counted.', value: (r) => r.plays },
    pass('pass', 'Pass%', all, 'pass_pct', 'plays', 'on all plays. Sacks are passes; scrambles are runs.'),
    {
      key: 'oe', label: 'Pass+/-', group: all, desc: true, rank: true,
      title: 'Pass rate above or below what FBS offenses as a whole do on the same downs and distances, in points',
      value: (r) => r.pass_oe, render: (r) => (r.pass_oe == null ? '' : signed(r.pass_oe * 100)),
    },
    pass('d1', 'Pass%', '1st & 10', 'd1_10_pass_pct', 'd1_10_plays', 'on 1st down with 10 to go'),
    pass('d2s', '& 1-3', '2nd down pass%', 'd2_short_pass_pct', 'd2_short_plays', 'on 2nd down with 1-3 to go'),
    pass('d2m', '& 4-6', '2nd down pass%', 'd2_mid_pass_pct', 'd2_mid_plays', 'on 2nd down with 4-6 to go'),
    pass('d2l', '& 7+', '2nd down pass%', 'd2_long_pass_pct', 'd2_long_plays', 'on 2nd down with 7 or more to go'),
    pass('d3s', '& 1-2', '3rd down pass%', 'd3_short_pass_pct', 'd3_short_plays', 'on 3rd down with 1-2 to go'),
    pass('d3m', '& 3-6', '3rd down pass%', 'd3_mid_pass_pct', 'd3_mid_plays', 'on 3rd down with 3-6 to go'),
    pass('d3l', '& 7+', '3rd down pass%', 'd3_long_pass_pct', 'd3_long_plays', 'on 3rd down with 7 or more to go. Scrambles count as runs.'),
    {
      key: 'go', label: 'Go%', group: '4th down', desc: true, rank: true,
      title: 'Share of 4th downs they went for instead of punting or kicking a field goal',
      value: (r) => r.d4_go_pct, render: (r) => counted(r.d4_n, pct(r.d4_go_pct), '4th downs'),
    },
    {
      key: 'gos', label: 'Go%', group: '4th & 1-2', desc: true,
      title: 'Share of 4th downs with 1-2 to go they went for',
      value: (r) => r.d4_short_go_pct, render: (r) => counted(r.d4_short_n, pct(r.d4_short_go_pct), '4th downs'),
    },
    pass('d4s', 'Pass%', '4th & 1-2', 'd4_short_pass_pct', 'd4_short_plays', 'when they went for it on 4th down with 1-2 to go'),
    {
      key: 'gun', label: 'Share', group: 'Shotgun', desc: true,
      title: 'Share of plays the stat crew tagged Shotgun',
      value: (r) => r.gun_share, render: (r) => pct(r.gun_share),
    },
    pass('gunp', 'Pass%', 'Shotgun', 'gun_pass_pct', 'gun_plays', 'from the shotgun'),
    pass('nogun', 'Pass%', 'Not shotgun', 'nogun_pass_pct', 'nogun_plays', 'without the Shotgun tag'),
  ];
}

export default function Tendencies() {
  const [params] = useSearchParams();
  const view = VIEWS.some(([k]) => k === params.get('view')) ? params.get('view') : 'neutral';
  const table = VIEWS.find(([k]) => k === view)[2];
  const { data, error } = useCfb('teams', 'meta', table);

  const avg = data?.meta.tendencies.fbs[view];
  const columns = useMemo(() => (avg ? [colT50(basisOf), teamCol, colConf(), ...statCols(avg)] : []), [avg]);
  // each row carries its team's identity (rank, conference) so the shared columns and filters work
  const all = useMemo(() => {
    if (!data) return [];
    const teams = new Map(data.teams.map((t) => [t.team_id, t]));
    return data[table].map((r) => ({ ...teams.get(r.team_id), ...r }));
  }, [data, table]);
  // FBS as a whole, with its play count shown per team so it reads like the rows under it
  const topRow = useMemo(() => avg && { ...avg, team: 'FBS average', plays: Math.round(avg.plays / Math.max(all.length, 1)) }, [avg, all.length]);

  if (!data) return <Status error={error} />;
  return (
    <>
      <h2>Run/Pass Tendencies</h2>
      <ViewLinks views={VIEWS} view={view} />
      <ConfFilter />
      <p className="note">
        Pass% = passes as a share of called plays; sacks are passes, scrambles are runs.
        {view === 'neutral'
          ? ' Neutral = quarters 1-3, score within 14, not the last 2:00 of the half.'
          : ' All snaps includes late leads, late deficits and two-minute drills.'}{' '}
        <span className="key"><span className="sw lean-pass" /> passes</span> / <span className="key"><span className="sw lean-run" /> runs</span> clearly
        more than the FBS average.
      </p>
      <SortTable
        key={params.toString()}
        columns={columns}
        rows={filterTeams(all, params)}
        rankRows={all}
        topRow={topRow}
        defaultSort={{ key: 'oe', dir: 'desc' }}
      />
    </>
  );
}
