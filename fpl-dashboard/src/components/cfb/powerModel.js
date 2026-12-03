// Client-side Power & Situational Matchup Model engine.
// Mirrors cfb/pipeline/power_model.py (predict_from_vectors) identically so any of the
// 9,453 FBS pairings can be projected live in the browser with exact Python parity,
// plus deep Common-Opponent situational breakdowns across all 8 down-and-distance x run/pass buckets.

export const SITS = ['first10', 'short', 'med', 'long'];
export const SIT_SHORT = {
  first10: '1st & 10',
  short: 'Short',
  med: 'Medium',
  long: 'Long',
};
export const SIT_LONG = {
  first10: '1st & 10',
  short: 'Short (2nd & 1-3, 3rd/4th & 1-2)',
  med: 'Medium (2nd & 4-6, 3rd/4th & 3-6)',
  long: 'Long (1st & 11+, 2nd/3rd/4th & 7+)',
};
export const BKTS = [
  'first10_run', 'first10_pass',
  'short_run', 'short_pass',
  'med_run', 'med_pass',
  'long_run', 'long_pass',
];
export const BKT_LABEL = {
  first10_run: '1st & 10 Run',
  first10_pass: '1st & 10 Pass',
  short_run: 'Short Run',
  short_pass: 'Short Pass',
  med_run: 'Medium Run',
  med_pass: 'Medium Pass',
  long_run: 'Long Run',
  long_pass: 'Long Pass',
};

export const DEPTHS = ['behind', 'short', 'mid', 'deep'];
export const DEPTH_SHORT = {
  behind: 'Behind (<=0)',
  short: 'Short (1-9)',
  mid: 'Mid (10-19)',
  deep: 'Deep (20+)',
};

const roundN = (x, n) => {
  const f = 10 ** n;
  return Math.round(x * f) / f;
};

/** Format a half-point spread from Team A's perspective (negative = A favored). */
export function formatModelSpread(spread, nameA, nameB) {
  if (spread == null) return '';
  if (spread === 0) return 'PK';
  return spread < 0 ? `${nameA} ${spread}` : `${nameB} ${-spread}`;
}

/**
 * Predict a matchup between Team A and Team B using the exact same equations as
 * cfb/pipeline/power_model.py:predict_from_vectors.
 *
 * @param {object} model  Parsed power_model.json
 * @param {number} aId    Team A ESPN id
 * @param {number} bId    Team B ESPN id
 * @param {'neutral'|'homeA'|'homeB'} site
 */
export function predictMatchup(model, aId, bId, site = 'neutral') {
  if (!model?.teams || !model?.meta) return null;
  const ta = model.teams.find((t) => t.team_id === aId);
  const tb = model.teams.find((t) => t.team_id === bId);
  if (!ta?.vec || !tb?.vec) return null;

  const metaM = model.meta;
  const W = metaM.weights;
  const va = ta.vec;
  const vb = tb.vec;
  const hf = site === 'homeA' ? 1.0 : site === 'homeB' ? -1.0 : 0.0;
  const paceA = 0.5 * va.pace_o + 0.5 * vb.pace_d;
  const paceB = 0.5 * vb.pace_o + 0.5 * va.pace_d;

  function evalOff(vo, vd) {
    const pr = vo.pr;
    const e1 =
      (1.0 - pr.first10) * (metaM.sit_mu_s.first10_run + vo.sit_O_s.first10_run + vd.sit_D_s.first10_run)
      + pr.first10 * (metaM.sit_mu_s.first10_pass + vo.sit_O_s.first10_pass + vd.sit_D_s.first10_pass);
    const l1 =
      (1.0 - metaM.lg_pass_rate.first10) * metaM.sit_mu_s.first10_run
      + metaM.lg_pass_rate.first10 * metaM.sit_mu_s.first10_pass;
    const sh = Math.max(-W.markov_cap, Math.min(W.markov_cap, (e1 - l1) * W.markov_shift));
    const wsRaw = {
      first10: metaM.lg_sit_share.first10,
      short: Math.max(0.05, metaM.lg_sit_share.short + 0.6 * sh),
      med: Math.max(0.08, metaM.lg_sit_share.med + 0.4 * sh),
      long: Math.max(0.15, metaM.lg_sit_share.long - sh),
    };
    const tw = wsRaw.first10 + wsRaw.short + wsRaw.med + wsRaw.long;
    const ws = {
      first10: wsRaw.first10 / tw,
      short: wsRaw.short / tw,
      med: wsRaw.med / tw,
      long: wsRaw.long / tw,
    };

    let es = 0;
    let ee = 0;
    let ce = 0;
    const battles = [];
    for (const s of SITS) {
      const pp = pr[s];
      const prn = 1.0 - pp;
      const br = `${s}_run`;
      const bp = `${s}_pass`;

      const expSuccR = metaM.sit_mu_s[br] + vo.sit_O_s[br] + vd.sit_D_s[br];
      const expSuccP = metaM.sit_mu_s[bp] + vo.sit_O_s[bp] + vd.sit_D_s[bp];
      const expEpaR = metaM.sit_mu_e[br] + vo.sit_O_e[br] + vd.sit_D_e[br];
      const expEpaP = metaM.sit_mu_e[bp] + vo.sit_O_e[bp] + vd.sit_D_e[bp];

      es += ws[s] * (prn * expSuccR + pp * expSuccP);
      ee += ws[s] * (prn * expEpaR + pp * expEpaP);
      const sitClash = ws[s] * (pp - metaM.lg_pass_rate[s]) * (vd.sit_D_e[bp] - vd.sit_D_e[br]);
      ce += sitClash;

      battles.push(
        {
          sit: s,
          kind: 'run',
          bkt: br,
          label: BKT_LABEL[br],
          sitShare: ws[s],
          callRate: prn,
          lgCallRate: 1.0 - metaM.lg_pass_rate[s],
          offSucc: metaM.sit_mu_s[br] + vo.sit_O_s[br],
          defSucc: metaM.sit_mu_s[br] + vd.sit_D_s[br],
          expSucc: expSuccR,
          lgSucc: metaM.sit_mu_s[br],
          edgeSucc: vo.sit_O_s[br] + vd.sit_D_s[br],
          offEpa: metaM.sit_mu_e[br] + vo.sit_O_e[br],
          defEpa: metaM.sit_mu_e[br] + vd.sit_D_e[br],
          expEpa: expEpaR,
          lgEpa: metaM.sit_mu_e[br],
          edgeEpa: vo.sit_O_e[br] + vd.sit_D_e[br],
        },
        {
          sit: s,
          kind: 'pass',
          bkt: bp,
          label: BKT_LABEL[bp],
          sitShare: ws[s],
          callRate: pp,
          lgCallRate: metaM.lg_pass_rate[s],
          offSucc: metaM.sit_mu_s[bp] + vo.sit_O_s[bp],
          defSucc: metaM.sit_mu_s[bp] + vd.sit_D_s[bp],
          expSucc: expSuccP,
          lgSucc: metaM.sit_mu_s[bp],
          edgeSucc: vo.sit_O_s[bp] + vd.sit_D_s[bp],
          offEpa: metaM.sit_mu_e[bp] + vo.sit_O_e[bp],
          defEpa: metaM.sit_mu_e[bp] + vd.sit_D_e[bp],
          expEpa: expEpaP,
          lgEpa: metaM.sit_mu_e[bp],
          edgeEpa: vo.sit_O_e[bp] + vd.sit_D_e[bp],
        },
      );
    }

    let dc = 0;
    const depths = DEPTHS.map((d) => {
      const shareDiff = vo.dep_w[d] - metaM.lg_dep_w[d];
      const c = shareDiff * vd.dep_D[d];
      dc += c;
      return {
        depth: d,
        label: DEPTH_SHORT[d],
        throwShare: vo.dep_w[d],
        lgThrowShare: metaM.lg_dep_w[d],
        offEpa: metaM.dep_mu[d] + vo.dep_O[d],
        defEpa: metaM.dep_mu[d] + vd.dep_D[d],
        expEpa: metaM.dep_mu[d] + vo.dep_O[d] + vd.dep_D[d],
        lgEpa: metaM.dep_mu[d],
        edgeEpa: vo.dep_O[d] + vd.dep_D[d],
        clashPts: W.scale * c * W.clash_dep_mult,
      };
    });

    return { es, ee, ce, dc, ws, markovShift: sh, battles, depths };
  }

  const offA = evalOff(va, vb);
  const offB = evalOff(vb, va);

  const macroNeut =
    W.macro_fum * (va.r_fum - vb.r_fum)
    + W.macro_ng * (va.r_ng - vb.r_ng)
    + W.macro_al * (va.r_al - vb.r_al);
  const hfaMacro = hf * (W.macro_fum * metaM.h_fum + W.macro_ng * metaM.h_ng + W.macro_al * metaM.h_al);
  const pbpNeut =
    W.pbp_epa_w * (paceA * (va.O_eto + vb.D_eto) - paceB * (vb.O_eto + va.D_eto)) * W.pbp_epa_mult
    + W.pbp_sit_epa_w * (offA.ee - offB.ee) * W.pbp_sit_epa_mult
    + (offA.es - offB.es) * W.pbp_sit_succ_mult;
  const hfaPbp = hf * W.pbp_hfa;

  const clashSit = (offA.ce - offB.ce) * W.clash_sit_mult;
  const clashDep = (offA.dc - offB.dc) * W.clash_dep_mult;
  const clash = clashSit + clashDep;
  const qb = (va.qb_d - vb.qb_d) * W.qb_mult;
  const trench =
    ((va.O_ypp + vb.D_ypp) - (vb.O_ypp + va.D_ypp)) * W.ypp_mult
    + ((va.O_ly + vb.D_ly) - (vb.O_ly + va.D_ly)) * W.ly_mult;
  const stPen = (va.st_sc - vb.st_sc) * W.st_mult + (va.r_pen - vb.r_pen) * W.pen_mult;

  const sc = W.scale;
  const macroPts = sc * W.macro_w * macroNeut;
  const pbpPts = sc * W.pbp_w * pbpNeut;
  const hfaPts = sc * (W.macro_w * hfaMacro + W.pbp_w * hfaPbp);
  const clashPts = sc * clash;
  const qbPts = sc * qb;
  const trenchPts = sc * trench;
  const stPenPts = sc * stPen;
  const margin = macroPts + pbpPts + clashPts + qbPts + trenchPts + stPenPts + hfaPts;
  const winProbA = 1.0 / (1.0 + Math.exp(-margin / W.wp_scale));
  const spread = Math.round(-margin * 2.0) / 2.0;

  return {
    teamA: ta,
    teamB: tb,
    site,
    margin: roundN(margin, 2),
    spread: Object.is(spread, -0) ? 0 : spread,
    spreadText: formatModelSpread(Object.is(spread, -0) ? 0 : spread, ta.team, tb.team),
    winProbA: roundN(winProbA, 4),
    winProbB: roundN(1.0 - winProbA, 4),
    paceA: roundN(paceA, 1),
    paceB: roundN(paceB, 1),
    parts: {
      macro: roundN(macroPts, 2),
      pbp: roundN(pbpPts, 2),
      clash: roundN(clashPts, 2),
      clashSit: roundN(sc * clashSit, 2),
      clashDep: roundN(sc * clashDep, 2),
      trench: roundN(trenchPts, 2),
      qb: roundN(qbPts, 2),
      stPen: roundN(stPenPts, 2),
      hfa: roundN(hfaPts, 2),
    },
    offA,
    offB,
  };
}

function sumBuckets(games, sideKey) {
  const totals = BKTS.map(() => [0, 0, 0]);
  for (const g of games) {
    const arr = g[sideKey];
    if (!arr) continue;
    for (let i = 0; i < BKTS.length; i += 1) {
      const [pl, su, ep] = arr[i] || [0, 0, 0];
      totals[i][0] += pl;
      totals[i][1] += su;
      totals[i][2] += ep;
    }
  }
  return totals.map(([plays, succ, epa], i) => ({
    bkt: BKTS[i],
    label: BKT_LABEL[BKTS[i]],
    plays,
    succ,
    succPct: plays > 0 ? succ / plays : null,
    epa: plays > 0 ? epa / plays : null,
  }));
}

/**
 * Build a deep Common-Opponent situational comparison between Team A and Team B.
 *
 * @param {object} sitA  Contents of public/data/cfb/sit/<aId>.json
 * @param {object} sitB  Contents of public/data/cfb/sit/<bId>.json
 * @param {number} aId
 * @param {number} bId
 * @param {number|null} onlyOppId  Optional filter to inspect one specific shared opponent
 */
export function commonOpponentsReport(sitA, sitB, aId, bId, onlyOppId = null) {
  const gamesA = sitA?.games || [];
  const gamesB = sitB?.games || [];

  // Head-to-head games already played this season between A and B
  const headToHead = gamesA
    .filter((g) => g.opp_id === bId)
    .map((ga) => {
      const gb = gamesB.find((g) => g.gid === ga.gid) || null;
      return { gameA: ga, gameB: gb };
    });

  // Group by opponent id (excluding each other)
  const mapA = new Map();
  for (const g of gamesA) {
    if (g.opp_id === bId) continue;
    if (!mapA.has(g.opp_id)) mapA.set(g.opp_id, []);
    mapA.get(g.opp_id).push(g);
  }
  const mapB = new Map();
  for (const g of gamesB) {
    if (g.opp_id === aId) continue;
    if (!mapB.has(g.opp_id)) mapB.set(g.opp_id, []);
    mapB.get(g.opp_id).push(g);
  }

  const shared = [];
  for (const [oppId, listA] of mapA.entries()) {
    const listB = mapB.get(oppId);
    if (!listB) continue;
    // Most teams play each shared opponent once; pick the latest game for summary row while summing all meetings in situational buckets
    const ga = listA[listA.length - 1];
    const gb = listB[listB.length - 1];
    shared.push({
      oppId,
      opp: ga.opp,
      fbs: ga.fbs,
      gameA: ga,
      gameB: gb,
      gamesA: listA,
      gamesB: listB,
      marginDiff: ga.m - gb.m,
      ngDiff: ga.ng - gb.ng,
      offEpaDiff: ga.oe != null && gb.oe != null ? roundN(ga.oe - gb.oe, 3) : null,
      defEpaDiff: ga.de != null && gb.de != null ? roundN(gb.de - ga.de, 3) : null, // positive = A's defense allowed less EPA
    });
  }
  shared.sort((x, y) => (Number(y.fbs) - Number(x.fbs)) || x.opp.localeCompare(y.opp));

  const active = onlyOppId != null ? shared.filter((s) => s.oppId === onlyOppId) : shared;
  const flatA = active.flatMap((s) => s.gamesA);
  const flatB = active.flatMap((s) => s.gamesB);

  const offA = sumBuckets(flatA, 'o');
  const offB = sumBuckets(flatB, 'o');
  const defA = sumBuckets(flatA, 'df');
  const defB = sumBuckets(flatB, 'df');

  const offRows = BKTS.map((bkt, i) => ({
    bkt,
    label: BKT_LABEL[bkt],
    a: offA[i],
    b: offB[i],
    succDiff: offA[i].succPct != null && offB[i].succPct != null ? offA[i].succPct - offB[i].succPct : null,
    epaDiff: offA[i].epa != null && offB[i].epa != null ? offA[i].epa - offB[i].epa : null,
  }));
  const defRows = BKTS.map((bkt, i) => ({
    bkt,
    label: BKT_LABEL[bkt],
    a: defA[i],
    b: defB[i],
    // On defense, lower opponent success/EPA is better, so B - A > 0 means Team A's defense performed better
    succDiff: defA[i].succPct != null && defB[i].succPct != null ? defB[i].succPct - defA[i].succPct : null,
    epaDiff: defA[i].epa != null && defB[i].epa != null ? defB[i].epa - defA[i].epa : null,
  }));

  const avg = (arr, fn) => {
    const vals = arr.map(fn).filter((v) => v != null);
    return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
  };

  return {
    headToHead,
    shared,
    activeCount: active.length,
    summary: {
      avgMarginA: avg(active, (s) => s.gameA.m),
      avgMarginB: avg(active, (s) => s.gameB.m),
      avgNgA: avg(active, (s) => s.gameA.ng),
      avgNgB: avg(active, (s) => s.gameB.ng),
      avgOffEpaA: avg(active, (s) => s.gameA.oe),
      avgOffEpaB: avg(active, (s) => s.gameB.oe),
      avgDefEpaA: avg(active, (s) => s.gameA.de),
      avgDefEpaB: avg(active, (s) => s.gameB.de),
    },
    offRows,
    defRows,
  };
}
