import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCfb } from './data';
import { PROFILE, SIGNALS, described, forTeam, markColor, rowsOf, series, sideBySide, tableFor, versus } from './profileStats';
import { Status } from './ui';

// Strip charts of where a team stands: one strip per stat with every FBS team as a tick, the median team as a dark
// line and the team as a dot in its own colour. Quality stats run worse to better, so a dot on the right is a
// strength on offense and defense alike; style stats run low to high. The value and rank are printed beside each
// strip, so the strip adds where the team stands, not the number itself.
// Profile (a team page) shows one team throughout; Matchup (a game page) sets one team's offense beside the other's
// defense. Both end with the team's signals (the Signals page's numbers), which have no defensive side.

/** The strip itself. points: [{ f (0-1 along the line), team, text, rank }] sorted by f; mine: the shown team's point. */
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

/**
 * Loads the profile tables and returns lookup(side, stat) -> that stat's series across every team (see series in
 * profileStats.js), worked out once per table, stat and direction, and the signal groups with their tooltips from the
 * data file. Both are null until the tables are in.
 */
function useSeries(teams) {
  const { data, error } = useCfb('profile');
  const bundle = data?.profile;
  const lookup = useMemo(() => {
    if (!bundle) return null;
    const tables = { ...bundle, teams };
    const done = new Map();
    return (side, s) => {
      const table = tableFor(side, s);
      const key = `${table}|${s.key}|${side.flip ? 'low' : 'high'}`;
      if (!done.has(key)) done.set(key, series(rowsOf(tables[table]), s, side));
      return done.get(key);
    };
  }, [bundle, teams]);
  const signals = useMemo(() => (bundle ? SIGNALS.map((g) => described(g, bundle.signals.columns)) : null), [bundle]);
  return { lookup, signals, error };
}

/** One group of strips. Each side names the table it reads and the team it shows: side.team = { id, name, color }. */
function Group({ g, lookup }) {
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
              const ser = lookup(side, s);
              const mine = ser.byId.get(side.team.id);
              const count = mine?.n == null ? '' : ` (${mine.n} plays${mine.thin ? ': small sample' : ''})`;
              const who = side.label && side.label.includes(side.team.name) ? side.label : `${side.team.name}${side.label ? ` ${side.label.toLowerCase()}` : ''}`;
              return (
                <Fragment key={side.id}>
                  <span className={mine?.thin ? 'val muted' : 'val'} title={mine ? `${s.title}${count}` : undefined}>{mine ? mine.text : '–'}</span>
                  <span className="rk" title={mine ? `Rank ${mine.rank} of ${ser.of}` : undefined}>{mine ? mine.rank : ''}</span>
                  <Strip
                    points={ser.points}
                    median={ser.median}
                    mine={mine}
                    color={side.team.color}
                    label={mine ? `${who}, ${s.label}: ${mine.text}, rank ${mine.rank} of ${ser.of}` : `${who}, ${s.label}: no data`}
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
      {/* the labels' tooltips, listed, because a phone cannot hover */}
      <details className="col-guide">
        <summary>Stat guide</summary>
        <dl>
          {g.blocks.flatMap((b) => b.stats).filter((s) => s.title).map((s) => (
            <div key={s.id}>
              <dt>{s.label}</dt>
              <dd>{s.title}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}

const asTeam = (t) => ({ id: t.team_id, name: t.team, color: markColor(t.color) });
const Dot = ({ team }) => <span className="key"><span className="dot" style={{ background: team.color }} /> {team.name}</span>;
const byId = Object.fromEntries(PROFILE.map((g) => [g.id, g]));

/** Groups laid out in their rows (group.row), each one made drawable by show(group). */
const Rows = ({ groups, show, lookup }) => [...new Set(groups.map((g) => g.row))].sort().map((row) => (
  <div className="prof" key={row}>
    {groups.filter((g) => g.row === row).map((g) => <Group key={g.id} g={show(g)} lookup={lookup} />)}
  </div>
));

/** A team page's profile. team: this team's row from teams.json; teams: every row of it (already loaded by the page). */
export default function Profile({ team, teams }) {
  const { lookup, signals, error } = useSeries(teams);
  const t = asTeam(team);
  const show = (g) => forTeam(g, t);
  return (
    <>
      <h3>Stat profile</h3>
      {!lookup ? <Status error={error} /> : (
        <>
          <p className="note">
            Every tick is an FBS team: <Dot team={t} />, <span className="key"><span className="mid" /> the median</span>. Grey
            number = rank. On defense, better means opponents did less. Hover or tap a strip to see who is where.
          </p>
          {/* overall first, then passing beside rushing, then how they call plays */}
          <Rows groups={PROFILE} show={show} lookup={lookup} />
          <h3>Signals</h3>
          <Rows groups={signals} show={show} lookup={lookup} />
        </>
      )}
    </>
  );
}

/**
 * Two teams set against each other with their season numbers: game control and record against play side by side,
 * each team's offense beside the other's defense, then the offenses' signals side by side. a, b: the two teams' rows
 * from teams.json (a is listed first); teams: every row.
 */
export function Matchup({ a, b, teams }) {
  const { lookup, signals, error } = useSeries(teams);
  if (!lookup) return <Status error={error} />;
  const A = asTeam(a);
  const B = asTeam(b);
  const both = (g) => sideBySide(g, A, B);
  const withBall = (off, def) => (
    <>
      <h3>When {off.name} has the ball</h3>
      <div className="prof">
        <Group g={versus(byId.downs, off, def)} lookup={lookup} />
        <Group g={{ ...forTeam(byId.tendencies, off), title: `${off.name} run/pass tendencies` }} lookup={lookup} />
      </div>
      <div className="prof">
        <Group g={versus(byId.passing, off, def)} lookup={lookup} />
        <Group g={versus(byId.rushing, off, def)} lookup={lookup} />
      </div>
    </>
  );
  return (
    <>
      <p className="note">
        Season numbers, each team’s offense beside the other’s defense. Every tick is an FBS team: <Dot team={A} />, <Dot team={B} />,{' '}
        <span className="key"><span className="mid" /> the median</span>. Grey number = rank. On defense, better means opponents
        did less. Hover or tap a strip to see who is where.
      </p>
      <div className="prof">
        <Group g={both(byId.control)} lookup={lookup} />
        <Group g={both(signals.find((g) => g.id === 'luck'))} lookup={lookup} />
      </div>
      {withBall(A, B)}
      {withBall(B, A)}
      <h3>Signals</h3>
      <div className="prof">
        {signals.filter((g) => g.id !== 'luck').map((g) => <Group key={g.id} g={both(g)} lookup={lookup} />)}
      </div>
    </>
  );
}
