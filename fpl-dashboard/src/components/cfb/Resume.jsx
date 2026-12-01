import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fmtDate, rec, useCfb } from './data';
import { DEFAULT, PLAYOFF, QUESTIONS, SCALE, answersToParam, migrateOldAnswers, parseAnswers, rankTeams } from './resumeModel';
import Compare from './Compare';
import { CONF_GROUPS, makeFast, searchAgenda } from './resumeFast';
import { barSpiel } from './spiel';
import { Status } from './ui';

const DEFAULT_PARAM = answersToParam(DEFAULT);
const EMPTY_GOALS = { love: '', hate: '', loveConf: '', hateConf: '' };
const GOAL_PARAMS = [['love', 'love'], ['hate', 'hate'], ['loveConf', 'lc'], ['hateConf', 'hc']];

const goalsFromParams = (p) => ({
  love: p.get('love') || '',
  hate: p.get('hate') || '',
  loveConf: p.get('lc') || '',
  hateConf: p.get('hc') || '',
});
const hasGoals = (g) => Object.values(g).some(Boolean);
const answersFromParams = (p) => (p.get('s') ? parseAnswers(p.get('s')) : migrateOldAnswers(p.get('r')) ?? [...DEFAULT]);

export default function Resume() {
  const { data, error } = useCfb('resume', 'teams', 'resume_agendas');
  const [params, setParams] = useSearchParams();
  const [goals, setGoals] = useState(() => goalsFromParams(params)); // agenda dropdowns
  const [agenda, setAgenda] = useState(null); // { s, parts, working } for the agenda last applied
  const [showSpiel, setShowSpiel] = useState(false); // the narrative is hidden until asked for
  const [showAll, setShowAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedSpiel, setCopiedSpiel] = useState(false);
  const timerRef = useRef(null);
  const searchSeq = useRef(0);
  // answers live in state (so quick clicks never drop one) and are mirrored to ?s= for sharing;
  // an older three-option link (?r=) is converted once
  const [answers, setAnswers] = useState(() => answersFromParams(params));
  const answersKey = answersToParam(answers);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  // Write non-default answers and agenda goals to the URL without polluting clean /cfb/resume.
  const writeUrl = (nextAnswers, nextGoals) => {
    const s = answersToParam(nextAnswers);
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('r');
      if (s === DEFAULT_PARAM && !hasGoals(nextGoals)) next.delete('s');
      else next.set('s', s);
      for (const [key, param] of GOAL_PARAMS) {
        if (nextGoals[key]) next.set(param, nextGoals[key]);
        else next.delete(param);
      }
      return next.toString() === prev.toString() ? prev : next;
    }, { replace: true });
  };

  // Migrate legacy ?r= links once and keep state in sync on browser Back/Forward.
  const paramStr = params.toString();
  useEffect(() => {
    const p = new URLSearchParams(paramStr);
    if (p.get('r')) {
      const migrated = answersFromParams(p);
      setAnswers(migrated);
      writeUrl(migrated, goalsFromParams(p));
      return;
    }
    const urlAnswers = answersFromParams(p);
    const urlGoals = goalsFromParams(p);
    setAnswers((cur) => (answersToParam(cur) === answersToParam(urlAnswers) ? cur : urlAnswers));
    setGoals((cur) => (GOAL_PARAMS.every(([k]) => cur[k] === urlGoals[k]) ? cur : urlGoals));
  }, [paramStr]); // eslint-disable-line react-hooks/exhaustive-deps

  const fast = useMemo(() => (data ? makeFast(data.resume.teams) : null), [data]);

  const ranked = useMemo(() => {
    if (!data) return [];
    return rankTeams(data.resume.teams, answers);
  }, [data, answersKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hydrate agenda summary when opening a shared agenda link (?love=...&s=...).
  useEffect(() => {
    if (!data || agenda || !hasGoals(goals)) return;
    const rankById = new Map(ranked.map((r) => [r.id, r.rank]));
    const nameOf = new Map(data.resume.teams.map((t) => [t.id, t.team]));
    const countConf = (label) => {
      const confs = CONF_GROUPS[label] || [];
      const members = data.resume.teams.filter((t) => confs.includes(t.conf));
      return { top12: members.filter((t) => rankById.get(t.id) <= PLAYOFF).length, teams: members.length };
    };
    const parts = [
      goals.love && nameOf.has(Number(goals.love)) && `${nameOf.get(Number(goals.love))} #${rankById.get(Number(goals.love))}`,
      goals.hate && nameOf.has(Number(goals.hate)) && `${nameOf.get(Number(goals.hate))} #${rankById.get(Number(goals.hate))}`,
      goals.loveConf && CONF_GROUPS[goals.loveConf] && (() => { const c = countConf(goals.loveConf); return `${goals.loveConf}: ${c.top12} of ${c.teams} in the top ${PLAYOFF}`; })(),
      goals.hateConf && CONF_GROUPS[goals.hateConf] && (() => { const c = countConf(goals.hateConf); return `${goals.hateConf}: ${c.top12 ? `only ${c.top12} of ${c.teams}` : 'none'} in the top ${PLAYOFF}`; })(),
    ].filter(Boolean);
    if (parts.length) setAgenda({ s: answersKey, parts });
  }, [data, agenda, goals, ranked, answersKey]);

  if (!data) return <Status error={error} />;
  const d = data.resume;
  const teamsById = new Map(data.teams.map((t) => [t.team_id, t]));
  const fpiAsOf = d.fpi_as_of ? fmtDate(d.fpi_as_of) : null;

  const choose = (qi, oi) => {
    const next = answers.map((x, i) => (i === qi ? oi : x));
    setAnswers(next);
    writeUrl(next, goals);
  };

  // ---- agendas: four dropdowns that can be combined. One goal uses its precomputed answers
  // (scripts/cfb-agendas.mjs); several are searched live, starting from each goal's precomputed answers.
  const ag = data.resume_agendas;
  const nameOf = new Map(d.teams.map((t) => [t.id, t.team]));
  const byName = (x, y) => nameOf.get(Number(x)).localeCompare(nameOf.get(Number(y)));
  const describe = (g, r) => [
    g.love && `${nameOf.get(Number(g.love))} #${r.love}`,
    g.hate && `${nameOf.get(Number(g.hate))} #${r.hate}`,
    g.loveConf && `${g.loveConf}: ${r.loveConf.top12} of ${r.loveConf.teams} in the top ${PLAYOFF}`,
    g.hateConf && `${g.hateConf}: ${r.hateConf.top12 ? `only ${r.hateConf.top12} of ${r.hateConf.teams}` : 'none'} in the top ${PLAYOFF}`,
  ].filter(Boolean);
  const precomputed = (g) => [
    g.love && ag.team[g.love], g.hate && ag.hate[g.hate], g.loveConf && ag.conf[g.loveConf], g.hateConf && ag.hateConf[g.hateConf],
  ].filter(Boolean);
  const runAgenda = (g) => {
    clearTimeout(timerRef.current);
    const seq = ++searchSeq.current;
    setGoals(g);
    setShowSpiel(false);
    const chosen = precomputed(g);
    if (!chosen.length) {
      setAgenda(null);
      writeUrl(answers, g);
      return;
    }
    if (chosen.length === 1) {
      const e = chosen[0];
      const r = { love: e.rank, hate: e.rank, loveConf: e, hateConf: e };
      const next = parseAnswers(e.s);
      setAnswers(next);
      setAgenda({ s: e.s, parts: describe(g, r) });
      writeUrl(next, g);
      return;
    }
    setAgenda({ working: true, parts: [] });
    timerRef.current = setTimeout(() => { // let "Working…" paint first; the search takes a fraction of a second
      if (seq !== searchSeq.current) return;
      const { answers: best, result } = searchAgenda(fast, {
        love: g.love ? Number(g.love) : null, hate: g.hate ? Number(g.hate) : null,
        loveConf: g.loveConf ? CONF_GROUPS[g.loveConf] : null, hateConf: g.hateConf ? CONF_GROUPS[g.hateConf] : null,
      }, { starts: 20, kicks: 40, seeds: chosen.map((e) => parseAnswers(e.s)) });
      if (seq !== searchSeq.current) return;
      setAnswers(best);
      setAgenda({ s: answersToParam(best), parts: describe(g, result) });
      writeUrl(best, g);
    }, 20);
  };
  const pickGoal = (key, value) => runAgenda({ ...goals, [key]: value });
  const agendaEdited = agenda && !agenda.working && answersKey !== agenda.s;
  const resetAll = () => {
    clearTimeout(timerRef.current);
    searchSeq.current += 1;
    const def = [...DEFAULT];
    setAnswers(def);
    setAgenda(null);
    setShowSpiel(false);
    setGoals(EMPTY_GOALS);
    writeUrl(def, EMPTY_GOALS);
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard unavailable; the address bar has the link */ }
  };
  const narrative = agenda && !agenda.working ? barSpiel({ goals, answers, ranked, teams: d.teams, groups: CONF_GROUPS }) : '';
  const copyNarrative = async () => {
    if (!narrative) return;
    try {
      await navigator.clipboard.writeText(narrative);
      setCopiedSpiel(true);
      setTimeout(() => setCopiedSpiel(false), 1500);
    } catch { /* clipboard unavailable */ }
  };
  const shown = showAll ? ranked : ranked.slice(0, 25);

  return (
    <>
      <h2 className="with-link">
        Resume Builder{' '}
        <button type="button" className="linkbtn" onClick={resetAll} title="Set every answer back to 3 and clear any agenda">Reset to all 3s</button>
      </h2>
      <p className="note">Answer the questions; your rankings update as you go. Games through {fmtDate(d.games_through)}.</p>
      <div className="resume">
        <div className="resume-q">
          <div className="q agenda">
            <div className="q-text">Do you have an agenda?</div>
            <div className="agenda-grid">
              <label>Team you want to look good
                <select value={goals.love} onChange={(e) => pickGoal('love', e.target.value)}>
                  <option value="">—</option>
                  {Object.keys(ag.team).sort(byName).map((id) => <option key={id} value={id}>{nameOf.get(Number(id))}</option>)}
                </select>
              </label>
              <label>Team you hate
                <select value={goals.hate} onChange={(e) => pickGoal('hate', e.target.value)}>
                  <option value="">—</option>
                  {Object.keys(ag.hate).sort(byName).map((id) => <option key={id} value={id}>{nameOf.get(Number(id))}</option>)}
                </select>
              </label>
              <label>Conference you’re pushing
                <select value={goals.loveConf} onChange={(e) => pickGoal('loveConf', e.target.value)}>
                  <option value="">—</option>
                  {Object.keys(ag.conf).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label>Conference you hate
                <select value={goals.hateConf} onChange={(e) => pickGoal('hateConf', e.target.value)}>
                  <option value="">—</option>
                  {Object.keys(ag.hateConf).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            </div>
            {agenda && (
              <div className="note">
                {agenda.working ? 'Working…' : `Answers set for your agenda: ${agenda.parts.join(' · ')}.`}
                {agendaEdited ? ' You’ve changed answers since.' : ''}
              </div>
            )}
            {agenda && !agenda.working && (
              <div className="spiel">
                <button type="button" className="linkbtn" onClick={() => setShowSpiel((x) => !x)} aria-expanded={showSpiel}>
                  {showSpiel ? 'Your narrative ▾' : 'Your narrative ▸'}
                </button>
                {showSpiel && narrative && (
                  <>
                    {' · '}
                    <button type="button" className="linkbtn" onClick={copyNarrative}>
                      {copiedSpiel ? 'Copied' : 'Copy narrative'}
                    </button>
                  </>
                )}
                {showSpiel && <p>{narrative}</p>}
              </div>
            )}
          </div>
          {QUESTIONS.map((q, qi) => (
            <div key={q.key} className="q">
              {(qi === 0 || QUESTIONS[qi - 1].sec !== q.sec) && <div className="q-sec">{q.sec}</div>}
              <div className="q-text">{qi + 1}. {q.q}</div>
              <div className="q-scale">
                <span className="q-lo">{q.lo}</span>
                {Array.from({ length: SCALE }, (_, oi) => (
                  <button key={oi} type="button" className={answers[qi] === oi ? 'on' : undefined} onClick={() => choose(qi, oi)} aria-label={`${oi + 1} of ${SCALE}`}>
                    {oi + 1}
                  </button>
                ))}
                <span className="q-hi">{q.hi}</span>
              </div>
            </div>
          ))}
          <p className="links">
            <button type="button" className="linkbtn" onClick={copyLink}>{copied ? 'Link copied' : 'Copy link to my rankings'}</button>
            {' | '}
            <button type="button" className="linkbtn" onClick={resetAll}>Reset</button>
          </p>
        </div>

        <div className="resume-r">
          <div className="cfb-scroll">
            <table className="cfb-t">
              <thead>
                <tr>
                  <th className="st" style={{ left: 0 }}>Rk</th>
                  <th className="l st" style={{ left: '2.6em' }}>Team</th>
                  <th>W-L</th>
                  <th title="Sum of game values under your answers">Score</th>
                  <th title={`AP poll of ${fmtDate(d.ap_released)}`}>AP</th>
                  <th title={`CFP ranking of ${fmtDate(d.cfp_released)}`}>CFP</th>
                  <th title={`ESPN Football Power Index${fpiAsOf ? `, as of ${fpiAsOf}` : ''}`}>FPI</th>
                  <th title={`ESPN strength of record rank${fpiAsOf ? `, as of ${fpiAsOf}` : ''}`}>SOR</th>
                  <th title={`ESPN strength of schedule rank (games played)${fpiAsOf ? `, as of ${fpiAsOf}` : ''}`}>SOS</th>
                  <th className="l">Best win</th>
                  <th className="l">Worst loss</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className={r.rank <= PLAYOFF ? 'inrow' : undefined}>
                    <td className="st" style={{ left: 0 }}>{r.rank}</td>
                    <td className="l st" style={{ left: '2.6em' }}><Link to={`/cfb/team/${r.id}`}>{r.team}</Link></td>
                    <td>{rec(r.w, r.l)}</td>
                    <td>{r.score.toFixed(1)}</td>
                    <td>{r.ap ?? ''}</td>
                    <td>{r.cfp ?? ''}</td>
                    <td>{r.fpi == null ? '' : r.fpi.toFixed(1)}{r.fpi_rank != null && <span className="rk">{r.fpi_rank}</span>}</td>
                    <td>{r.sor ?? ''}</td>
                    <td>{r.sos ?? ''}</td>
                    <td className="l">{r.best ?? ''}</td>
                    <td className="l">{r.worst ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note">
            Shaded = your top {PLAYOFF}. FPI, SOR, SOS: ESPN{fpiAsOf ? `, as of ${fpiAsOf}` : ''}.{' '}
            <button type="button" className="linkbtn" onClick={() => setShowAll((x) => !x)}>{showAll ? 'Show top 25' : `Show all ${ranked.length}`}</button>
          </p>
        </div>
      </div>
      <Compare ranked={ranked} teamsById={teamsById} fpiAsOf={fpiAsOf} />
    </>
  );
}
