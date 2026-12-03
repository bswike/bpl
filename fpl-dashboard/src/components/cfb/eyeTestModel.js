// Pure helpers for /cfb/model/fun (Eye-Test / Fun Model matchup clashes & watchability).

const roundN = (x, n) => {
  const f = 10 ** n;
  return Math.round(x * f) / f;
};

/**
 * Compare two teams from eye_test.json across the three Eye-Test pillars:
 *   1. Fun Offense & explosiveness
 *   2. Strip-Sack / Havoc Defense vs. opponent Protection
 *   3. Final-4-Minutes Closing DNA (Process Clutch vs. Outcome Clutch)
 */
export function eyeTestClash(eyeData, aId, bId) {
  if (!eyeData?.teams || !eyeData?.league) return null;
  const a = eyeData.teams.find((t) => t.team_id === aId);
  const b = eyeData.teams.find((t) => t.team_id === bId);
  if (!a || !b) return null;

  const lg = eyeData.league;

  // Expected havoc & sack rates in each direction (offense allowed + defense created - league baseline)
  const aDefHavVsB = a.adj_hav_def + b.adj_hav_off - lg.havoc_rate;
  const bDefHavVsA = b.adj_hav_def + a.adj_hav_off - lg.havoc_rate;
  const aDefSackVsB = a.adj_sack_def + b.adj_sack_off - lg.sack_rate;
  const bDefSackVsA = b.adj_sack_def + a.adj_sack_off - lg.sack_rate;

  // Watchability / Entertainment score (0-100): rewards combined Fun Offense, Havoc chaos, pace, and closeness
  const avgFun = 0.5 * (a.fun_z + b.fun_z);
  const avgHav = 0.5 * (a.havoc_z + b.havoc_z);
  const avgPaceZ = ((a.pace + b.pace) / 2 - 66.0) / 5.0;
  const closeBonus = Math.max(-0.8, 0.8 - Math.abs(a.power_rating - b.power_rating) / 14.0);
  const watchRaw = 55 + 15 * avgFun + 12 * avgHav + 5 * avgPaceZ + 8 * closeBonus;
  const watchability = Math.max(5, Math.min(99, roundN(watchRaw, 1)));

  // Chaos index: higher when both defenses create havoc and both teams have high volatility/boom
  const chaosRaw = 50 + 16 * avgHav + 8 * (0.5 * (a.game_sd + b.game_sd) - 14.0) / 3.0 + 6 * avgFun;
  const chaosIndex = Math.max(5, Math.min(99, roundN(chaosRaw, 1)));

  // Edge summaries (positive = favors Team A)
  const edges = {
    eyeGrade: roundN(a.eye_grade - b.eye_grade, 1),
    fun: roundN(a.fun_z - b.fun_z, 2),
    havocClash: roundN((aDefHavVsB - bDefHavVsA) * 100, 1), // pct pts of havoc rate advantage for A's D vs B's D
    sackClash: roundN((aDefSackVsB - bDefSackVsA) * 100, 1),
    procClutch: roundN(a.proc_clutch_z - b.proc_clutch_z, 2),
    twoMinA: roundN(a.off_2min - b.def_2min, 3), // A's 2-min off vs B's 2-min def
    twoMinB: roundN(b.off_2min - a.def_2min, 3),
    iceRunA: roundN((a.off_ice - b.def_ice) * 100, 1),
    iceRunB: roundN((b.off_ice - a.def_ice) * 100, 1),
  };

  return {
    a,
    b,
    watchability,
    chaosIndex,
    aDefHavVsB: roundN(aDefHavVsB, 4),
    bDefHavVsA: roundN(bDefHavVsA, 4),
    aDefSackVsB: roundN(aDefSackVsB, 4),
    bDefSackVsA: roundN(bDefSackVsA, 4),
    edges,
  };
}
