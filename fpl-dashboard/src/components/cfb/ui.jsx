import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { CONFS, fmtDate, jumpOnInput, useCfb } from './data';

export const TeamLink = ({ id, children }) => <Link to={`/cfb/team/${id}`}>{children}</Link>;

export function Status({ error }) {
  if (error) return <p className="err">Could not load data ({String(error.message || error)}).</p>;
  return <p className="muted">Loading…</p>;
}

/** Rank cell. Projected ranks carry a "p" and the row is shaded (see ProjectedNote). */
export function T50({ rank, basis }) {
  if (rank == null) return '';
  if (basis === 'Projected') return <span className="proj" title="Projected by this site's model, not a published ranking">{rank}p</span>;
  return rank;
}

export const ProjectedNote = () => (
  <p className="note">
    <span className="proj">p</span> = projected by this site’s model, not a published ranking.
  </p>
);

/** Refs for a one-line .scroll-row and its selected item; centres the selected item whenever `key` changes. */
// Also returns the row's class: "scroll-row more" while there is more to scroll to on the right (CSS fades that edge).
function useScrollRow(key) {
  const row = useRef(null);
  const on = useRef(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const r = row.current, b = on.current;
    if (!r) return undefined;
    if (b && r.scrollWidth > r.clientWidth) r.scrollLeft = Math.max(0, b.offsetLeft - r.offsetLeft - r.clientWidth / 2 + b.offsetWidth / 2);
    const check = () => setMore(r.scrollLeft + r.clientWidth < r.scrollWidth - 2);
    check();
    r.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => { r.removeEventListener('scroll', check); window.removeEventListener('resize', check); };
  }, [key]);
  return [row, on, more ? 'links scroll-row more' : 'links scroll-row'];
}

/**
 * The section's page links on one line that scrolls sideways when it doesn't fit (phones), with the current page
 * scrolled into view. pages: [[path, label, exact?], ...].
 */
export function PageNav({ pages }) {
  const { pathname } = useLocation();
  const [row, on, cls] = useScrollRow(pathname);
  return (
    <nav className={cls} ref={row}>
      {pages.map(([to, label, exact], i) => (
        <Fragment key={to}>
          {i > 0 && ' | '}
          <NavLink
            to={to}
            end={exact}
            ref={(exact ? pathname === to : pathname.startsWith(to)) ? on : undefined}
            className={({ isActive }) => (isActive ? 'on' : undefined)}
          >
            {label}
          </NavLink>
        </Fragment>
      ))}
    </nav>
  );
}

/** "All FBS | Power conf + ND | ACC | ..." as plain links that keep the current page. */
export function ConfFilter({ confs = CONFS }) {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const conf = params.get('conf');
  const set = params.get('set');
  const href = (next) => {
    const p = new URLSearchParams(params);
    p.delete('conf');
    p.delete('set');
    for (const [k, v] of Object.entries(next)) p.set(k, v);
    const s = p.toString();
    return s ? `${pathname}?${s}` : pathname;
  };
  const items = [
    { label: 'All FBS', to: href({}), on: !conf && !set },
    { label: 'Power conf. + ND', to: href({ set: 'power' }), on: set === 'power' && !conf, title: 'Power conferences of that season plus Notre Dame' },
    ...confs.map((c) => ({ label: c, to: href({ conf: c }), on: conf === c })),
  ];
  const [row, on, cls] = useScrollRow(`${conf}|${set}`);
  return (
    <p className={cls} ref={row}>
      {items.map((it, i) => (
        <Fragment key={it.label}>
          {i > 0 && ' | '}
          {it.on ? <b ref={on}>{it.label}</b> : <Link to={it.to} title={it.title}>{it.label}</Link>}
        </Fragment>
      ))}
    </p>
  );
}

export function AsOf({ meta }) {
  if (!meta) return null;
  return (
    <p className="asof">
      Games through {fmtDate(meta.games_through)} · AP {fmtDate(meta.ap_poll.released)} · CFP {fmtDate(meta.cfp.released)} · 247
      talent {fmtDate(meta.talent.last_updated)}
    </p>
  );
}

/**
 * "Season: 2026 | 2025 | ..." on one line that scrolls sideways when it doesn't fit (phones), with the selected
 * season scrolled into view. hrefFor(year) gives each link.
 */
export function SeasonStrip({ seasons, season, hrefFor, extra = null }) {
  const [row, on, cls] = useScrollRow(`${season}|${seasons.length}`);
  return (
    <p className={cls} ref={row}>
      Season:{' '}
      {seasons.map((y, i) => (
        <Fragment key={y}>
          {i > 0 && ' | '}
          {y === season ? <b ref={on}>{y}</b> : <Link to={hrefFor(y)}>{y}</Link>}
        </Fragment>
      ))}
      {extra}
    </p>
  );
}

/** A number with its sample size in the tooltip, greyed when the sample is under `thin`. */
export function Counted({ n, what = 'plays', thin = 10, children }) {
  return <span className={n < thin ? 'muted' : undefined} title={n < thin ? `${n} ${what}: small sample` : `${n} ${what}`}>{children}</span>;
}

/** Conference name with the conference record in small grey text (none for independents). */
export function ConfCell({ conf, w, l }) {
  return (
    <>
      {conf}
      {w != null && <small className="conf-rec"> {w}-{l}</small>}
    </>
  );
}

/**
 * "Offense | Defense | Quarterbacks" for a page with several views (?view=...), keeping the conference filter.
 * views: [[key, label], ...]; the first is the default and needs no parameter.
 */
export function ViewLinks({ views, view }) {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const href = (v) => {
    const p = new URLSearchParams(params);
    if (v === views[0][0]) p.delete('view');
    else p.set('view', v);
    const q = p.toString();
    return q ? `${pathname}?${q}` : pathname;
  };
  return (
    <p className="links">
      {views.map(([k, label], i) => (
        <Fragment key={k}>
          {i > 0 && ' | '}
          {k === view ? <b>{label}</b> : <Link to={href(k)}>{label}</Link>}
        </Fragment>
      ))}
    </p>
  );
}

/**
 * An FCS team's name: a link when it is one of the few with a page here (fcs/index.json), plain text otherwise.
 * note: also print "(FCS)" after it, as the game tables do.
 */
export function FcsName({ id, name, note = true }) {
  const { data } = useCfb('fcs/index');
  const page = data?.['fcs/index'].some((t) => t.team_id === id);
  return <>{page ? <Link to={`/cfb/team/${id}`}>{name}</Link> : name}{note && <> <span className="muted">(FCS)</span></>}</>;
}

/** On an FBS team's page: why an FCS team is featured, when the reason is this team (NIU hired Lamar's coach). */
export function FcsLinks({ teamId }) {
  const { data } = useCfb('fcs/index');
  const mine = (data?.['fcs/index'] || []).flatMap((t) => t.linked_fbs.filter((x) => x.team_id === teamId).map((x) => ({ ...x, fcs: t })));
  return mine.map((x) => (
    <p className="note" key={x.fcs.team_id}>
      {x.note} <Link to={`/cfb/team/${x.fcs.team_id}`}>{x.fcs.team}’s page</Link>
    </p>
  ));
}

/** Compact header input to jump directly to a team page using native datalist autocomplete. */
export function TeamJump() {
  const { data } = useCfb('teams');
  const fcs = useCfb('fcs/index');
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  // the FBS teams, and the few FCS teams with a page
  const teams = useMemo(
    () => (data?.teams ? [...data.teams, ...(fcs.data?.['fcs/index'] || [])].sort((a, b) => a.team.localeCompare(b.team)) : []),
    [data, fcs.data],
  );
  const findTeam = (text) => {
    const q = text.trim().toLowerCase();
    if (!q) return null;
    return (
      teams.find((t) => t.team.toLowerCase() === q || t.display_name?.toLowerCase() === q || t.abbreviation?.toLowerCase() === q)
      || teams.find((t) => t.team.toLowerCase().startsWith(q))
      || teams.find((t) => t.team.toLowerCase().includes(q) || t.display_name?.toLowerCase().includes(q))
      || null
    );
  };
  const go = (team) => {
    if (!team) return;
    setQuery('');
    navigate(`/cfb/team/${team.team_id}`);
  };
  const onChange = (e) => {
    const val = e.target.value;
    setQuery(val);
    // choosing from the suggestion list arrives as a replacement (or, in Chrome, as a plain event); typing does not
    const native = e.nativeEvent;
    const picked = !(native instanceof InputEvent) || native.inputType === 'insertReplacementText';
    go(jumpOnInput(teams, val, picked));
  };
  const onSubmit = (e) => {
    e.preventDefault();
    go(findTeam(query));
  };
  return (
    <form className="team-jump" onSubmit={onSubmit} role="search">
      <input
        type="search"
        list="cfb-teams-list"
        value={query}
        onChange={onChange}
        placeholder="Jump to team…"
        aria-label="Jump to a team"
        autoComplete="off"
      />
      <datalist id="cfb-teams-list">
        {teams.map((t) => <option key={t.team_id} value={t.team} label={t.level === 'FCS' ? `${t.team} (FCS)` : undefined} />)}
      </datalist>
    </form>
  );
}
