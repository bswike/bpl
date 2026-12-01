import { useMemo, useState } from 'react';

/**
 * Plain sortable table.
 *
 * column: {
 *   key, label, title?,        header text and hover help
 *   group?,                    shared label in a header row above (consecutive columns merge)
 *   value: row => sortable,    null/undefined always sorts last
 *   render?: row => node,      defaults to value
 *   desc?: true,               first click sorts high-to-low (the "better" direction for ranks)
 *   rank?: true,               show the row's rank among rankRows in small type after the value
 *   left?: true,               left-align
 *   sticky?: '0' | '2.6em',    pin the column at this left offset when scrolling sideways
 *   cellClass?: row => string, extra class for that row's cell (shading)
 * }
 * rowKey identifies rows; rankKey (default rowKey) matches a row to its rankRows entry for the small ranks.
 * topRow, if given, is a row drawn under the header that stays put: it is not sorted, ranked or filtered.
 */
export default function SortTable({ columns, rows, rankRows, rowKey = (r) => r.team_id, rankKey = rowKey, defaultSort, rowClass, topRow }) {
  const [sort, setSort] = useState(defaultSort);

  const ranks = useMemo(() => {
    const base = rankRows || rows;
    const out = {};
    for (const c of columns) {
      if (!c.rank) continue;
      const vals = base.map((r) => [rankKey(r), c.value(r)]).filter(([, v]) => v != null);
      vals.sort((a, b) => (c.desc ? b[1] - a[1] : a[1] - b[1]));
      const m = new Map();
      vals.forEach(([k, v], i) => m.set(k, i > 0 && v === vals[i - 1][1] ? m.get(vals[i - 1][0]) : i + 1));
      out[c.key] = m;
    }
    return out;
  }, [columns, rows, rankRows, rankKey]);

  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sort.key);
    if (!col) return rows;
    const dir = sort.dir === 'desc' ? -1 : 1;
    return [...rows].sort((a, b) => {
      const va = col.value(a);
      const vb = col.value(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === 'string') return dir * va.localeCompare(vb);
      return dir * (va - vb);
    });
  }, [columns, rows, sort]);

  const clickSort = (c) =>
    setSort((s) => (s.key === c.key ? { key: c.key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key: c.key, dir: c.desc ? 'desc' : 'asc' }));

  const hasGroups = columns.some((c) => c.group);
  const groups = [];
  if (hasGroups) {
    for (const c of columns) {
      const last = groups[groups.length - 1];
      // pinned columns get their own cell so the group row does not slide over the pinned corner
      if (last && c.group && last.label === c.group && c.sticky == null && last.sticky == null) last.span += 1;
      else if (last && !c.group && !last.label && c.sticky == null && last.sticky == null) last.span += 1;
      else groups.push({ label: c.group || '', span: 1, sticky: c.sticky });
    }
  }

  const stickyStyle = (c) => (c.sticky != null ? { left: c.sticky } : undefined);
  const cellClass = (c, r) => [c.left && 'l', c.sticky != null && 'st', c.cellClass && c.cellClass(r)].filter(Boolean).join(' ') || undefined;
  const guide = useMemo(() => {
    const out = [];
    const seen = new Set();
    for (const c of columns) {
      if (!c.title) continue;
      const name = [c.group?.replace(/\s+/g, ' '), c.label?.replace(/\s+/g, ' ')].filter(Boolean).join(' · ');
      const k = `${name}|${c.title}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ name: name || c.key, title: c.title });
    }
    return out;
  }, [columns]);

  return (
    <>
      <div className="cfb-scroll">
        <table className="cfb-t">
          <thead>
            {hasGroups && (
              <tr className="grp">
                {groups.map((g, i) => (
                  <th
                    key={i}
                    colSpan={g.span}
                    className={[g.label ? 'g' : 'blank', g.sticky != null && 'st'].filter(Boolean).join(' ')}
                    style={g.sticky != null ? { left: g.sticky } : undefined}
                  >
                    {g.label && <div>{g.label}</div>}
                  </th>
                ))}
              </tr>
            )}
            <tr>
              {columns.map((c) => (
                <th
                  key={c.key}
                  title={c.title}
                  aria-sort={sort.key === c.key ? (sort.dir === 'desc' ? 'descending' : 'ascending') : 'none'}
                  className={[c.left && 'l', c.sticky != null && 'st', sort.key === c.key && 'on'].filter(Boolean).join(' ')}
                  style={stickyStyle(c)}
                >
                  <button type="button" className="sortbtn" onClick={() => clickSort(c)}>
                    {c.label}
                    {sort.key === c.key ? (sort.dir === 'desc' ? ' ▾' : ' ▴') : ''}
                  </button>
                </th>
              ))}
            </tr>
            {topRow && (
              <tr className="pin">
                {columns.map((c) => (
                  <td key={c.key} className={cellClass(c, topRow)} style={stickyStyle(c)}>
                    {c.render ? c.render(topRow) : c.value(topRow)}
                  </td>
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={rowKey(r)} className={rowClass ? rowClass(r) : undefined}>
                {columns.map((c) => {
                  const rk = c.rank ? ranks[c.key].get(rankKey(r)) : null;
                  return (
                    <td key={c.key} className={cellClass(c, r)} style={stickyStyle(c)}>
                      {c.render ? c.render(r) : c.value(r)}
                      {rk != null && <span className="rk">{rk}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {guide.length > 0 && (
        <details className="col-guide">
          <summary>Column guide</summary>
          <dl>
            {guide.map((g, i) => (
              <div key={i}>
                <dt>{g.name}</dt>
                <dd>{g.title}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </>
  );
}
