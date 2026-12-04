import { Fragment, useMemo } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import SortTable from './SortTable';
import { filterTeams, fixed, pct, signed, useCfb } from './data';
import { colConf, colPlayer, colT50, colTeam } from './columns';
import { ConfFilter, Status, ViewLinks } from './ui';

// Passing by throw depth (cfb/pipeline/passing.py). The play-by-play says where each pass was caught or aimed, not what
// kind of play it was, so the buckets are depths: "behind line" holds screens, swing passes and checkdowns together.
// The Receivers view (cfb/pipeline/receiving.py) counts the same throws by who was thrown to.

const VIEWS = [
  ['off', 'Offense', 'passing_offense'],
  ['def', 'Defense', 'passing_defense'],
  ['qb', 'Quarterbacks', 'passing_players'],
  ['rec', 'Receivers', 'receiving_players'],
];
// Receivers view only: ?pos= keeps one position. Fullbacks are listed with the running backs.
const POSITIONS = [['', 'All'], ['WR', 'WR'], ['TE', 'TE'], ['RB', 'RB']];
const atPosition = (r, pos) => !pos || r.pos === pos || (pos === 'RB' && r.pos === 'FB');
const BUCKETS = [
  ['behind', 'Behind line', 'at or behind the line of scrimmage (screens, swing passes and checkdowns together)'],
  ['short', '1-9 yds', '1-9 yards past the line'],
  ['mid', '10-19 yds', '10-19 yards past the line'],
  ['deep', '20+ yds', '20 or more yards past the line'],
];
const THIN = 10; // a depth bucket with fewer throws than this is greyed (the count is in the cell's tooltip)

const basisOf = (r) => r.top50_basis;

function statCols(view) {
  const def = view === 'def';
  const good = !def; // on the defense table lower is better, so those columns sort and rank low-to-high
  const all = 'All throws';
  const cols = [
    { key: 'att', label: 'Att', group: all, desc: true, title: `Pass attempts${def ? ' faced' : ''}, counted from play-by-play (can differ from the box score by a throw or two)`, value: (r) => r.att },
    { key: 'cmp', label: 'Cmp%', group: all, desc: good, title: 'Completion rate', value: (r) => r.cmp_pct, render: (r) => pct(r.cmp_pct) },
    { key: 'ypa', label: 'Y/A', group: all, desc: good, title: 'Passing yards per attempt', value: (r) => r.ypa, render: (r) => fixed(r.ypa) },
    { key: 'epa', label: 'EPA/A', group: all, desc: good, rank: true, title: 'Expected points added per pass attempt. Sacks and scrambles are not pass attempts and are not included.', value: (r) => r.epa, render: (r) => signed(r.epa, 2) },
    {
      key: 'coe', label: 'Cmp+/-', group: all, desc: good, rank: true,
      title: 'Completion % above or below what an average FBS passer completes on throws of the same depth',
      value: (r) => r.cmp_oe, render: (r) => (r.cmp_oe == null ? '' : signed(r.cmp_oe * 100)),
    },
    { key: 'adot', label: 'aDOT', group: all, desc: true, title: 'Average depth of target: air yards per attempt', value: (r) => r.adot, render: (r) => fixed(r.adot) },
    { key: 'air', label: 'Air%', group: all, desc: true, title: 'Share of passing yards gained in the air, before the catch. Low means the yards came after the catch.', value: (r) => r.air_share, render: (r) => pct(r.air_share) },
    { key: 'yac', label: 'YAC', group: all, desc: true, title: 'Yards after the catch per completion', value: (r) => r.yac, render: (r) => fixed(r.yac) },
  ];
  for (const [k, label, what] of BUCKETS) {
    const cell = (r, text) => {
      const n = r[`${k}_att`];
      return <span className={n < THIN ? 'muted' : undefined} title={n < THIN ? `${n} throws: small sample` : `${n} throws`}>{text}</span>;
    };
    cols.push(
      { key: `${k}s`, label: 'Share', group: label, desc: true, title: `Share of throws ${what}`, value: (r) => r[`${k}_share`], render: (r) => cell(r, pct(r[`${k}_share`])) },
      { key: `${k}c`, label: 'Cmp%', group: label, desc: good, title: `Completion rate on throws ${what}`, value: (r) => r[`${k}_cmp_pct`], render: (r) => cell(r, pct(r[`${k}_cmp_pct`])) },
      { key: `${k}e`, label: 'EPA/A', group: label, desc: good, rank: true, title: `Expected points added per attempt on throws ${what}`, value: (r) => r[`${k}_epa`], render: (r) => cell(r, signed(r[`${k}_epa`], 2)) },
    );
  }
  return cols;
}

function recvCols() {
  const all = 'All targets';
  const cols = [
    { key: 'pos', label: 'Pos', left: true, title: 'Position, as the play-by-play feed’s roster lists him', value: (r) => r.pos },
    { key: 'tgt', label: 'Tgt', group: all, desc: true, title: 'Targets: passes thrown to him, as the play-by-play names him. Interceptions and about 1 incompletion in 20 name no receiver, so they are nobody’s target.', value: (r) => r.tgt },
    {
      key: 'tsh', label: 'Tgt%', group: all, desc: true, rank: true,
      title: 'His share of his team’s targets in the games he was targeted in',
      value: (r) => r.tgt_share, render: (r) => <span title={`${r.games} games`}>{pct(r.tgt_share)}</span>,
    },
    { key: 'rec', label: 'Rec', group: all, desc: true, title: 'Receptions, counted from play-by-play (can differ from the box score by a catch or two)', value: (r) => r.rec },
    { key: 'catch', label: 'Catch%', group: all, desc: true, title: 'Receptions per target', value: (r) => r.catch_pct, render: (r) => pct(r.catch_pct) },
    { key: 'yds', label: 'Yds', group: all, desc: true, rank: true, title: 'Receiving yards', value: (r) => r.yds },
    { key: 'ypt', label: 'Y/Tgt', group: all, desc: true, title: 'Receiving yards per target', value: (r) => r.ypt, render: (r) => fixed(r.ypt) },
    { key: 'td', label: 'TD', group: all, desc: true, title: 'Touchdown catches, counted from play-by-play (can differ from the box score by one)', value: (r) => r.td },
    { key: 'epa', label: 'EPA/Tgt', group: all, desc: true, rank: true, title: 'Expected points added per target. No interception is charged to a receiver, so this runs higher than a passer’s EPA per attempt.', value: (r) => r.epa, render: (r) => signed(r.epa, 2) },
    {
      key: 'coe', label: 'Catch+/-', group: all, desc: true, rank: true,
      title: 'Catch % above or below how often an average target of the same depth is caught',
      value: (r) => r.catch_oe, render: (r) => (r.catch_oe == null ? '' : signed(r.catch_oe * 100)),
    },
    { key: 'adot', label: 'aDOT', group: all, desc: true, title: 'Average depth of target: air yards per target', value: (r) => r.adot, render: (r) => fixed(r.adot) },
    { key: 'yac', label: 'YAC', group: all, desc: true, title: 'Yards after the catch per reception', value: (r) => r.yac, render: (r) => fixed(r.yac) },
  ];
  for (const [k, label, what] of BUCKETS) {
    const cell = (r, text) => {
      const n = r[`${k}_tgt`];
      return <span className={n < THIN ? 'muted' : undefined} title={n < THIN ? `${n} targets: small sample` : `${n} targets`}>{text}</span>;
    };
    cols.push(
      { key: `${k}s`, label: 'Share', group: label, desc: true, title: `Share of his targets ${what}`, value: (r) => r[`${k}_share`], render: (r) => cell(r, pct(r[`${k}_share`])) },
      { key: `${k}c`, label: 'Catch%', group: label, desc: true, title: `Catch rate on targets ${what}`, value: (r) => r[`${k}_catch_pct`], render: (r) => cell(r, pct(r[`${k}_catch_pct`])) },
    );
  }
  return cols;
}

/** "All | WR | TE | RB" for the Receivers view, keeping the view and the conference filter. */
function PositionLinks({ pos }) {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const href = (v) => {
    const p = new URLSearchParams(params);
    if (v) p.set('pos', v);
    else p.delete('pos');
    return `${pathname}?${p}`;
  };
  return (
    <p className="links">
      {POSITIONS.map(([k, label], i) => (
        <Fragment key={label}>
          {i > 0 && ' | '}
          {k === pos ? <b>{label}</b> : <Link to={href(k)}>{label}</Link>}
        </Fragment>
      ))}
    </p>
  );
}

export default function Passing() {
  const [params] = useSearchParams();
  const view = VIEWS.some(([k]) => k === params.get('view')) ? params.get('view') : 'off';
  const table = VIEWS.find(([k]) => k === view)[2];
  const { data, error } = useCfb('teams', 'meta', table);

  const players = view === 'qb' || view === 'rec';
  const pos = view === 'rec' && POSITIONS.some(([k]) => k === params.get('pos')) ? params.get('pos') : '';

  const columns = useMemo(
    () => (players
      ? [colT50(basisOf), colPlayer, { ...colTeam, sticky: undefined }, ...(view === 'rec' ? recvCols() : statCols(view))]
      : [colT50(basisOf), colTeam, colConf(), ...statCols(view)]),
    [view, players],
  );
  // each passing row carries its team's identity (rank, conference) so the shared columns and filters work
  const all = useMemo(() => {
    if (!data) return [];
    const teams = new Map(data.teams.map((t) => [t.team_id, t]));
    return data[table].map((r) => ({ ...teams.get(r.team_id), ...r })).filter((r) => atPosition(r, pos));
  }, [data, table, pos]);

  if (!data) return <Status error={error} />;
  const minAtt = data.meta.passing?.min_attempts_per_team_game;
  const minTgt = data.meta.receiving?.min_targets_per_team_game;
  return (
    <>
      <h2>Passing by Throw Depth</h2>
      <ViewLinks views={VIEWS} view={view} />
      <ConfFilter />
      {view === 'rec' && <PositionLinks pos={pos} />}
      <p className="note">
        Depth = air yards past the line of scrimmage. “Behind line” = screens, swing passes and checkdowns together.
        {view === 'def' && ' Rows show what opposing passers did.'}
        {view === 'qb' && minAtt && ` Min. ${minAtt} attempts per team game.`}
        {view === 'rec' && ' A target is a pass thrown to him; interceptions and about 1 incompletion in 20 name no receiver.'}
        {view === 'rec' && minTgt && ` Min. ${minTgt} targets per team game.`}
      </p>
      <SortTable
        key={params.toString()}
        columns={columns}
        rows={filterTeams(all, params)}
        rankRows={all}
        rowKey={players ? (r) => r.athlete_id : undefined}
        defaultSort={{ key: view === 'rec' ? 'yds' : 'epa', dir: view === 'def' ? 'asc' : 'desc' }}
      />
    </>
  );
}
