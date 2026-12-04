// Power Model in the browser: the projected margin for any two FBS teams, from the team rows of
// power_model.json, with the same arithmetic as cfb/pipeline/power_model.py (predict). Also the descriptive
// matchup tables (8 down-and-distance x run/pass buckets, 4 throw depths) and the common-opponents comparison,
// none of which is part of the projection.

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

// erf to about 1e-7 (Abramowitz & Stegun 7.1.26), for the normal-curve win probability
function erf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}

/** Chance of winning for a side projected to win by `margin` points, when projections miss by `sd` points (one standard deviation). */
export function winProbability(margin, sd) {
  return 0.5 * (1 + erf(margin / sd / Math.SQRT2));
}

/**
 * Project a matchup between Team A and Team B: rating gap plus the home edge.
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
  const va = ta.vec;
  const vb = tb.vec;
  const hf = site === 'homeA' ? 1.0 : site === 'homeB' ? -1.0 : 0.0;

  const parts = {
    results: roundN(ta.results_part - tb.results_part, 2),
    plays: roundN(ta.plays_part - tb.plays_part, 2),
    prior: roundN(ta.prior_part - tb.prior_part, 2),
    hfa: roundN(hf * metaM.home_edge, 2) + 0, // + 0: no negative zero
  };
  const margin = roundN(parts.results + parts.plays + parts.prior + parts.hfa, 2);
  const spread = Math.round(-margin * 2.0) / 2.0 + 0;
  const winProbA = roundN(winProbability(margin, metaM.sd), 4);

  // Unit against unit, for the descriptive tables
  function evalOff(vo, vd) {
    const battles = [];
    for (const s of SITS) {
      for (const kind of ['run', 'pass']) {
        const bkt = `${s}_${kind}`;
        const passRate = vo.pr[s];
        const lgPassRate = metaM.lg_pass_rate[s];
        battles.push({
          sit: s,
          kind,
          bkt,
          label: BKT_LABEL[bkt],
          callRate: kind === 'pass' ? passRate : 1.0 - passRate,
          lgCallRate: kind === 'pass' ? lgPassRate : 1.0 - lgPassRate,
          offSucc: metaM.sit_mu_s[bkt] + vo.sit_O_s[bkt],
          defSucc: metaM.sit_mu_s[bkt] + vd.sit_D_s[bkt],
          expSucc: metaM.sit_mu_s[bkt] + vo.sit_O_s[bkt] + vd.sit_D_s[bkt],
          lgSucc: metaM.sit_mu_s[bkt],
          edgeSucc: vo.sit_O_s[bkt] + vd.sit_D_s[bkt],
          offEpa: metaM.sit_mu_e[bkt] + vo.sit_O_e[bkt],
          defEpa: metaM.sit_mu_e[bkt] + vd.sit_D_e[bkt],
          expEpa: metaM.sit_mu_e[bkt] + vo.sit_O_e[bkt] + vd.sit_D_e[bkt],
          lgEpa: metaM.sit_mu_e[bkt],
          edgeEpa: vo.sit_O_e[bkt] + vd.sit_D_e[bkt],
        });
      }
    }
    const depths = DEPTHS.map((d) => ({
      depth: d,
      label: DEPTH_SHORT[d],
      throwShare: vo.dep_w[d],
      lgThrowShare: metaM.lg_dep_w[d],
      offEpa: metaM.dep_mu[d] + vo.dep_O[d],
      defEpa: metaM.dep_mu[d] + vd.dep_D[d],
      expEpa: metaM.dep_mu[d] + vo.dep_O[d] + vd.dep_D[d],
      lgEpa: metaM.dep_mu[d],
      edgeEpa: vo.dep_O[d] + vd.dep_D[d],
    }));
    return { battles, depths };
  }

  return {
    teamA: ta,
    teamB: tb,
    site,
    margin,
    spread,
    spreadText: formatModelSpread(spread, ta.team, tb.team),
    winProbA,
    winProbB: roundN(1.0 - winProbA, 4),
    paceA: roundN(0.5 * va.pace_o + 0.5 * vb.pace_d, 1),
    paceB: roundN(0.5 * vb.pace_o + 0.5 * va.pace_d, 1),
    parts,
    offA: evalOff(va, vb),
    offB: evalOff(vb, va),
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
