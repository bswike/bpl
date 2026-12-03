#!/usr/bin/env python3
"""Eye-Test / Fun Model pipeline for 2026 CFB (/cfb/model/fun).

    python3 cfb/pipeline/eye_test.py

Builds a standalone companion lens (cfb/data/json/eye_test.json) around the three
pillars people actually react to when watching big games:

  1. Fun Offense       — explosive runs, highlight yards, deep-shot aggression,
                         passing execution, Boom upside, tempo, 4th-down guts,
                         QB run dynamism, and overall offensive firepower.
  2. Strip-Sack Havoc  — opponent-adjusted defensive disruption (Sacks, TFL, QB
                         Hurries, Pass Deflections, Forced INTs) + defensive TDs,
                         paired with offensive protection (havoc allowed) so
                         matchups spotlight strip-sack & pass-rush clashes.
  3. Closing / Clutch  — separates repeatable Process Clutch (2-min passing Off &
                         Def, 4-min short-yardage clock-icing, FG/ST, penalty
                         discipline) from noisy Outcome Clutch (1-score W-L,
                         close-entering-Q4 record & Q4 margin, Q4 comebacks) to
                         flag Real Closers, Clutch Frauds, and Snakebitten teams.

Completely separate from power_model.py / power_model.json so the core predictive
Power Model stays pure.
"""
import datetime as dt
import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
DERIVED = ROOT / "data" / "derived"
BOX = ROOT / "data" / "box"
JSON_OUT = ROOT / "data" / "json"

SEASON = 2026
FCS_WEIGHT = 0.35


def zscore(arr: np.ndarray) -> np.ndarray:
    s = float(np.std(arr))
    if s < 1e-12:
        return np.zeros_like(arr)
    return (arr - float(np.mean(arr))) / s


def solve_od(off_ids, def_ids, y, w, home_flag, both_fbs, ix, N, lam=5.0):
    """Weighted Ridge Offense/Defense solver (positive O = higher rate for offense; positive D = higher rate allowed/created by defense)."""
    ok = (w > 0) & np.isfinite(y)
    oi = np.array([ix.get(int(t), N - 1) for t in off_ids[ok]])
    di = np.array([ix.get(int(t), N - 1) for t in def_ids[ok]])
    yk = y[ok].astype(float)
    wk = np.where(both_fbs[ok], w[ok].astype(float), w[ok].astype(float) * FCS_WEIGHT)
    hk = home_flag[ok].astype(float)
    mu = float(np.sum(wk * yk) / np.sum(wk))
    yc = yk - mu
    A = np.zeros((2 * N + 1, 2 * N + 1))
    b = np.zeros(2 * N + 1)
    for k in range(len(yc)):
        u, v, w0, y0, h0 = oi[k], N + di[k], wk[k], yc[k], hk[k]
        A[u, u] += w0
        A[v, v] += w0
        A[u, v] += w0
        A[v, u] += w0
        b[u] += w0 * y0
        b[v] += w0 * y0
        if h0 != 0:
            A[u, 2 * N] += w0 * h0
            A[2 * N, u] += w0 * h0
            A[v, 2 * N] += w0 * h0
            A[2 * N, v] += w0 * h0
            A[2 * N, 2 * N] += w0 * h0 * h0
            b[2 * N] += w0 * h0 * y0
    pen = lam * float(np.mean(wk))
    for i in range(N):
        A[i, i] += pen
        A[N + i, N + i] += pen
    A[2 * N, 2 * N] += 1e-3
    sol = np.linalg.solve(A, b)
    return sol[:N], sol[N:2 * N], mu


def archetype_for(fun_z: float, hav_z: float, proc_z: float, out_gap: float, pwr_rk: int, sd: float) -> tuple[str, str]:
    """Assign a plain-English team archetype badge and short explanation."""
    if fun_z >= 0.70 and hav_z >= 0.70:
        return "Avalanche", "Explosive offense + violent havoc defense — built to break big games open in bursts"
    if fun_z >= 0.85 and hav_z < 0.35:
        return "Fireworks", "High-voltage explosive offense; relies on outscoring opponents"
    if hav_z >= 1.00 and fun_z < 0.35:
        return "Wrecking Crew", "Relentless backfield disruption — sacks, TFLs, and strip-sack momentum flips"
    if proc_z >= 0.85 and fun_z >= 0.25 and hav_z >= 0.25:
        return "Complete Closer", "Dangerous across all three pillars — built for the final 4 minutes of a playoff game"
    if proc_z >= 0.85:
        return "Closer", "Methodical final-4-minute execution: 2-minute drills, clock-icing runs, and clean special teams"
    if out_gap >= 1.15:
        return "Tightrope", "Undefeated/hot in close games, but winning way more nail-biters than its 4-minute process predicts"
    if out_gap <= -1.15:
        return "Snakebitten", "Stronger final-4-minute process than its close-game record shows — brutal 1-score breaks"
    if pwr_rk <= 35 and fun_z < 0.0 and hav_z < 0.45:
        return "Grinder", "Wins cleanly on efficiency and fundamentals with low flash and low chaos"
    if sd >= 16.5:
        return "Chaos Agent", "Wild game-to-game ceiling and floor — capable of stunning upsets or baffling duds"
    return "Balanced", "No extreme lean toward flash, havoc, or chaos"


def main():
    sched = pd.read_csv(RAW / f"cfb_schedule_{SEASON}.csv", low_memory=False)
    done = sched[(sched.season_type == 2) & (sched.status_type_completed == True)].copy()  # noqa: E712
    done["gid"] = done.id.astype(int)
    done["week"] = done.week.astype(int)
    done["home_id"] = done.home_id.astype(int)
    done["away_id"] = done.away_id.astype(int)
    done["margin"] = done.home_score.astype(int) - done.away_score.astype(int)
    done["neutral"] = done.neutral_site.astype(bool)
    done_ids = set(done.gid)

    meta = json.loads((JSON_OUT / "meta.json").read_text())
    ts_df = pd.DataFrame(json.loads((JSON_OUT / "team_summary.json").read_text()))
    ts_by_id = ts_df.set_index("team_id").to_dict("index")
    pm = json.loads((JSON_OUT / "power_model.json").read_text())
    pm_by_id = {int(t["team_id"]): t for t in pm["teams"]}
    sig_by_id = {int(t["team_id"]): t for t in json.loads((JSON_OUT / "signals.json").read_text())["teams"]}

    fbs = sorted(pm_by_id.keys())
    fbs_set = set(fbs)
    ids_all = fbs + [-1]
    ix = {t: k for k, t in enumerate(ids_all)}
    N = len(ids_all)

    downs = pd.read_csv(DERIVED / "downs_by_game.csv")
    downs = downs[downs.game_id.isin(done_ids)]
    plays_by_side = downs.groupby(["game_id", "off_id", "def_id"])["plays"].sum().to_dict()

    # Rushing explosiveness & highlight yards (from rushing_by_game.csv)
    rush = pd.read_csv(DERIVED / "rushing_by_game.csv")
    rush = rush[rush.game_id.isin(done_ids)]
    rush_off = rush.groupby("off_id")[["att", "expl", "opp", "hilite_yds"]].sum()
    rush_def = rush.groupby("def_id")[["att", "expl", "opp", "hilite_yds"]].sum()

    # Defensive Boom allowed (EPA/play beyond success rate) from downs
    d_def = downs.groupby("def_id")[["plays", "succ", "epa"]].sum()
    d_def["succ_r"] = d_def.succ / d_def.plays
    d_def["epa_p"] = d_def.epa / d_def.plays
    # Linear fit across FBS defenses for expected EPA given success rate
    fbs_def = d_def.loc[d_def.index.isin(fbs_set)]
    slope_db, inter_db = np.polyfit(fbs_def.succ_r.to_numpy(), fbs_def.epa_p.to_numpy(), 1)
    def_boom_allowed = {
        int(tid): float(d_def.loc[tid, "epa_p"] - (slope_db * d_def.loc[tid, "succ_r"] + inter_db))
        for tid in fbs if tid in d_def.index
    }

    # Parse box scores for Defensive Havoc (SACKS, TFL, PD, QB HUR, TD, takeaways) AND Q4 / 1-score splits
    hav_rows = []
    q_rows = []
    for r in done.itertuples():
        gid = int(r.gid)
        d = json.loads((BOX / f"{gid % 2000}.json").read_text())[str(gid)]
        tstats = {row[0]: (row[1], row[2]) for row in d.get("team_stats", [])}
        pl = d.get("players", {})
        a_box, h_box = d["away"], d["home"]
        ids = [int(a_box["id"]), int(h_box["id"])]
        dcols = pl.get("defensive", {}).get("cols", [])
        ix_s = dcols.index("SACKS") + 2 if "SACKS" in dcols else None
        ix_t = dcols.index("TFL") + 2 if "TFL" in dcols else None
        ix_p = dcols.index("PD") + 2 if "PD" in dcols else None
        ix_h = dcols.index("QB HUR") + 2 if "QB HUR" in dcols else None
        ix_td = dcols.index("TD") + 2 if "TD" in dcols else None

        def pi(k: str, j: int) -> int:
            try:
                return int(tstats[k][j])
            except Exception:
                return 0

        for i, sname in enumerate(("away", "home")):
            def_id = ids[i]
            off_id = ids[1 - i]
            sacks = tfl = pd_ = hur = def_td = 0.0
            for row in pl.get("defensive", {}).get(sname, []):
                def fv(idx_):
                    if idx_ is None or idx_ >= len(row):
                        return 0.0
                    try:
                        return float(row[idx_])
                    except Exception:
                        return 0.0
                sacks += fv(ix_s)
                tfl += fv(ix_t)
                pd_ += fv(ix_p)
                hur += fv(ix_h)
                def_td += fv(ix_td)
            opp_fum = pi("Fumbles lost", 1 - i)
            opp_int = pi("Interceptions thrown", 1 - i)
            opp_to = pi("Turnovers", 1 - i)
            n_plays = plays_by_side.get((gid, off_id, def_id), 0)
            hf = 0.0 if r.neutral else (1.0 if off_id == int(r.home_id) else -1.0)
            if n_plays > 0:
                # Note: ESPN TFL includes sacks in college box scores; weight sacks extra for strip-sack / negative-yardage impact
                hav_score = sacks + tfl + pd_ + 0.5 * hur + opp_int
                press_score = sacks + 0.5 * hur + 0.5 * tfl
                hav_rows.append(dict(
                    gid=gid, week=int(r.week), off_id=off_id, def_id=def_id,
                    both_fbs=(off_id in fbs_set) and (def_id in fbs_set),
                    hf=hf, plays=n_plays,
                    sacks=sacks, tfl=tfl, pd=pd_, hur=hur, def_td=def_td,
                    opp_fum=opp_fum, opp_int=opp_int, opp_to=opp_to,
                    hav=hav_score, press=press_score,
                ))

        # Quarter-by-quarter score analysis
        if len(a_box["lines"]) >= 4 and len(h_box["lines"]) >= 4:
            al = [int(x) for x in a_box["lines"]]
            hl = [int(x) for x in h_box["lines"]]
            a_q3, h_q3 = sum(al[:3]), sum(hl[:3])
            a_q4, h_q4 = al[3], hl[3]
            a_tot, h_tot = int(a_box["score"]), int(h_box["score"])
            for tid, opp, q3_m, q4_m, fin_m in [
                (int(a_box["id"]), int(h_box["id"]), a_q3 - h_q3, a_q4 - h_q4, a_tot - h_tot),
                (int(h_box["id"]), int(a_box["id"]), h_q3 - a_q3, h_q4 - a_q4, h_tot - a_tot),
            ]:
                if tid in fbs_set:
                    q_rows.append(dict(
                        gid=gid, week=int(r.week), tid=tid, opp=opp,
                        q3_m=q3_m, q4_m=q4_m, fin_m=fin_m,
                        win=int(fin_m > 0),
                        one_score=int(abs(fin_m) <= 8),
                        close_q3=int(abs(q3_m) <= 10),
                        cb_q3=int(q3_m < 0 and fin_m > 0),
                        bl_q3=int(q3_m > 0 and fin_m < 0),
                    ))

    hdf = pd.DataFrame(hav_rows)
    qdf = pd.DataFrame(q_rows)

    # Opponent-adjusted Havoc, Sacks, TFL, Pass Rush Pressure (positive D = defense creates MORE havoc; positive O = offense ALLOWS more havoc!)
    O_hav, D_hav, mu_hav = solve_od(hdf.off_id.to_numpy(), hdf.def_id.to_numpy(), (hdf.hav / hdf.plays).to_numpy(), hdf.plays.to_numpy(), hdf.hf.to_numpy(), hdf.both_fbs.to_numpy(), ix, N, lam=4.5)
    O_sck, D_sck, mu_sck = solve_od(hdf.off_id.to_numpy(), hdf.def_id.to_numpy(), (hdf.sacks / hdf.plays).to_numpy(), hdf.plays.to_numpy(), hdf.hf.to_numpy(), hdf.both_fbs.to_numpy(), ix, N, lam=5.0)
    O_tfl, D_tfl, mu_tfl = solve_od(hdf.off_id.to_numpy(), hdf.def_id.to_numpy(), (hdf.tfl / hdf.plays).to_numpy(), hdf.plays.to_numpy(), hdf.hf.to_numpy(), hdf.both_fbs.to_numpy(), ix, N, lam=4.5)
    O_prs, D_prs, mu_prs = solve_od(hdf.off_id.to_numpy(), hdf.def_id.to_numpy(), (hdf.press / hdf.plays).to_numpy(), hdf.plays.to_numpy(), hdf.hf.to_numpy(), hdf.both_fbs.to_numpy(), ix, N, lam=4.5)

    # Empirical odd-vs-even week split-half receipts (transparency right on the page!)
    odd_h = hdf[hdf.week % 2 == 1].groupby("def_id")[["plays", "sacks", "tfl", "pd", "hur", "opp_int", "opp_fum", "opp_to", "hav", "press"]].sum()
    evn_h = hdf[hdf.week % 2 == 0].groupby("def_id")[["plays", "sacks", "tfl", "pd", "hur", "opp_int", "opp_fum", "opp_to", "hav", "press"]].sum()
    both_h = odd_h.index.intersection(evn_h.index).intersection(fbs_set)
    receipts = []
    for col, lbl, note in [
        ("tfl", "Tackles for loss / snap", "Repeatable front-seven violence"),
        ("hav", "Defensive havoc / snap", "Sacks + TFL + PD + 0.5·Hurries + INT"),
        ("press", "Pass-rush pressure / snap", "Sacks + 0.5·Hurries + 0.5·TFL"),
        ("sacks", "Sacks / snap", "Repeatable pass-rush disruption"),
        ("opp_int", "Interceptions forced / snap", "Ball-hawking secondary carries signal"),
        ("opp_to", "Total takeaways / snap", "Diluted by fumble-recovery luck"),
        ("opp_fum", "Fumbles recovered / snap", "Pure coin flip — who falls on the ball"),
    ]:
        rv = float(np.corrcoef(odd_h.loc[both_h, col] / odd_h.loc[both_h, "plays"], evn_h.loc[both_h, col] / evn_h.loc[both_h, "plays"])[0, 1])
        receipts.append({"metric": lbl, "split_half_r": round(rv, 3), "takeaway": note})

    # Add Q4 & 1-score split-half receipts
    odd_q = qdf[qdf.week % 2 == 1]
    evn_q = qdf[qdf.week % 2 == 0]
    for lbl, sub_o, sub_e, col, min_n, note in [
        ("1-score games win %", odd_q[odd_q.one_score == 1], evn_q[evn_q.one_score == 1], "win", 1, "Mostly coin-flip variance within a season"),
        ("Close-entering-Q4 margin", odd_q[odd_q.close_q3 == 1], evn_q[evn_q.close_q3 == 1], "q4_m", 2, "Scoreboard Q4 outcomes do not repeat on their own"),
    ]:
        o = sub_o.groupby("tid")[col].agg(["mean", "count"])
        e = sub_e.groupby("tid")[col].agg(["mean", "count"])
        b = o[o["count"] >= min_n].index.intersection(e[e["count"] >= min_n].index)
        rv = float(np.corrcoef(o.loc[b, "mean"], e.loc[b, "mean"])[0, 1])
        receipts.append({"metric": lbl, "split_half_r": round(rv, 3), "takeaway": note})

    # Per-team game-to-game volatility & single-game upside over Power Model expectation
    g_res = []
    for r in done.itertuples():
        if r.home_id not in fbs_set or r.away_id not in fbs_set:
            continue
        exp_m = pm_by_id[r.home_id]["power_rating"] - pm_by_id[r.away_id]["power_rating"] + (0.0 if r.neutral else 2.6)
        res = r.margin - exp_m
        g_res.append((r.home_id, res))
        g_res.append((r.away_id, -res))
    gdf = pd.DataFrame(g_res, columns=["tid", "res"])
    vol = gdf.groupby("tid")["res"].agg(sd="std", max_up="max", min_fl="min").to_dict("index")

    # Raw defensive & offensive havoc totals
    def_tot = hdf[hdf.def_id.isin(fbs_set)].groupby("def_id")[["plays", "sacks", "tfl", "pd", "hur", "def_td", "opp_int", "opp_fum", "opp_to", "hav", "press"]].sum()
    off_tot = hdf[hdf.off_id.isin(fbs_set)].groupby("off_id")[["plays", "sacks", "tfl", "hav", "press"]].sum()
    q_tot = qdf.groupby("tid").agg(
        os_w=("win", lambda s: int(s[qdf.loc[s.index, "one_score"] == 1].sum())),
        os_n=("one_score", "sum"),
        cq4_w=("win", lambda s: int(s[qdf.loc[s.index, "close_q3"] == 1].sum())),
        cq4_n=("close_q3", "sum"),
        cq4_m=("q4_m", lambda s: float(s[qdf.loc[s.index, "close_q3"] == 1].mean()) if (qdf.loc[s.index, "close_q3"] == 1).any() else 0.0),
        cb_q3=("cb_q3", "sum"),
        bl_q3=("bl_q3", "sum"),
    )

    # Assemble raw team feature rows
    raw_rows = []
    for tid in fbs:
        p = pm_by_id[tid]
        v = p["vec"]
        s = sig_by_id[tid]
        ts = ts_by_id[tid]
        u = ix[tid]
        dt_ = def_tot.loc[tid]
        ot_ = off_tot.loc[tid]
        qt_ = q_tot.loc[tid]

        ro = rush_off.loc[tid] if tid in rush_off.index else None
        rd = rush_def.loc[tid] if tid in rush_def.index else None
        expl_r = float(ro.expl / ro.att) if ro is not None and ro.att > 0 else 0.10
        hilite_ypo = float(ro.hilite_yds / ro.opp) if ro is not None and ro.opp > 0 else 5.0
        def_expl_allow = float(rd.expl / rd.att) if rd is not None and rd.att > 0 else 0.10

        deep_share = float(s["deep_share"]) if s["deep_share"] is not None else 0.12
        pass_exec = float(s["pass_exec"]) if s["pass_exec"] is not None else 0.0
        boom = float(s["boom"]) if s["boom"] is not None else 0.0
        pace = float(v["pace_o"])
        d4_go = float(s["d4_short_go_pct"]) if s["d4_short_go_pct"] is not None else 0.55
        qb_share = float(s["qb_share"]) if s["qb_share"] is not None else 0.15
        qb_epa = float(s["qb_epa"]) if s["qb_epa"] is not None else 0.0

        # Process Clutch ingredients (all opponent-adjusted!)
        off_2min = 0.5 * v["sit_O_e"]["med_pass"] + 0.5 * v["sit_O_e"]["long_pass"]
        def_2min = -0.5 * v["sit_D_e"]["med_pass"] - 0.5 * v["sit_D_e"]["long_pass"] + 0.35 * float(D_prs[u])
        off_ice = v["sit_O_s"]["short_run"]
        def_ice = -v["sit_D_s"]["short_run"]
        st_sc = float(v["st_sc"])
        pen_sc = float(v["r_pen"])

        os_w, os_n = int(qt_.os_w), int(qt_.os_n)
        os_l = os_n - os_w
        cq4_w, cq4_n = int(qt_.cq4_w), int(qt_.cq4_n)
        cq4_l = cq4_n - cq4_w
        cq4_m = float(qt_.cq4_m)
        cb_q3, bl_q3 = int(qt_.cb_q3), int(qt_.bl_q3)
        out_raw = (os_w - os_l) + 0.5 * (cb_q3 - bl_q3) + 0.08 * cq4_m

        raw_rows.append(dict(
            team_id=tid,
            team=p["team"],
            conference=ts["conference"],
            in_power_set=bool(ts["in_power_set"]),
            wins=int(ts["wins"]),
            losses=int(ts["losses"]),
            conf_w=ts.get("conf_w"),
            conf_l=ts.get("conf_l"),
            power_rank=int(p["power_rank"]),
            power_rating=float(p["power_rating"]),
            off_rating=float(p["off_rating"]),
            def_rating=float(p["def_rating"]),
            ap_rank=ts.get("ap_rank"),
            cfp_rank=ts.get("cfp_rank"),
            # Fun offense inputs
            expl_r=expl_r,
            hilite_ypo=hilite_ypo,
            deep_share=deep_share,
            pass_exec=pass_exec,
            boom=boom,
            pace=pace,
            d4_go=d4_go,
            qb_share=qb_share,
            qb_dyn=qb_share * max(qb_epa + 0.15, 0.0),
            # Havoc defense & protection inputs
            adj_hav_def=float(mu_hav + D_hav[u]),
            adj_hav_off=float(mu_hav + O_hav[u]),
            adj_sack_def=float(mu_sck + D_sck[u]),
            adj_sack_off=float(mu_sck + O_sck[u]),
            adj_tfl_def=float(mu_tfl + D_tfl[u]),
            adj_press_def=float(mu_prs + D_prs[u]),
            def_boom_allow=def_boom_allowed.get(tid, 0.0),
            def_expl_allow=def_expl_allow,
            sacks=round(float(dt_.sacks), 1),
            tfl=round(float(dt_.tfl), 1),
            pd=int(dt_.pd),
            hurries=int(dt_.hur),
            def_td=int(dt_.def_td),
            ints_forced=int(dt_.opp_int),
            fums_rec=int(dt_.opp_fum),
            takeaways=int(dt_.opp_to),
            def_plays=int(dt_.plays),
            sack_rate=float(dt_.sacks / dt_.plays),
            tfl_rate=float(dt_.tfl / dt_.plays),
            pd_rate=float(dt_.pd / dt_.plays),
            hur_rate=float(dt_.hur / dt_.plays),
            to_rate=float(dt_.opp_to / dt_.plays),
            off_sack_rate=float(ot_.sacks / ot_.plays),
            off_tfl_rate=float(ot_.tfl / ot_.plays),
            # Clutch inputs
            off_2min=off_2min,
            def_2min=def_2min,
            off_ice=off_ice,
            def_ice=def_ice,
            st_sc=st_sc,
            pen_sc=pen_sc,
            os_w=os_w,
            os_l=os_l,
            os_n=os_n,
            cq4_w=cq4_w,
            cq4_l=cq4_l,
            cq4_m=cq4_m,
            cb_q3=cb_q3,
            bl_q3=bl_q3,
            swing_net=int(s["swing_net"]) if s["swing_net"] is not None else 0,
            stress_wins=int(s["stress_wins"]) if s["stress_wins"] is not None else 0,
            luck=float(s["luck"]) if s["luck"] is not None else 0.0,
            out_raw=out_raw,
            # Volatility / ceiling
            game_sd=float(vol[tid]["sd"]) if tid in vol and pd.notna(vol[tid]["sd"]) else 14.0,
            max_upside=float(vol[tid]["max_up"]) if tid in vol and pd.notna(vol[tid]["max_up"]) else 0.0,
        ))

    df = pd.DataFrame(raw_rows)

    # Composite 3-pillar z-scores
    fun_raw = (
        0.24 * zscore(df.off_rating.to_numpy())
        + 0.18 * zscore(df.expl_r.to_numpy())
        + 0.16 * zscore(df.pass_exec.to_numpy())
        + 0.12 * zscore(df.deep_share.to_numpy())
        + 0.10 * zscore(df.boom.to_numpy())
        + 0.08 * zscore(df.pace.to_numpy())
        + 0.06 * zscore(df.d4_go.to_numpy())
        + 0.06 * zscore(df.qb_dyn.to_numpy())
    )
    hav_raw = (
        0.34 * zscore(df.adj_hav_def.to_numpy())
        + 0.22 * zscore(df.adj_sack_def.to_numpy())
        + 0.18 * zscore(df.adj_tfl_def.to_numpy())
        + 0.12 * zscore(df.pd_rate.to_numpy())
        + 0.08 * zscore(-df.def_boom_allow.to_numpy())
        + 0.06 * zscore(df.def_td.to_numpy())
    )
    prot_raw = -0.55 * zscore(df.adj_hav_off.to_numpy()) - 0.45 * zscore(df.adj_sack_off.to_numpy())
    proc_raw = (
        0.30 * zscore(df.off_2min.to_numpy())
        + 0.30 * zscore(df.def_2min.to_numpy())
        + 0.15 * zscore(df.off_ice.to_numpy())
        + 0.15 * zscore(df.st_sc.to_numpy())
        + 0.10 * zscore(df.pen_sc.to_numpy())
    )
    out_z = zscore(df.out_raw.to_numpy())

    df["fun_z"] = zscore(fun_raw)
    df["havoc_z"] = zscore(hav_raw)
    df["prot_z"] = zscore(prot_raw)
    df["proc_clutch_z"] = zscore(proc_raw)
    df["out_clutch_z"] = out_z
    df["clutch_gap"] = df.out_clutch_z - df.proc_clutch_z
    df["avalanche_z"] = zscore(0.5 * df.fun_z.to_numpy() + 0.5 * df.havoc_z.to_numpy())
    # Headline Eye-Test / Playoff DNA rating: 35% Fun Offense + 35% Strip-Sack Havoc + 30% Process Clutch
    df["eye_z"] = zscore(0.35 * df.fun_z.to_numpy() + 0.35 * df.havoc_z.to_numpy() + 0.30 * df.proc_clutch_z.to_numpy())
    # Scale to a clean 0-100 intuitive grade (mean 50, SD 16, clipped 5..99)
    df["eye_grade"] = np.clip(50.0 + 16.0 * df.eye_z, 5.0, 99.0)

    # Ranks
    for col, rcol in [
        ("eye_z", "eye_rank"),
        ("fun_z", "fun_rank"),
        ("havoc_z", "havoc_rank"),
        ("prot_z", "prot_rank"),
        ("proc_clutch_z", "clutch_rank"),
        ("avalanche_z", "avalanche_rank"),
    ]:
        df[rcol] = df[col].rank(ascending=False, method="min").astype(int)

    df = df.sort_values(["eye_rank", "power_rank", "team"]).reset_index(drop=True)

    teams_out = []
    for r in df.itertuples():
        arch, arch_desc = archetype_for(r.fun_z, r.havoc_z, r.proc_clutch_z, r.clutch_gap, r.power_rank, r.game_sd)
        teams_out.append({
            "team_id": int(r.team_id),
            "team": r.team,
            "conference": r.conference,
            "in_power_set": bool(r.in_power_set),
            "wins": int(r.wins),
            "losses": int(r.losses),
            "conf_w": None if pd.isna(r.conf_w) else int(r.conf_w),
            "conf_l": None if pd.isna(r.conf_l) else int(r.conf_l),
            "power_rank": int(r.power_rank),
            "power_rating": round(float(r.power_rating), 2),
            "ap_rank": None if pd.isna(r.ap_rank) else int(r.ap_rank),
            "cfp_rank": None if pd.isna(r.cfp_rank) else int(r.cfp_rank),
            "eye_rank": int(r.eye_rank),
            "eye_grade": round(float(r.eye_grade), 1),
            "eye_z": round(float(r.eye_z), 2),
            "eye_vs_pwr": int(r.power_rank - r.eye_rank),  # positive = Eye Test loves them MORE than Power Model
            "archetype": arch,
            "archetype_desc": arch_desc,
            "fun_rank": int(r.fun_rank),
            "fun_z": round(float(r.fun_z), 2),
            "havoc_rank": int(r.havoc_rank),
            "havoc_z": round(float(r.havoc_z), 2),
            "prot_rank": int(r.prot_rank),
            "prot_z": round(float(r.prot_z), 2),
            "clutch_rank": int(r.clutch_rank),
            "proc_clutch_z": round(float(r.proc_clutch_z), 2),
            "out_clutch_z": round(float(r.out_clutch_z), 2),
            "clutch_gap": round(float(r.clutch_gap), 2),
            "avalanche_rank": int(r.avalanche_rank),
            "avalanche_z": round(float(r.avalanche_z), 2),
            # Fun offense details
            "expl_r": round(float(r.expl_r), 4),
            "hilite_ypo": round(float(r.hilite_ypo), 2),
            "deep_share": round(float(r.deep_share), 4),
            "pass_exec": round(float(r.pass_exec), 3),
            "boom": round(float(r.boom), 3),
            "pace": round(float(r.pace), 1),
            "d4_go": round(float(r.d4_go), 3),
            "qb_share": round(float(r.qb_share), 4),
            # Havoc details
            "adj_hav_def": round(float(r.adj_hav_def), 4),
            "adj_hav_off": round(float(r.adj_hav_off), 4),
            "adj_sack_def": round(float(r.adj_sack_def), 4),
            "adj_sack_off": round(float(r.adj_sack_off), 4),
            "adj_tfl_def": round(float(r.adj_tfl_def), 4),
            "def_expl_allow": round(float(r.def_expl_allow), 4),
            "def_boom_allow": round(float(r.def_boom_allow), 3),
            "sacks": r.sacks,
            "tfl": r.tfl,
            "pd": r.pd,
            "hurries": r.hurries,
            "def_td": r.def_td,
            "ints_forced": r.ints_forced,
            "fums_rec": r.fums_rec,
            "takeaways": r.takeaways,
            "sack_rate": round(float(r.sack_rate), 4),
            "tfl_rate": round(float(r.tfl_rate), 4),
            "pd_rate": round(float(r.pd_rate), 4),
            "hur_rate": round(float(r.hur_rate), 4),
            "to_rate": round(float(r.to_rate), 4),
            "off_sack_rate": round(float(r.off_sack_rate), 4),
            "off_tfl_rate": round(float(r.off_tfl_rate), 4),
            # Clutch details
            "off_2min": round(float(r.off_2min), 3),
            "def_2min": round(float(r.def_2min), 3),
            "off_ice": round(float(r.off_ice), 4),
            "def_ice": round(float(r.def_ice), 4),
            "st_sc": round(float(r.st_sc), 3),
            "pen_sc": round(float(r.pen_sc), 1),
            "os_w": r.os_w,
            "os_l": r.os_l,
            "cq4_w": r.cq4_w,
            "cq4_l": r.cq4_l,
            "cq4_m": round(float(r.cq4_m), 1),
            "cb_q3": r.cb_q3,
            "bl_q3": r.bl_q3,
            "swing_net": r.swing_net,
            "stress_wins": r.stress_wins,
            "luck": round(float(r.luck), 2),
            "game_sd": round(float(r.game_sd), 1),
            "max_upside": round(float(r.max_upside), 1),
        })

    payload = {
        "season": SEASON,
        "games_through": meta["games_through"],
        "built_at_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "league": {
            "havoc_rate": round(float(mu_hav), 4),
            "sack_rate": round(float(mu_sck), 4),
            "tfl_rate": round(float(mu_tfl), 4),
        },
        "receipts": receipts,
        "teams": teams_out,
    }
    (JSON_OUT / "eye_test.json").write_text(json.dumps(payload, separators=(",", ":"), allow_nan=False))

    print(f"eye_test.json: {len(teams_out)} teams written.")
    print("Top 12 Eye-Test / Playoff DNA:")
    for t in teams_out[:12]:
        print(
            f"  #{t['eye_rank']:2d} {t['team']:16s} Grade {t['eye_grade']:4.1f} [{t['archetype']:15s}] "
            f"| Fun#{t['fun_rank']:3d} ({t['fun_z']:+.2f}) Hav#{t['havoc_rank']:3d} ({t['havoc_z']:+.2f}) "
            f"Clu#{t['clutch_rank']:3d} ({t['proc_clutch_z']:+.2f}) | Pwr#{t['power_rank']:3d}"
        )


if __name__ == "__main__":
    main()
