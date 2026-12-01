#!/usr/bin/env python3
"""Signals: second-order numbers worked out from the tables the site already has (current season).

    python pipeline/signals.py      # after build.py and resume.py

Writes data/json/signals.json:

    {season, games_through, fpi_as_of, constants, par, fits, depth, short_yardage, noise, carry_over, luck_carry,
     columns, teams: [{team_id, team, ...one value per signal}]}

Nothing here reads play-by-play. Every number is arithmetic on team_summary, resume, downs_offense,
tendencies_neutral, passing_offense and rushing_offense, plus the past seasons in data/history for the carry-over
table and the per-game downs cache in data/derived for short yardage by exact distance. The definitions follow "Signal in the Noise", a write-up made from the site's own pages on 2026-11-30, checked
against the tables and corrected where its text and its numbers disagreed (docs/methodology.md, "Signals").

Record against play
- Margin record: games / (1 + e^(-NG margin / 10)). Ten points of non-garbage margin per game multiply the odds
  of winning a game by e. Fitted on every season since 2007 the best scale is 10.4; 10 fits as well.
- Clock record: games / (1 + e^(-(lead% - trail%) / 35)). Same curve, on the share of time ahead minus behind.
- Played-like wins: the mean of the two. Luck: wins minus played-like wins.

Leaks and luck in the play calling
- First-down leak: the gap between pass and run success on 1st and 10, times the share of neutral 1st-and-10
  snaps spent on the worse of the two.
- Third-down luck: third-down conversion rate minus the rate the team's first-and-10 success predicts (a straight
  line fitted across FBS each build).
- Boom: EPA per play minus what the success rate predicts (same kind of line), so what big plays add.
- Short-yardage pass tax: on 3rd or 4th down with 1-2 to go, each pass play is charged the FBS gap between run
  and pass conversion at that distance, and the total is spread over the team's short-yardage snaps. League gaps,
  not the team's own: on about 34 runs and 9 pass plays a team's own gap is noise.

Passing
- Mix and execution split a team's EPA per attempt against the average FBS team: mix is what its choice of
  depths is worth at average results, execution what its results are worth at its own depths. They add up.
- Behind-line cost: the share of throws at or behind the line times how much less they return than the team's
  other throws. Those throws are screens, swing passes and checkdowns together, so this is not a screen count.
- Padded deep completion rate: the 20+ yard completion rate with league-average attempts added, as many as it
  takes for half of what is left to be signal (the noise table's ballast).

How far to trust a rate (the noise table): the spread chance alone would produce at each team's sample, as a
share of the spread seen across teams. Ballast = typical sample x noise / (1 - noise).
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from schema import SCHEMA  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
JSON = ROOT / "data" / "json"
DERIVED = ROOT / "data" / "derived"
SEASON = 2026
MARGIN_SCALE = 10.0      # points of non-garbage margin per game that multiply the odds of winning by e
CLOCK_SCALE = 35.0       # points of (lead% - trail%) that do the same
TIERS = [1, 2, 3, 4]     # 247 talent tiers: 1-25, 26-50, 51-75, 76+ (FCS opponents count in the last)
DEPTHS = ["behind", "short", "mid", "deep"]
MIN_PASS_EPA_FOR_SHARE = 0.05   # below this EPA per attempt "share of passing value from deep throws" means nothing
SHORT_DOWNS, SHORT_TO_GO = (3, 4), (1, 2)   # short yardage: 3rd or 4th down with 1 or 2 to go

# rate stats for the noise table: (key, label, table, rate column, sample column)
NOISE = [
    ("neutral_pass", "Neutral pass rate", "tendencies_neutral", "pass_pct", "plays"),
    ("success", "Success rate, all plays", "downs_offense", "succ_pct", "plays"),
    ("rush_success", "Rush success rate", "rushing_offense", "succ_pct", "att"),
    ("completion", "Completion %, all throws", "passing_offense", "cmp_pct", "att"),
    ("win_pct", "Win %", "team_summary", "win_pct", "games"),
    ("run_4", "Runs of 4+ yards %", "rushing_offense", "opp_pct", "att"),
    ("run_10", "Runs of 10+ yards %", "rushing_offense", "expl_pct", "att"),
    ("stuff", "Stuff rate", "rushing_offense", "stuff_pct", "att"),
    ("third_down", "3rd-down conversion %", "downs_offense", "d3_conv_pct", "d3_plays"),
    ("cmp_short", "Completion %, 1-9 yards", "passing_offense", "short_cmp_pct", "short_att"),
    ("cmp_deep", "Completion %, 20+ yards", "passing_offense", "deep_cmp_pct", "deep_att"),
    ("cmp_behind", "Completion %, behind the line", "passing_offense", "behind_cmp_pct", "behind_att"),
    ("cmp_mid", "Completion %, 10-19 yards", "passing_offense", "mid_cmp_pct", "mid_att"),
    ("fourth_go", "Go rate, 4th and 1-2 (neutral)", "tendencies_neutral", "d4_short_go_pct", "d4_short_n"),
    ("short_yardage", "Short-yardage conversion %", "rushing_offense", "short_conv_pct", "short_att"),
    ("short_pass", "Pass rate, 3rd/4th and 1-2", "signals", "short_pass_rate", "short_n"),
]
# season-level stats for the carry-over table: (key, label)
CARRY = [("ng_margin_pg", "Non-garbage margin"), ("margin_pg", "Margin"), ("avg_lead", "Average lead"), ("lead_pct", "Lead %"),
         ("win_pct", "Win %"), ("luck", "Luck")]


def table(name):
    rows = json.loads((JSON / f"{name}.json").read_text())
    return pd.DataFrame(rows["teams"] if isinstance(rows, dict) else rows)


def expected_wins(games, x, scale):
    return games / (1 + np.exp(-x / scale))


def line(x, y):
    """Least-squares straight line y = a + b x; returns (a, b)."""
    b, a = np.polyfit(x, y, 1)
    return float(a), float(b)


def noise_row(key, label, rate, n):
    """How much of the spread in a rate across teams chance alone would produce, and the ballast that follows."""
    ok = rate.notna() & (n > 0)
    rate, n = rate[ok].astype(float), n[ok].astype(float)
    chance = float((rate * (1 - rate) / n).mean())
    seen = float(rate.var(ddof=1))
    share = min(chance / seen, 1.0) if seen > 0 else 1.0
    typical = float(n.median())
    return {"key": key, "label": label, "teams": int(len(rate)), "sample": round(typical), "league_rate": round(float((rate * n).sum() / n.sum()), 4),
            "noise": round(share, 3), "ballast": round(typical * share / (1 - share)) if share < 0.95 else None}


def short_yardage(fbs):
    """Runs against pass plays on 3rd or 4th down with 1 or 2 to go, from the per-game downs cache.

    Returns (league rows, per-team frame, each team's third-down snaps among them). A league row is one distance:
    how often each kind of play converted there and the gap between them. A team's tax charges each of its pass
    plays the league gap at that distance and spreads the total over all its short-yardage snaps: the conversion
    rate it gave up by throwing, if its plays work like everyone's.
    """
    d = pd.read_csv(DERIVED / "downs_by_game.csv")
    d = d[d.off_id.isin(fbs) & d.down.isin(SHORT_DOWNS) & d.dist.isin(SHORT_TO_GO)]
    league, charge = [], {}
    for to_go, g in d.groupby("dist"):
        run, thrown = g[g.is_pass == 0], g[g.is_pass == 1]
        run_conv, pass_conv = float(run.succ.sum() / run.plays.sum()), float(thrown.succ.sum() / thrown.plays.sum())
        charge[to_go] = max(run_conv - pass_conv, 0.0)        # no charge at a distance where passes convert as often
        league.append({"to_go": int(to_go), "runs": int(run.plays.sum()), "passes": int(thrown.plays.sum()),
                       "pass_rate": round(float(thrown.plays.sum() / g.plays.sum()), 4), "run_conv": round(run_conv, 4),
                       "pass_conv": round(pass_conv, 4), "gap": round(run_conv - pass_conv, 4)})
    thrown = d[d.is_pass == 1]
    team = pd.DataFrame({"short_n": d.groupby("off_id").plays.sum()})
    team["passes"] = thrown.groupby("off_id").plays.sum()
    team["charged"] = (thrown.plays * thrown.dist.map(charge)).groupby(thrown.off_id).sum()
    team = team.fillna({"passes": 0, "charged": 0.0})
    team["short_pass_rate"] = team.passes / team.short_n
    team["short_pass_tax"] = team.charged / team.short_n
    return league, team, d[d.down == 3].groupby("off_id").plays.sum()


def carry_over(seasons):
    """Year-to-year repeat of season-level stats, averaged over every pair of consecutive seasons."""
    s = seasons.dropna(subset=["ng_margin_pg", "lead_pct"]).copy()
    s["games"] = s.wins + s.losses
    s = s[s.games >= 8]
    s["win_pct"] = s.wins / s.games
    played = (expected_wins(1, s.ng_margin_pg, MARGIN_SCALE) + expected_wins(1, (s.lead_pct - s.trail_pct) * 100, CLOCK_SCALE)) / 2
    s["luck"] = (s.win_pct - played) * s.games
    pairs = s.merge(s.assign(season=s.season - 1), on=["team_id", "season"], suffixes=("", "_next"))
    r = lambda a, b: float(np.corrcoef(a, b)[0, 1])  # noqa: E731
    out = []
    for key, label in CARRY:
        by_pair = [(r(q[key], q[f"{key}_next"]), r(q[key], q.win_pct_next) ** 2) for _, q in pairs.groupby("season")]
        out.append({"key": key, "label": label, "pairs": len(by_pair), "repeats_r": round(float(np.mean([x[0] for x in by_pair])), 3),
                    "next_win_pct_r2": round(float(np.mean([x[1] for x in by_pair])), 3)})
    better = sum(r(q.ng_margin_pg, q.win_pct_next) ** 2 > r(q.win_pct, q.win_pct_next) ** 2 for _, q in pairs.groupby("season"))
    fifth = pairs.groupby("season").luck.transform(lambda x: pd.qcut(x, 5, labels=False))
    top, bottom = pairs[fifth == 4], pairs[fifth == 0]
    luck = {
        "first_season": int(pairs.season.min()), "last_season": int(pairs.season.max()) + 1, "team_seasons": int(len(pairs)),
        "pairs_where_margin_beat_record": int(better), "pairs": int(pairs.season.nunique()),
        "luckiest_fifth": {"win_pct": round(float(top.win_pct.mean()), 3), "next_win_pct": round(float(top.win_pct_next.mean()), 3),
                           "won_less_next": round(float((top.win_pct_next < top.win_pct).mean()), 3)},
        "unluckiest_fifth": {"win_pct": round(float(bottom.win_pct.mean()), 3), "next_win_pct": round(float(bottom.win_pct_next.mean()), 3),
                             "won_more_next": round(float((bottom.win_pct_next > bottom.win_pct).mean()), 3)},
        "note": "Past seasons include bowls. Before 2007 a fifth of games have no play-by-play, so margins and luck from those years are rougher.",
    }
    return out, luck


def main():
    meta = json.loads((JSON / "meta.json").read_text())
    t = table("team_summary").set_index("team_id")
    resume = json.loads((JSON / "resume.json").read_text())
    res = pd.DataFrame([{k: v for k, v in x.items() if k != "games"} for x in resume["teams"]]).set_index("id").reindex(t.index)
    assert resume["games_through"] == meta["games_through"], "resume.json is from an older build; run pipeline/resume.py first"
    downs, tend = table("downs_offense").set_index("team_id").reindex(t.index), table("tendencies_neutral").set_index("team_id").reindex(t.index)
    passing, rushing = table("passing_offense").set_index("team_id").reindex(t.index), table("rushing_offense").set_index("team_id").reindex(t.index)
    games = t.wins + t.losses
    s = pd.DataFrame(index=t.index)
    s["team"] = t.team

    # ---------------------------------------------------------------- record against play
    s["xw_margin"] = expected_wins(games, t.ng_margin_pg, MARGIN_SCALE)
    s["xw_clock"] = expected_wins(games, (t.lead_pct - t.trail_pct) * 100, CLOCK_SCALE)
    s["played_like"] = (s.xw_margin + s.xw_clock) / 2
    s["luck"] = t.wins - s.played_like
    s["stress_wins"] = t.wins - t.games_never_trailed
    s["swing_games"] = t.comeback_wins_10 + t.blown_leads_10
    s["swing_net"] = t.comeback_wins_10 - t.blown_leads_10
    s["gti"] = t.margin_pg - t.ng_margin_pg
    early_slope = float((t.avg_lead * t.margin_pg).sum() / (t.margin_pg ** 2).sum())   # average lead per point of final margin
    s["early_edge"] = t.avg_lead - early_slope * t.margin_pg

    # ---------------------------------------------------------------- resume and roster
    won = {(a, b): int(t[t.talent_tier == a][f"vs_talent_t{b}_w"].sum()) for a in TIERS for b in TIERS}
    lost = {(a, b): int(t[t.talent_tier == a][f"vs_talent_t{b}_l"].sum()) for a in TIERS for b in TIERS}
    par = {k: (won[k] / (won[k] + lost[k]) if won[k] + lost[k] else 0.5) for k in won}
    s["par_wins"] = sum((t[f"vs_talent_t{b}_w"] + t[f"vs_talent_t{b}_l"]) * t.talent_tier.map(lambda a, b=b: par[(a, b)]) for b in TIERS)
    s["wins_vs_par"] = t.wins - s.par_wins
    s["top_talent_games"] = t.vs_talent_t1_w + t.vs_talent_t1_l
    s["expired_ranked_wins"] = t.vs_ap_ranked_w - t.vs_cur_ranked_w
    s["fpi"], s["fpi_rank"], s["sor_rank"], s["sos_rank"] = res.fpi, res.fpi_rank, res.sor, res.sos
    s["fpi_minus_sor"] = res.fpi_rank - res.sor
    s["fpi_less_garbage"] = res.fpi - s.gti
    s["fpi_less_garbage_rank"] = s.fpi_less_garbage.rank(ascending=False, method="min")

    # ---------------------------------------------------------------- play calling
    run1, pass1, rate1 = downs.d1_10_run_succ_pct, downs.d1_10_pass_succ_pct, tend.d1_10_pass_pct
    s["d1_run_succ"], s["d1_pass_succ"], s["d1_pass_rate"] = run1, pass1, rate1
    s["first_down_better"] = np.where(pass1 >= run1, "pass", "run")
    s["first_down_leak"] = np.where(pass1 >= run1, (pass1 - run1) * (1 - rate1), (run1 - pass1) * rate1)   # gap x share of snaps on the worse play
    s["d4_short_n"], s["d4_short_go_pct"] = tend.d4_short_n, tend.d4_short_go_pct
    short_league, short, short_third = short_yardage(set(t.index))
    assert (short_third.reindex(t.index).fillna(0) == downs.d3_short_run_plays + downs.d3_short_pass_plays).all(), \
        "the downs cache and downs_offense.json count different plays; run pipeline/build.py first"
    short = short.reindex(t.index)
    s["short_n"], s["short_pass_rate"], s["short_pass_tax"] = short.short_n, short.short_pass_rate, short.short_pass_tax
    third_a, third_b = line((run1 + pass1) / 2, downs.d3_conv_pct)
    s["d3_conv_pct"] = downs.d3_conv_pct
    s["d3_expected"] = third_a + third_b * (run1 + pass1) / 2
    s["third_down_luck"] = downs.d3_conv_pct - s.d3_expected
    boom_a, boom_b = line(downs.succ_pct, downs.epa)
    s["succ_pct"], s["epa"] = downs.succ_pct, downs.epa
    s["boom"] = downs.epa - (boom_a + boom_b * downs.succ_pct)

    # ---------------------------------------------------------------- passing: where against how well
    share = {b: passing[f"{b}_share"] for b in DEPTHS}
    epa = {b: passing[f"{b}_epa"].fillna(0) for b in DEPTHS}        # a depth a team never threw to has no EPA and no weight
    lg_share = {b: float(share[b].mean()) for b in DEPTHS}
    lg_epa = {b: float(passing[f"{b}_epa"].mean()) for b in DEPTHS}
    charted_epa = sum(share[b] * epa[b] for b in DEPTHS)             # EPA per attempt over the throws with a depth
    s["pass_epa"] = passing.epa
    s["pass_mix"] = sum((share[b] - lg_share[b]) * lg_epa[b] for b in DEPTHS)
    s["pass_exec"] = sum(share[b] * (epa[b] - lg_epa[b]) for b in DEPTHS)
    assert np.allclose(s.pass_mix + s.pass_exec, charted_epa - sum(lg_share[b] * lg_epa[b] for b in DEPTHS), atol=1e-9)
    other = passing.depth_att - passing.behind_att
    other_epa = sum(epa[b] * passing[f"{b}_att"] for b in DEPTHS[1:]) / other
    s["behind_share"], s["behind_epa"] = passing.behind_share, passing.behind_epa
    s["behind_cost"] = passing.behind_share * (other_epa - passing.behind_epa)
    tables = {"team_summary": t.assign(games=games), "tendencies_neutral": tend, "downs_offense": downs, "rushing_offense": rushing, "passing_offense": passing,
              "signals": s}
    noise = [noise_row(key, label, tables[tname][rate], tables[tname][n]) for key, label, tname, rate, n in NOISE]
    deep = next(r for r in noise if r["key"] == "cmp_deep")
    assert deep["ballast"], "deep completion rate is all noise this build; the padded rate has no ballast to use"
    s["deep_share"], s["deep_att"], s["deep_cmp_pct"] = passing.deep_share, passing.deep_att, passing.deep_cmp_pct
    s["deep_cmp_padded"] = (passing.deep_cmp_pct.fillna(0) * passing.deep_att + deep["ballast"] * deep["league_rate"]) / (passing.deep_att + deep["ballast"])
    s["deep_epa_share"] = (share["deep"] * epa["deep"] / charted_epa).where(charted_epa >= MIN_PASS_EPA_FOR_SHARE)

    # ---------------------------------------------------------------- rushing: the line or the runner
    z = lambda x: (x - x.mean()) / x.std(ddof=0)  # noqa: E731
    s["line_ypc"], s["hilite_ypo"] = rushing.line_ypc, rushing.hilite_ypo
    s["runner_minus_line"] = z(rushing.hilite_ypo) - z(rushing.line_ypc)
    s["qb_share"], s["qb_epa"], s["back_epa"] = rushing.qb_share, rushing.qb_epa, rushing.back_epa
    s["qb_carry_value"] = rushing.qb_share * rushing.qb_epa.fillna(0)                 # EPA per team carry that quarterback runs add
    s["back_carry_value"] = (1 - rushing.qb_share) * rushing.back_epa.fillna(0)

    # ---------------------------------------------------------------- past seasons: what carries over
    past = pd.DataFrame(json.loads((ROOT / "data" / "history" / "team_seasons.json").read_text()))
    keep = ["team_id", "season", "wins", "losses", "ng_margin_pg", "margin_pg", "avg_lead", "lead_pct", "trail_pct"]
    carry, luck_carry = carry_over(pd.concat([past[keep], t.reset_index().assign(season=SEASON)[keep]]))

    # ---------------------------------------------------------------- write
    places = {"xw_margin": 2, "xw_clock": 2, "played_like": 2, "luck": 2, "gti": 2, "early_edge": 2, "par_wins": 2, "wins_vs_par": 2, "fpi_less_garbage": 1,
              "first_down_leak": 4, "short_pass_rate": 4, "short_pass_tax": 4, "d3_expected": 4, "third_down_luck": 4, "boom": 3, "pass_mix": 3, "pass_exec": 3, "behind_cost": 3, "deep_cmp_padded": 4,
              "deep_epa_share": 3, "runner_minus_line": 2, "qb_carry_value": 3, "back_carry_value": 3}
    for c, n in places.items():
        s[c] = s[c].astype(float).round(n)
    for c in ("stress_wins", "swing_games", "swing_net", "short_n", "top_talent_games", "expired_ranked_wins", "fpi_rank", "sor_rank", "sos_rank", "fpi_minus_sor", "fpi_less_garbage_rank", "d4_short_n", "deep_att"):
        s[c] = s[c].astype("Int64")
    assert abs(float(s.luck.sum())) < 0.15 * len(s), "luck no longer nets out near zero across FBS; the curves' scales need refitting"
    assert (s.swing_games >= 0).all() and (s.stress_wins >= 0).all() and (s.expired_ranked_wins >= 0).all()
    rows = s.reset_index().rename(columns={"index": "team_id"})
    undocumented = [c for c in rows.columns if c not in SCHEMA["signals"]]
    assert not undocumented, f"signals: add descriptions for {undocumented} to pipeline/schema.py"
    out = {
        "season": SEASON, "games_through": meta["games_through"], "fpi_as_of": resume.get("fpi_as_of"),
        "constants": {"margin_scale": MARGIN_SCALE, "clock_scale": CLOCK_SCALE, "early_edge_slope": round(early_slope, 3),
                      "luck_sd": round(float(s.luck.std()), 2)},
        "par": {"tiers": ["1-25", "26-50", "51-75", "76+"],
                "win_rate": [[round(par[(a, b)], 3) for b in TIERS] for a in TIERS], "record": [[f"{won[(a, b)]}-{lost[(a, b)]}" for b in TIERS] for a in TIERS]},
        "fits": {"third_down": {"intercept": round(third_a, 4), "per_point_of_first_down_success": round(third_b, 3)},
                 "boom": {"intercept": round(boom_a, 3), "epa_per_point_of_success": round(boom_b / 100, 4)}},
        "depth": {b: {"share": round(lg_share[b], 3), "epa": round(lg_epa[b], 3), "cmp": round(float(passing[f"{b}_cmp_pct"].mean()), 3)} for b in DEPTHS},
        "short_yardage": short_league,
        "noise": sorted(noise, key=lambda r: r["noise"]), "carry_over": carry, "luck_carry": luck_carry,
        "columns": {c: SCHEMA["signals"][c] for c in rows.columns},
        "teams": json.loads(rows.to_json(orient="records")),
    }
    (JSON / "signals.json").write_text(json.dumps(out, indent=1, allow_nan=False))
    top = s.sort_values("luck", ascending=False)
    print(f"signals.json: {len(rows)} teams, {len(rows.columns) - 2} signals; luck sd {out['constants']['luck_sd']} wins; "
          f"luckiest {top.team.iloc[0]} {top.luck.iloc[0]:+.1f}, unluckiest {top.team.iloc[-1]} {top.luck.iloc[-1]:+.1f}")


if __name__ == "__main__":
    main()
