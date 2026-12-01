import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCfb } from './data';
import { PROFILE, PROFILE_TABLES, markColor, series, tableFor } from './profileStats';
import { Status } from './ui';

// Stat profile on a team page: one strip per stat with every FBS team as a tick, the median team as a dark line and
// this team as a dot in its own colour. Quality stats run worse to better, so a dot on the right is a strength on
// offense and defense alike; style stats run low to high. The value and rank are printed beside each strip, so the
// strip adds where the team stands, not the number itself.

/** The strip itself. points: [{ f (0-1 along the line), team, text, rank }] sorted by f; mine: this team's point. */
const Strip = memo(function Strip({ points, median, mine, color, label }) {
  const [hover, setHover] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const ticks = useMemo(() => points.map((p) => `M${Math.round(p.f * 1000)} 4V14`).join(''), [points]);

  // the pointer only has to be nearest to a tick, not on it
  const nearest = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const f = (e.clientX - box.left) / box.width;
    let best = 0;
    for (let i = 1; i < points.length; i += 1) if (Math.abs(points[i].f - f) < Math.abs(points[best].f - f)) best = i;
    setHover(best);
    clearTimeout(timer.current);
    if (e.pointerType !== 'mouse') timer.current = setTimeout(() => setHover(null), 2500); // a finger never "leaves"
  };
  const leave = (e) => { if (e.pointerType === 'mouse') setHover(null); };
  const h = hover == null ? null : points[hover];

  return (
    <div className="strip" role="img" aria-label={label}>
      <div className="strip-in" onPointerMove={nearest} onPointerDown={nearest} onPointerLeave={leave}>
        <svg viewBox="0 0 1000 18" preserveAspectRatio="none" aria-hidden="true">
          <path className="axis" d="M0 9H1000" />
          <path className="ticks" d={ticks} />
          {median != null && <path className="mid" d={`M${Math.round(median * 1000)} 1V17`} />}
        </svg>
        {h && <span className="hov" style={{ left: `${h.f * 100}%` }} />}
        {mine && <span className="dot" style={{ left: `${mine.f * 100}%`, background: color }} />}
        {h && (
          <span className={h.f > 0.55 ? 'tip flip' : 'tip'} style={{ left: `${h.f * 100}%` }}>
            <b>{h.text}</b> <span className="rk">#{h.rank}</span> {h.team}
          </span>
        )}
      </div>
    </div>
  );
});

function Group({ g, teamId, team, color }) {
  // a block is all quality stats (worse to better) or all style stats (less to more)
  const block = (b, i) => {
    const quality = b.stats.every((s) => s.good);
    return (
    <Fragment key={i}>
      {b.title && <span className="sub">{b.title}</span>}
      <span />
      {g.sides.map((side) => (
        <Fragment key={side.id}>
          <span />
          <span />
          <span className="ends"><span>{quality ? 'worse' : 'less'}</span><span>{quality ? 'better' : 'more'}</span></span>
        </Fragment>
      ))}
      {b.stats.map((s) => (
        <Fragment key={s.id}>
          <span className="lab" title={s.title}>{s.label}</span>
          {g.sides.map((side) => {
            const ser = side.series.get(s.id);
            const mine = ser.byId.get(teamId);
            const count = mine?.n == null ? '' : ` (${mine.n} plays${mine.thin ? ': small sample' : ''})`;
            return (
              <Fragment key={side.id}>
                <span className={mine?.thin ? 'val muted' : 'val'} title={mine ? `${s.title}${count}` : undefined}>{mine ? mine.text : '–'}</span>
                <span className="rk" title={mine ? `Rank ${mine.rank} of ${ser.of}` : undefined}>{mine ? mine.rank : ''}</span>
                <Strip
                  points={ser.points}
                  median={ser.median}
                  mine={mine}
                  color={color}
                  label={mine ? `${team}, ${side.label ? `${side.label.toLowerCase()} ` : ''}${s.label}: ${mine.text}, rank ${mine.rank} of ${ser.of}` : `${s.label}: no data`}
                />
              </Fragment>
            );
          })}
        </Fragment>
      ))}
    </Fragment>
    );
  };
  return (
    <div className={g.sides.length > 1 ? 'prof-g two' : 'prof-g one'}>
      <h4>
        {g.title}
        {g.sub && <span className="muted"> ({g.sub})</span>}
        <Link to={g.link}>all teams</Link>
      </h4>
      <div className="prof-grid">
        {g.sides.length > 1 && (
          <>
            <span />
            {g.sides.map((side) => <span key={side.id} className="side">{side.label}</span>)}
          </>
        )}
        {g.blocks.map(block)}
      </div>
    </div>
  );
}

/** team: this team's row from teams.json; teams: every row of it (already loaded by the page). */
export default function Profile({ team, teams }) {
  const { data, error } = useCfb(...PROFILE_TABLES);
  const color = markColor(team.color);
  const groups = useMemo(() => {
    if (!data) return null;
    const tables = { ...data, teams };
    return PROFILE.map((g) => ({
      ...g,
      sides: g.sides.map((side) => ({
        ...side,
        series: new Map(g.blocks.flatMap((b) => b.stats).map((s) => [s.id, series(tables[tableFor(side, s)], s, side)])),
      })),
    }));
  }, [data, teams]);

  return (
    <>
      <h3>Stat profile</h3>
      {!groups ? <Status error={error} /> : (
        <>
          <p className="note">
            Every tick is an FBS team: <span className="key"><span className="dot" style={{ background: color }} /> {team.team}</span>,{' '}
            <span className="key"><span className="mid" /> the median</span>. Grey number = rank. On defense, better means opponents
            did less. Hover or tap a strip to see who is where.
          </p>
          {/* overall first, then passing beside rushing, then how they call plays */}
          {[...new Set(groups.map((g) => g.row))].sort().map((row) => (
            <div className="prof" key={row}>
              {groups.filter((g) => g.row === row).map((g) => <Group key={g.id} g={g} teamId={team.team_id} team={team.team} color={color} />)}
            </div>
          ))}
        </>
      )}
    </>
  );
}
