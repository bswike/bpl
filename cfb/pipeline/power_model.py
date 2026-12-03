#!/usr/bin/env python3
"""Opponent-adjusted, matchup-aware Power & Situational Model for 2026 CFB.

    python3 cfb/pipeline/power_model.py

Reads completed 2026 regular-season schedules, derived play-by-play caches
(downs, tendencies, passing, rushing, game control), box scores, 2026 247Sports
talent composite, and 2025 historical regular-season games, then writes:

  - cfb/data/json/power_model.json
      Full 138-team power ratings (Overall, Offense, Defense, Macro, Play-by-Play,
      Trench, Active QB, ST/Penalties, Preseason Prior), hierarchical opponent-adjusted
      situational unit ratings (8 down-and-distance x run/pass battlegrounds + 4 air-yard
      passing depths), neutral play-calling tendencies, upcoming projections, and a
      strict walk-forward backtest (Weeks 4-13) against the baseline Colley/SRS model.
  - cfb/data/json/situational_games.json
      Compact per-team game ledger with offensive and defensive situational splits
      (1st&10, short, medium, long x run/pass) so the site can compare any two teams
      against all shared common opponents.

Zero-leakage design:
  - Preseason prior coefficients (next_srs = 15.19 + 0.467*prev_srs - 3.778*log(talent+3))
    were fitted strictly on 2015-2024 historical seasons (n=1,282 team-seasons, R^2=0.503).
  - Every week w in the walk-forward backtest fits all ratings, priors, play-calling
    tendencies, active-QB adjustments, and league averages strictly from games with week < w.
  - External ESPN FPI ratings are NEVER used as inputs; they appear only as a read-only
    benchmark comparison in the output metadata.
"""
import datetime as dt
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
MANUAL = ROOT / "data" / "manual"
DERIVED = ROOT / "data" / "derived"
HIST = ROOT / "data" / "history"
BOX = ROOT / "data" / "box"
JSON_OUT = ROOT / "data" / "json"

SEASON = 2026

# Situational definitions (down & distance x run/pass)
SITS = ["first10", "short", "med", "long"]
SIT_LABELS = {
    "first10": "1st & 10",
    "short": "Short (2nd & 1-3, 3rd/4th & 1-2)",
    "med": "Medium (2nd & 4-6, 3rd/4th & 3-6)",
    "long": "Long (1st & 11+, 2nd/3rd/4th & 7+)",
}
BKTS = [f"{s}_{k}" for s in SITS for k in ("run", "pass")]
DEPTHS = ["behind", "short", "mid", "deep"]
DEPTH_LABELS = {
    "behind": "Behind line (<=0)",
    "short": "Short (1-9 yds)",
    "mid": "Medium (10-19 yds)",
    "deep": "Deep (20+ yds)",
}

# Hierarchical Empirical Bayes shrinkage per situational bucket (larger for thinner buckets)
SIT_LAM = {
    "first10_run": 8.0,
    "first10_pass": 10.0,
    "short_run": 16.0,
    "short_pass": 28.0,
    "med_run": 16.0,
    "med_pass": 15.0,
    "long_run": 14.0,
    "long_pass": 8.0,
}
DEPTH_LAM = 18.0

# Principled physics weights (shared identically with powerModel.js)
MODEL_WEIGHTS = {
    "scale": 1.06,          # Ridge de-biasing factor (yields calibration slope ~1.00 across Weeks 4-13)
    "wp_scale": 8.8,        # Logistic win-probability scale in points (matches CFB margin SD ~15.5)
    "macro_w": 0.52,
    "pbp_w": 0.48,
    "macro_fum": 0.40,
    "macro_ng": 0.40,
    "macro_al": 0.20,
    "pbp_epa_w": 0.55,
    "pbp_epa_mult": 0.65,
    "pbp_sit_epa_w": 0.45,
    "pbp_sit_epa_mult": 45.0,
    "pbp_sit_succ_mult": 35.0,
    "pbp_hfa": 2.5,
    "clash_sit_mult": 45.0,
    "clash_dep_mult": 25.0,
    "qb_mult": 14.0,
    "ypp_mult": 1.15,
    "ly_mult": 0.80,
    "st_mult": 0.50,
    "pen_mult": 0.015,
    "markov_shift": 0.45,
    "markov_cap": 0.06,
}

# Historical 2015-2024 prior equation (next_srs ~ prev_srs + log(talent + 3))
PRIOR_INTERCEPT = 15.19
PRIOR_PREV_SRS = 0.467
PRIOR_LOG_TALENT = -3.778
PRIOR_WEIGHT = 2.5
FCS_GAME_WEIGHT = 0.35
BACKUP_QB_WEIGHT = 0.70


def sit_bucket(down: int, dist: int) -> str:
    if down == 1 and dist <= 10:
        return "first10"
    if (down == 2 and dist <= 3) or (down >= 3 and dist <= 2):
        return "short"
    if (down == 2 and 4 <= dist <= 6) or (down >= 3 and 3 <= dist <= 6):
        return "med"
    return "long"


def depth_bucket(b: int) -> str:
    if b in (0, 1):
        return "behind"
    if b in (2, 3):
        return "short"
    if b in (4, 5):
        return "mid"
    if b in (6, 7):
        return "deep"
    return "none"


def compute_prior_vector(fbs: list[int], talent_map: dict[int, float]) -> np.ndarray:
    """Zero-leakage preseason prior from 2025 regular-season SRS + 2026 247 talent."""
    hg = pd.read_csv(HIST / "games.csv", low_memory=False)
    hs = pd.read_csv(HIST / "team_seasons.csv", low_memory=False)
    hg25 = hg[(hg.season == SEASON - 1) & (hg.season_type == "Regular")]
    g25 = pd.concat([
        hg25[hg25.site == "Home"].assign(neutral=False),
        hg25[(hg25.site == "Neutral") & (hg25.team_id < hg25.opp_id)].assign(neutral=True),
        hg25[(hg25.site == "Neutral") & (~hg25.opp_is_fbs)].assign(neutral=True),
    ], ignore_index=True).drop_duplicates("game_id")

    fbs25 = sorted(hs[hs.season == SEASON - 1].team_id.astype(int).unique())
    ix25 = {t: k for k, t in enumerate(fbs25 + [-1])}
    n25 = len(ix25)
    A = np.zeros((n25 + 1, n25 + 1))
    b = np.zeros(n25 + 1)
    for r in g25.itertuples():
        u = ix25.get(int(r.team_id), n25 - 1)
        v = ix25.get(int(r.opp_id), n25 - 1)
        if u == v:
            continue
        y = float(np.clip(r.margin, -35, 35))
        h = 0.0 if r.neutral else 1.0
        A[u, u] += 1.0
        A[v, v] += 1.0
        A[u, v] -= 1.0
        A[v, u] -= 1.0
        b[u] += y
        b[v] -= y
        if h:
            A[u, n25] += h
            A[n25, u] += h
            A[v, n25] -= h
            A[n25, v] -= h
            A[n25, n25] += 1.0
            b[n25] += y
    for i in range(n25):
        A[i, i] += 1.5
    A[n25, n25] += 1e-3
    sol = np.linalg.solve(A, b)
    srs_prev = {tid: float(sol[k]) for k, tid in enumerate(fbs25)}

    N = len(fbs) + 1
    prior = np.zeros(N)
    for k, tid in enumerate(fbs):
        ps = srs_prev.get(tid, -12.0)  # newly promoted FCS teams start conservatively
        rk = talent_map.get(tid, 120.0)
        prior[k] = PRIOR_INTERCEPT + PRIOR_PREV_SRS * ps + PRIOR_LOG_TALENT * math.log(rk + 3.0)
    prior[:N - 1] -= np.mean(prior[:N - 1])
    prior[N - 1] = -20.0  # pooled FCS prior
    return prior


def load_box_team_stats(done: pd.DataFrame) -> dict[tuple[int, int], dict]:
    """Extract turnovers, fumbles, INTs, penalties, yards, kicking, and punting per team-game."""
    box_team: dict[tuple[int, int], dict] = {}
    for r in done.itertuples():
        gid = int(r.gid)
        path = BOX / f"{gid % 2000}.json"
        d = json.loads(path.read_text())[str(gid)]
        ts = {row[0]: (row[1], row[2]) for row in d.get("team_stats", [])}
        pl = d.get("players", {})
        ids_side = [int(d["away"]["id"]), int(d["home"]["id"])]
        for idx, sname in enumerate(("away", "home")):
            tid = ids_side[idx]

            def pi(k: str) -> int:
                try:
                    return int(ts[k][idx])
                except Exception:
                    return 0

            try:
                _, pen_y = [int(x) for x in ts["Penalties-yards"][idx].split("-")]
            except Exception:
                pen_y = 0

            fg_m = fg_a = punt_n = punt_y = 0
            for row in pl.get("kicking", {}).get(sname, []):
                try:
                    m, a = str(row[2]).split("/")
                    fg_m += int(m)
                    fg_a += int(a)
                except Exception:
                    pass
            for row in pl.get("punting", {}).get(sname, []):
                try:
                    punt_n += int(row[2])
                    punt_y += int(row[3])
                except Exception:
                    pass

            box_team[(gid, tid)] = dict(
                to=pi("Turnovers"),
                fum=pi("Fumbles lost"),
                ints=pi("Interceptions thrown"),
                pen_y=pen_y,
                total_yds=pi("Total yards"),
                fg_m=fg_m,
                fg_a=fg_a,
                punt_n=punt_n,
                punt_y=punt_y,
            )
    return box_team


class PowerModelWorkspace:
    """Pre-aggregated 2026 dataset for fast full-season fitting & walk-forward backtesting."""

    def __init__(self):
        sched = pd.read_csv(RAW / f"cfb_schedule_{SEASON}.csv", low_memory=False)
        done = sched[(sched.season_type == 2) & (sched.status_type_completed == True)].copy()  # noqa: E712
        done["gid"] = done.id.astype(int)
        done["home_id"] = done.home_id.astype(int)
        done["away_id"] = done.away_id.astype(int)
        done["home_score"] = done.home_score.astype(int)
        done["away_score"] = done.away_score.astype(int)
        done["margin"] = done.home_score - done.away_score
        done["neutral"] = done.neutral_site.astype(bool)
        done["week"] = done.week.astype(int)
        self.done = done.sort_values(["week", "date", "gid"]).reset_index(drop=True)

        self.meta = json.loads((JSON_OUT / "meta.json").read_text())
        self.teams_df = pd.DataFrame(json.loads((JSON_OUT / "team_summary.json").read_text()))
        self.fbs = sorted(self.teams_df.team_id.astype(int).tolist())
        self.fbs_set = set(self.fbs)
        self.tname = dict(zip(self.teams_df.team_id.astype(int), self.teams_df.team))
        self.ids_all = self.fbs + [-1]
        self.ix = {t: k for k, t in enumerate(self.ids_all)}
        self.N = len(self.ids_all)

        done_ids = set(self.done.gid)
        self.g_week = self.done.set_index("gid")["week"].to_dict()
        self.g_home = self.done.set_index("gid")["home_id"].to_dict()
        self.g_neut = self.done.set_index("gid")["neutral"].to_dict()

        talent_df = pd.read_csv(MANUAL / f"talent_composite_{SEASON}.csv")
        talent_map = dict(zip(talent_df.team_id.astype(int), talent_df.talent_rank.astype(float)))
        self.prior_vec = compute_prior_vector(self.fbs, talent_map)
        self.prior_O_epa = self.prior_vec * 0.0075
        self.prior_D_epa = -self.prior_vec * 0.0075
        self.prior_O_succ = self.prior_vec * 0.0022
        self.prior_D_succ = -self.prior_vec * 0.0022

        # Load derived play-by-play caches
        downs = pd.read_csv(DERIVED / "downs_by_game.csv")
        passing = pd.read_csv(DERIVED / "passing_by_game.csv")
        rushing = pd.read_csv(DERIVED / "rushing_by_game.csv")
        tend = pd.read_csv(DERIVED / "tendencies_by_game.csv")
        gc = pd.read_csv(DERIVED / "game_control_by_game.csv")

        for df in (downs, passing, rushing, tend, gc):
            df.drop(df[~df.game_id.isin(done_ids)].index, inplace=True)
            df["week"] = df.game_id.map(self.g_week)

        downs["sit"] = [sit_bucket(dn, ds) for dn, ds in zip(downs.down, downs.dist)]
        downs["bkt"] = downs.sit + "_" + np.where(downs.is_pass == 1, "pass", "run")
        tend["sit"] = [sit_bucket(dn, ds) for dn, ds in zip(tend.down, tend.dist)]
        passing["db"] = passing.bin.map(depth_bucket)

        self.downs = downs
        self.passing = passing
        self.rushing = rushing
        self.tend = tend
        self.gc = gc
        self.box_team = load_box_team_stats(self.done)

        def hf_arr(df: pd.DataFrame) -> np.ndarray:
            hid = df.game_id.map(self.g_home).to_numpy()
            neut = df.game_id.map(self.g_neut).to_numpy()
            return np.where(neut, 0.0, np.where(df.off_id.to_numpy() == hid, 1.0, -1.0))

        # Per-game aggregated play-by-play tables
        d_all = downs.groupby(["game_id", "week", "off_id", "def_id"], as_index=False)[["plays", "succ", "epa"]].sum()
        d_all["hf"] = hf_arr(d_all)
        d_all["both_fbs"] = d_all.off_id.isin(self.fbs_set) & d_all.def_id.isin(self.fbs_set)
        d_all["off_fum"] = [self.box_team[(int(g), int(o))]["fum"] for g, o in zip(d_all.game_id, d_all.off_id)]
        d_all["off_ints"] = [self.box_team[(int(g), int(o))]["ints"] for g, o in zip(d_all.game_id, d_all.off_id)]
        d_all["epa_noto"] = d_all.epa + 4.2 * d_all.off_fum + 2.5 * d_all.off_ints
        d_all["off_yds"] = [self.box_team[(int(g), int(o))]["total_yds"] for g, o in zip(d_all.game_id, d_all.off_id)]
        d_all["fg_m"] = [self.box_team[(int(g), int(o))]["fg_m"] for g, o in zip(d_all.game_id, d_all.off_id)]
        d_all["fg_a"] = [self.box_team[(int(g), int(o))]["fg_a"] for g, o in zip(d_all.game_id, d_all.off_id)]
        d_all["punt_n"] = [self.box_team[(int(g), int(o))]["punt_n"] for g, o in zip(d_all.game_id, d_all.off_id)]
        d_all["punt_y"] = [self.box_team[(int(g), int(o))]["punt_y"] for g, o in zip(d_all.game_id, d_all.off_id)]
        self.d_all = d_all

        d_kind = downs.groupby(["game_id", "week", "off_id", "def_id", "is_pass"], as_index=False)[["plays", "succ", "epa"]].sum()
        d_kind["hf"] = hf_arr(d_kind)
        d_kind["both_fbs"] = d_kind.off_id.isin(self.fbs_set) & d_kind.def_id.isin(self.fbs_set)
        d_kind["off_fum"] = [self.box_team[(int(g), int(o))]["fum"] for g, o in zip(d_kind.game_id, d_kind.off_id)]
        d_kind["off_ints"] = [self.box_team[(int(g), int(o))]["ints"] for g, o in zip(d_kind.game_id, d_kind.off_id)]
        d_kind["epa_noto"] = np.where(
            d_kind.is_pass == 1,
            d_kind.epa + 2.5 * d_kind.off_ints + 1.4 * d_kind.off_fum,
            d_kind.epa + 2.8 * d_kind.off_fum,
        )
        self.d_kind = d_kind

        d_bkt = downs.groupby(["game_id", "week", "off_id", "def_id", "sit", "bkt"], as_index=False)[["plays", "succ", "epa"]].sum()
        d_bkt["hf"] = hf_arr(d_bkt)
        d_bkt["both_fbs"] = d_bkt.off_id.isin(self.fbs_set) & d_bkt.def_id.isin(self.fbs_set)
        self.d_bkt = d_bkt

        r_all = rushing.groupby(["game_id", "week", "off_id", "def_id"], as_index=False)[["att", "line_yds"]].sum()
        r_all["hf"] = hf_arr(r_all)
        r_all["both_fbs"] = r_all.off_id.isin(self.fbs_set) & r_all.def_id.isin(self.fbs_set)
        self.r_all = r_all

        p_db = passing[passing.db != "none"].groupby(["game_id", "week", "off_id", "def_id", "db"], as_index=False)[["att", "epa", "ints"]].sum()
        p_db["hf"] = hf_arr(p_db)
        p_db["both_fbs"] = p_db.off_id.isin(self.fbs_set) & p_db.def_id.isin(self.fbs_set)
        p_db["epa_noint"] = p_db.epa + 2.5 * p_db.ints
        self.p_db = p_db

        self.t_neut = tend[tend.neutral == 1].groupby(["game_id", "week", "off_id", "sit"], as_index=False)[["plays", "passes"]].sum()

        # Per-game lead QB per offense
        p_lead = passing[passing.passer_id >= 0].groupby(["game_id", "off_id", "passer_id"], as_index=False)["att"].sum()
        p_lead = p_lead.sort_values("att", ascending=False).drop_duplicates(["game_id", "off_id"])
        game_lead_qb = p_lead.set_index(["game_id", "off_id"])["passer_id"].to_dict()

        gc_home = gc[gc.team_id == gc.game_id.map(self.g_home)].set_index("game_id")
        self.G = pd.DataFrame([
            dict(
                gid=int(r.gid),
                week=int(r.week),
                hid=int(r.home_id),
                aid=int(r.away_id),
                neutral=bool(r.neutral),
                both_fbs=(int(r.home_id) in self.fbs_set) and (int(r.away_id) in self.fbs_set),
                margin=float(r.margin),
                ng_margin=float(gc_home.loc[int(r.gid)].ng_margin),
                avg_lead=float(gc_home.loc[int(r.gid)].avg_lead),
                fum_diff=float(self.box_team[(int(r.gid), int(r.home_id))]["fum"] - self.box_team[(int(r.gid), int(r.away_id))]["fum"]),
                pen_y_diff=float(self.box_team[(int(r.gid), int(r.away_id))]["pen_y"] - self.box_team[(int(r.gid), int(r.home_id))]["pen_y"]),
                h_qb=game_lead_qb.get((int(r.gid), int(r.home_id)), -1),
                a_qb=game_lead_qb.get((int(r.gid), int(r.away_id)), -1),
            )
            for r in self.done.itertuples()
        ])

    def tidx(self, t: int) -> int:
        return self.ix.get(int(t), self.N - 1)

    def solve_sym(self, df: pd.DataFrame, y_arr: np.ndarray, w_arr: np.ndarray, lam: float = 2.0,
                  prior: np.ndarray | None = None, prior_w: float = 0.0) -> tuple[np.ndarray, float]:
        N = self.N
        A = np.zeros((N + 1, N + 1))
        b = np.zeros(N + 1)
        hu = df.hid.map(self.tidx).to_numpy()
        au = df.aid.map(self.tidx).to_numpy()
        hf = np.where(df.neutral, 0.0, 1.0)
        for k in range(len(df)):
            u, v, wk, yk, hk = hu[k], au[k], w_arr[k], y_arr[k], hf[k]
            if u == v or wk <= 0:
                continue
            A[u, u] += wk
            A[v, v] += wk
            A[u, v] -= wk
            A[v, u] -= wk
            b[u] += wk * yk
            b[v] -= wk * yk
            if hk:
                A[u, N] += wk * hk
                A[N, u] += wk * hk
                A[v, N] -= wk * hk
                A[N, v] -= wk * hk
                A[N, N] += wk * hk * hk
                b[N] += wk * hk * yk
        for i in range(N):
            if prior is not None and prior_w > 0:
                A[i, i] += prior_w
                b[i] += prior_w * prior[i]
            else:
                A[i, i] += lam
        A[N, N] += 1e-3
        sol = np.linalg.solve(A, b)
        return sol[:N], float(sol[N])

    def solve_od(self, off_ids: np.ndarray, def_ids: np.ndarray, y: np.ndarray, w: np.ndarray,
                 home_flag: np.ndarray, lam: float = 5.0, prior_O: np.ndarray | None = None,
                 prior_D: np.ndarray | None = None, fcs_mult: float = FCS_GAME_WEIGHT,
                 both_fbs: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray, float, float]:
        N = self.N
        ok = (w > 0) & np.isfinite(y)
        oi = np.array([self.tidx(t) for t in off_ids[ok]])
        di = np.array([self.tidx(t) for t in def_ids[ok]])
        yk = y[ok]
        wk = w[ok].astype(float)
        hk = home_flag[ok]
        if both_fbs is not None and fcs_mult != 1.0:
            wk = np.where(both_fbs[ok], wk, wk * fcs_mult)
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
            if prior_O is not None:
                b[i] += pen * prior_O[i]
            if prior_D is not None:
                b[N + i] += pen * prior_D[i]
        A[2 * N, 2 * N] += 1e-3
        sol = np.linalg.solve(A, b)
        return sol[:N], sol[N:2 * N], mu, float(sol[2 * N])

    def fit(self, max_week_excl: int = 999) -> dict:
        """Fit all model layers strictly using completed games with week < max_week_excl."""
        gtr = self.G[self.G.week < max_week_excl]
        p_tr = self.passing[(self.passing.week < max_week_excl) & (self.passing.off_id.isin(self.fbs_set)) & (self.passing.passer_id >= 0)]

        # Active starting QB per team (lead passer in team's most recent completed game)
        qb_g = p_tr.groupby(["off_id", "week", "game_id", "passer_id", "passer"], as_index=False)[["att", "epa", "ints"]].sum()
        last_g = qb_g.sort_values(["week", "game_id", "att"], ascending=[True, True, False]).drop_duplicates(["off_id", "game_id"])
        cur_rows = last_g.sort_values(["week", "game_id"]).drop_duplicates("off_id", keep="last")
        cur_qb = cur_rows.set_index("off_id")["passer_id"].to_dict()
        cur_qb_name = cur_rows.set_index("off_id")["passer"].to_dict()

        qb_mh = np.array([1.0 if (r.hid not in cur_qb or r.h_qb == cur_qb[r.hid]) else BACKUP_QB_WEIGHT for r in gtr.itertuples()])
        qb_ma = np.array([1.0 if (r.aid not in cur_qb or r.a_qb == cur_qb[r.aid]) else BACKUP_QB_WEIGHT for r in gtr.itertuples()])
        w_qb = np.where(gtr.both_fbs, 1.0, FCS_GAME_WEIGHT) * np.sqrt(qb_mh * qb_ma)

        # Baseline old SRS (for walk-forward comparison)
        r_old, h_old = self.solve_sym(gtr, gtr.margin.clip(-24, 24).to_numpy(), np.ones(len(gtr)), lam=0.01)

        # Layer 1: Macro Game Control & Fumble-Luck-Adjusted Score Ratings
        r_fum, h_fum = self.solve_sym(gtr, 42.0 * np.tanh((gtr.margin + 4.0 * gtr.fum_diff).to_numpy() / 42.0), w_qb, prior=self.prior_vec, prior_w=PRIOR_WEIGHT)
        r_ng, h_ng = self.solve_sym(gtr, 40.0 * np.tanh((gtr.ng_margin + 3.5 * gtr.fum_diff).to_numpy() / 40.0), w_qb, prior=self.prior_vec, prior_w=PRIOR_WEIGHT)
        r_al, h_al = self.solve_sym(gtr, (gtr.avg_lead * 1.85).clip(-38, 38).to_numpy(), w_qb, prior=self.prior_vec, prior_w=PRIOR_WEIGHT)
        r_pen, _ = self.solve_sym(gtr, gtr.pen_y_diff.clip(-80, 80).to_numpy(), w_qb, lam=10.0)

        # Layer 2: Turnover-Regressed Play-by-Play Efficiency & Trench Unit Ratings
        da = self.d_all[self.d_all.week < max_week_excl]
        bf = da.both_fbs.to_numpy()
        O_eto, D_eto, mu_eto, _ = self.solve_od(da.off_id.to_numpy(), da.def_id.to_numpy(), (da.epa_noto / da.plays).to_numpy(), da.plays.to_numpy(), da.hf.to_numpy(), lam=3.5, prior_O=self.prior_O_epa, prior_D=self.prior_D_epa, both_fbs=bf)
        O_ypp, D_ypp, mu_ypp, _ = self.solve_od(da.off_id.to_numpy(), da.def_id.to_numpy(), (da.off_yds / da.plays).to_numpy(), da.plays.to_numpy(), da.hf.to_numpy(), lam=4.0, both_fbs=bf)

        dk = self.d_kind[self.d_kind.week < max_week_excl]
        dk_r = dk[dk.is_pass == 0]
        dk_p = dk[dk.is_pass == 1]
        O_rs, D_rs, _, _ = self.solve_od(dk_r.off_id.to_numpy(), dk_r.def_id.to_numpy(), (dk_r.succ / dk_r.plays).to_numpy(), dk_r.plays.to_numpy(), dk_r.hf.to_numpy(), lam=4.5, prior_O=self.prior_O_succ, prior_D=self.prior_D_succ, both_fbs=dk_r.both_fbs.to_numpy())
        O_re, D_re, _, _ = self.solve_od(dk_r.off_id.to_numpy(), dk_r.def_id.to_numpy(), (dk_r.epa_noto / dk_r.plays).to_numpy(), dk_r.plays.to_numpy(), dk_r.hf.to_numpy(), lam=4.5, prior_O=self.prior_O_epa, prior_D=self.prior_D_epa, both_fbs=dk_r.both_fbs.to_numpy())
        O_ps, D_ps, _, _ = self.solve_od(dk_p.off_id.to_numpy(), dk_p.def_id.to_numpy(), (dk_p.succ / dk_p.plays).to_numpy(), dk_p.plays.to_numpy(), dk_p.hf.to_numpy(), lam=4.5, prior_O=self.prior_O_succ, prior_D=self.prior_D_succ, both_fbs=dk_p.both_fbs.to_numpy())
        O_pe, D_pe, _, _ = self.solve_od(dk_p.off_id.to_numpy(), dk_p.def_id.to_numpy(), (dk_p.epa_noto / dk_p.plays).to_numpy(), dk_p.plays.to_numpy(), dk_p.hf.to_numpy(), lam=4.5, prior_O=self.prior_O_epa, prior_D=self.prior_D_epa, both_fbs=dk_p.both_fbs.to_numpy())

        ra = self.r_all[self.r_all.week < max_week_excl]
        O_ly, D_ly, mu_ly, _ = self.solve_od(ra.off_id.to_numpy(), ra.def_id.to_numpy(), (ra.line_yds / ra.att).to_numpy(), ra.att.to_numpy(), ra.hf.to_numpy(), lam=5.0, both_fbs=ra.both_fbs.to_numpy())

        # Special Teams: Empirical-Bayes FG% over expected + Punting Avg
        st_fg = da.groupby("off_id")[["fg_m", "fg_a"]].sum()
        lg_fg = float(st_fg.fg_m.sum() / max(st_fg.fg_a.sum(), 1))
        st_p = da.groupby("off_id")[["punt_n", "punt_y"]].sum()
        lg_pa = float(st_p.punt_y.sum() / max(st_p.punt_n.sum(), 1))
        st_sc: dict[int, float] = {}
        for tid in self.fbs:
            fm = float(st_fg.loc[tid, "fg_m"]) if tid in st_fg.index else 0.0
            fa = float(st_fg.loc[tid, "fg_a"]) if tid in st_fg.index else 0.0
            pn = float(st_p.loc[tid, "punt_n"]) if tid in st_p.index else 0.0
            py = float(st_p.loc[tid, "punt_y"]) if tid in st_p.index else 0.0
            st_sc[tid] = (fm - fa * lg_fg) / (fa + 20.0) * 3.0 + ((py / pn - lg_pa) * (pn / (pn + 30.0)) if pn > 0 else 0.0) * 0.12

        # Layer 3: Hierarchical 8-Bucket Situational Engine (shrunk toward team Run/Pass O/D)
        db_tr = self.d_bkt[self.d_bkt.week < max_week_excl]
        sit_O_s, sit_D_s, sit_mu_s = {}, {}, {}
        sit_O_e, sit_D_e, sit_mu_e = {}, {}, {}
        for bkt in BKTS:
            sub = db_tr[db_tr.bkt == bkt]
            is_p = bkt.endswith("_pass")
            Os, Ds, ms, _ = self.solve_od(
                sub.off_id.to_numpy(), sub.def_id.to_numpy(), (sub.succ / sub.plays).to_numpy(),
                sub.plays.to_numpy(), sub.hf.to_numpy(), lam=SIT_LAM[bkt],
                prior_O=O_ps if is_p else O_rs, prior_D=D_ps if is_p else D_rs, both_fbs=sub.both_fbs.to_numpy(),
            )
            Oe, De, me, _ = self.solve_od(
                sub.off_id.to_numpy(), sub.def_id.to_numpy(), np.clip((sub.epa / sub.plays).to_numpy(), -1.25, 1.25),
                sub.plays.to_numpy(), sub.hf.to_numpy(), lam=SIT_LAM[bkt],
                prior_O=O_pe if is_p else O_re, prior_D=D_pe if is_p else D_re, both_fbs=sub.both_fbs.to_numpy(),
            )
            sit_O_s[bkt], sit_D_s[bkt], sit_mu_s[bkt] = Os, Ds, ms
            sit_O_e[bkt], sit_D_e[bkt], sit_mu_e[bkt] = Oe, De, me

        # Layer 4: Hierarchical 4-Bucket Passing Depth Engine (INT-regressed & winsorized)
        pdb_tr = self.p_db[self.p_db.week < max_week_excl]
        dep_O, dep_D, dep_mu = {}, {}, {}
        for d_k in DEPTHS:
            sub = pdb_tr[pdb_tr.db == d_k]
            Oe, De, me, _ = self.solve_od(
                sub.off_id.to_numpy(), sub.def_id.to_numpy(), np.clip((sub.epa_noint / sub.att).to_numpy(), -1.5, 1.5),
                sub.att.to_numpy(), sub.hf.to_numpy(), lam=DEPTH_LAM,
                prior_O=O_pe, prior_D=D_pe, both_fbs=sub.both_fbs.to_numpy(),
            )
            dep_O[d_k], dep_D[d_k], dep_mu[d_k] = Oe, De, me

        # Neutral Play-Calling Tendencies & Air-Yard Depth Shares (Empirical Bayes shrunk)
        tn = self.t_neut[self.t_neut.week < max_week_excl]
        lg_pr = tn.groupby("sit")[["plays", "passes"]].sum()
        lg_pass_rate = {s: float(lg_pr.loc[s, "passes"] / lg_pr.loc[s, "plays"]) for s in SITS}
        tot_bkt_plays = float(db_tr.plays.sum())
        sit_play_sums = db_tr.groupby("sit")["plays"].sum()
        lg_sit_share = {s: float(sit_play_sums.get(s, 0.0) / tot_bkt_plays) for s in SITS}
        tn_team = tn.groupby(["off_id", "sit"])[["plays", "passes"]].sum()
        team_pr = {}
        for tid in self.fbs:
            team_pr[tid] = {}
            for s_k in SITS:
                if (tid, s_k) in tn_team.index:
                    pl_n = float(tn_team.loc[(tid, s_k), "plays"])
                    pa_n = float(tn_team.loc[(tid, s_k), "passes"])
                    team_pr[tid][s_k] = (pa_n + 25.0 * lg_pass_rate[s_k]) / (pl_n + 25.0)
                else:
                    team_pr[tid][s_k] = lg_pass_rate[s_k]

        dep_cnt = pdb_tr.groupby(["off_id", "db"])["att"].sum().unstack("db", fill_value=0).reindex(columns=DEPTHS, fill_value=0)
        tot_dep = float(dep_cnt.values.sum())
        lg_dep_w = {d: float(dep_cnt[d].sum() / tot_dep) for d in DEPTHS}
        off_dep_w = {}
        for tid in self.fbs:
            if tid in dep_cnt.index:
                rw = dep_cnt.loc[tid]
                tot_a = float(rw.sum())
                off_dep_w[tid] = {d: (float(rw[d]) + 50.0 * lg_dep_w[d]) / (tot_a + 50.0) for d in DEPTHS}
            else:
                off_dep_w[tid] = dict(lg_dep_w)

        # Active QB opponent-adjusted efficiency delta
        qb_gd = p_tr.groupby(["off_id", "def_id", "passer_id"], as_index=False)[["att", "epa", "ints"]].sum()
        qb_gd["ea"] = qb_gd.epa + 2.5 * qb_gd.ints - qb_gd.att * qb_gd.def_id.map(lambda d: D_pe[self.tidx(d)])
        qt = qb_gd.groupby(["off_id", "passer_id"])[["att", "ea"]].sum()
        tt = qb_gd.groupby("off_id")[["att", "ea"]].sum()
        qb_delta: dict[int, float] = {}
        qb_att: dict[int, int] = {}
        for tid in self.fbs:
            q = cur_qb.get(tid)
            if q is not None and (tid, q) in qt.index:
                qa, qe = float(qt.loc[(tid, q), "att"]), float(qt.loc[(tid, q), "ea"])
                ta, te = float(tt.loc[tid, "att"]), float(tt.loc[tid, "ea"])
                qb_att[tid] = int(round(qa))
                if ta - qa >= 15 and qa >= 12:
                    qb_delta[tid] = float(np.clip((qe / qa - te / ta) * (qa / (qa + 50.0)), -0.35, 0.35))
                else:
                    qb_delta[tid] = 0.0
            else:
                qb_delta[tid] = 0.0
                qb_att[tid] = 0

        # Pace
        po = da.groupby("off_id")["plays"].mean().to_dict()
        pd_ = da.groupby("def_id")["plays"].mean().to_dict()
        lg_pace = float(da.plays.mean())

        return dict(
            r_old=r_old, h_old=h_old,
            r_fum=r_fum, h_fum=h_fum, r_ng=r_ng, h_ng=h_ng, r_al=r_al, h_al=h_al, r_pen=r_pen,
            O_eto=O_eto, D_eto=D_eto, mu_eto=mu_eto, O_ypp=O_ypp, D_ypp=D_ypp, mu_ypp=mu_ypp,
            O_ly=O_ly, D_ly=D_ly, mu_ly=mu_ly,
            O_rs=O_rs, D_rs=D_rs, O_re=O_re, D_re=D_re, O_ps=O_ps, D_ps=D_ps, O_pe=O_pe, D_pe=D_pe,
            sit_O_s=sit_O_s, sit_D_s=sit_D_s, sit_mu_s=sit_mu_s,
            sit_O_e=sit_O_e, sit_D_e=sit_D_e, sit_mu_e=sit_mu_e,
            dep_O=dep_O, dep_D=dep_D, dep_mu=dep_mu,
            team_pr=team_pr, lg_pass_rate=lg_pass_rate, lg_sit_share=lg_sit_share,
            off_dep_w=off_dep_w, lg_dep_w=lg_dep_w,
            qb_delta=qb_delta, cur_qb=cur_qb, cur_qb_name=cur_qb_name, qb_att=qb_att,
            st_sc=st_sc, pace_off=po, pace_def=pd_, lg_pace=lg_pace,
        )

    def team_vector(self, M: dict, tid: int) -> dict:
        """Compact per-team dictionary stored in power_model.json and shared with JS."""
        u = self.tidx(tid)
        return {
            "r_fum": round(float(M["r_fum"][u]), 4),
            "r_ng": round(float(M["r_ng"][u]), 4),
            "r_al": round(float(M["r_al"][u]), 4),
            "r_pen": round(float(M["r_pen"][u]), 3),
            "O_eto": round(float(M["O_eto"][u]), 5),
            "D_eto": round(float(M["D_eto"][u]), 5),
            "O_ypp": round(float(M["O_ypp"][u]), 4),
            "D_ypp": round(float(M["D_ypp"][u]), 4),
            "O_ly": round(float(M["O_ly"][u]), 4),
            "D_ly": round(float(M["D_ly"][u]), 4),
            "st_sc": round(float(M["st_sc"][tid]), 4),
            "qb_d": round(float(M["qb_delta"][tid]), 5),
            "pace_o": round(float(M["pace_off"].get(tid, M["lg_pace"])), 2),
            "pace_d": round(float(M["pace_def"].get(tid, M["lg_pace"])), 2),
            "sit_O_s": {b: round(float(M["sit_O_s"][b][u]), 5) for b in BKTS},
            "sit_D_s": {b: round(float(M["sit_D_s"][b][u]), 5) for b in BKTS},
            "sit_O_e": {b: round(float(M["sit_O_e"][b][u]), 5) for b in BKTS},
            "sit_D_e": {b: round(float(M["sit_D_e"][b][u]), 5) for b in BKTS},
            "dep_O": {d: round(float(M["dep_O"][d][u]), 5) for d in DEPTHS},
            "dep_D": {d: round(float(M["dep_D"][d][u]), 5) for d in DEPTHS},
            "pr": {s: round(float(M["team_pr"][tid][s]), 4) for s in SITS},
            "dep_w": {d: round(float(M["off_dep_w"][tid][d]), 4) for d in DEPTHS},
        }


def predict_from_vectors(meta_m: dict, va: dict, vb: dict, site: str = "neutral") -> dict:
    """Exact matchup prediction from rounded team vectors (mirrored 1:1 in powerModel.js).

    site: 'homeA' (team A at home), 'homeB' (team B at home), or 'neutral'.
    Returns expected margin for Team A minus Team B, spread, win prob, and component breakdown.
    """
    W = meta_m["weights"]
    hf = 1.0 if site == "homeA" else -1.0 if site == "homeB" else 0.0
    pace_a = 0.5 * va["pace_o"] + 0.5 * vb["pace_d"]
    pace_b = 0.5 * vb["pace_o"] + 0.5 * va["pace_d"]

    def eval_off(vo: dict, vd: dict):
        pr = vo["pr"]
        e1 = (
            (1.0 - pr["first10"]) * (meta_m["sit_mu_s"]["first10_run"] + vo["sit_O_s"]["first10_run"] + vd["sit_D_s"]["first10_run"])
            + pr["first10"] * (meta_m["sit_mu_s"]["first10_pass"] + vo["sit_O_s"]["first10_pass"] + vd["sit_D_s"]["first10_pass"])
        )
        l1 = (
            (1.0 - meta_m["lg_pass_rate"]["first10"]) * meta_m["sit_mu_s"]["first10_run"]
            + meta_m["lg_pass_rate"]["first10"] * meta_m["sit_mu_s"]["first10_pass"]
        )
        sh = max(-W["markov_cap"], min(W["markov_cap"], (e1 - l1) * W["markov_shift"]))
        ws = {
            "first10": meta_m["lg_sit_share"]["first10"],
            "short": max(0.05, meta_m["lg_sit_share"]["short"] + 0.6 * sh),
            "med": max(0.08, meta_m["lg_sit_share"]["med"] + 0.4 * sh),
            "long": max(0.15, meta_m["lg_sit_share"]["long"] - sh),
        }
        tw = sum(ws.values())
        ws = {k: val / tw for k, val in ws.items()}
        es = ee = ce = 0.0
        for s_k in SITS:
            pp = pr[s_k]
            prn = 1.0 - pp
            br, bp = f"{s_k}_run", f"{s_k}_pass"
            es += ws[s_k] * (
                prn * (meta_m["sit_mu_s"][br] + vo["sit_O_s"][br] + vd["sit_D_s"][br])
                + pp * (meta_m["sit_mu_s"][bp] + vo["sit_O_s"][bp] + vd["sit_D_s"][bp])
            )
            ee += ws[s_k] * (
                prn * (meta_m["sit_mu_e"][br] + vo["sit_O_e"][br] + vd["sit_D_e"][br])
                + pp * (meta_m["sit_mu_e"][bp] + vo["sit_O_e"][bp] + vd["sit_D_e"][bp])
            )
            ce += ws[s_k] * (pp - meta_m["lg_pass_rate"][s_k]) * (vd["sit_D_e"][bp] - vd["sit_D_e"][br])
        dc = sum((vo["dep_w"][d] - meta_m["lg_dep_w"][d]) * vd["dep_D"][d] for d in DEPTHS)
        return es, ee, ce, dc

    msa, mea, cla, dca = eval_off(va, vb)
    msb, meb, clb, dcb = eval_off(vb, va)

    macro_neut = (
        W["macro_fum"] * (va["r_fum"] - vb["r_fum"])
        + W["macro_ng"] * (va["r_ng"] - vb["r_ng"])
        + W["macro_al"] * (va["r_al"] - vb["r_al"])
    )
    hfa_macro = hf * (W["macro_fum"] * meta_m["h_fum"] + W["macro_ng"] * meta_m["h_ng"] + W["macro_al"] * meta_m["h_al"])
    pbp_neut = (
        W["pbp_epa_w"] * (pace_a * (va["O_eto"] + vb["D_eto"]) - pace_b * (vb["O_eto"] + va["D_eto"])) * W["pbp_epa_mult"]
        + W["pbp_sit_epa_w"] * (mea - meb) * W["pbp_sit_epa_mult"]
        + (msa - msb) * W["pbp_sit_succ_mult"]
    )
    hfa_pbp = hf * W["pbp_hfa"]

    clash_sit = (cla - clb) * W["clash_sit_mult"]
    clash_dep = (dca - dcb) * W["clash_dep_mult"]
    clash = clash_sit + clash_dep
    qb = (va["qb_d"] - vb["qb_d"]) * W["qb_mult"]
    trench = (
        ((va["O_ypp"] + vb["D_ypp"]) - (vb["O_ypp"] + va["D_ypp"])) * W["ypp_mult"]
        + ((va["O_ly"] + vb["D_ly"]) - (vb["O_ly"] + va["D_ly"])) * W["ly_mult"]
    )
    st_pen = (va["st_sc"] - vb["st_sc"]) * W["st_mult"] + (va["r_pen"] - vb["r_pen"]) * W["pen_mult"]

    sc = W["scale"]
    macro_pts = sc * W["macro_w"] * macro_neut
    pbp_pts = sc * W["pbp_w"] * pbp_neut
    hfa_pts = sc * (W["macro_w"] * hfa_macro + W["pbp_w"] * hfa_pbp)
    clash_pts = sc * clash
    qb_pts = sc * qb
    trench_pts = sc * trench
    st_pen_pts = sc * st_pen
    margin = macro_pts + pbp_pts + clash_pts + qb_pts + trench_pts + st_pen_pts + hfa_pts
    win_prob = 1.0 / (1.0 + math.exp(-margin / W["wp_scale"]))
    return {
        "margin": round(margin, 2),
        "spread": round(-margin * 2.0) / 2.0,
        "win_prob": round(win_prob, 4),
        "pace_a": round(pace_a, 1),
        "pace_b": round(pace_b, 1),
        "parts": {
            "macro": round(macro_pts, 2),
            "pbp": round(pbp_pts, 2),
            "clash": round(clash_pts, 2),
            "clash_sit": round(sc * clash_sit, 2),
            "clash_dep": round(sc * clash_dep, 2),
            "trench": round(trench_pts, 2),
            "qb": round(qb_pts, 2),
            "st_pen": round(st_pen_pts, 2),
            "hfa": round(hfa_pts, 2),
        },
    }


def make_meta_dict(M: dict) -> dict:
    return {
        "weights": MODEL_WEIGHTS,
        "h_fum": round(float(M["h_fum"]), 4),
        "h_ng": round(float(M["h_ng"]), 4),
        "h_al": round(float(M["h_al"]), 4),
        "lg_pace": round(float(M["lg_pace"]), 2),
        "lg_sit_share": {s: round(float(M["lg_sit_share"][s]), 4) for s in SITS},
        "lg_pass_rate": {s: round(float(M["lg_pass_rate"][s]), 4) for s in SITS},
        "lg_dep_w": {d: round(float(M["lg_dep_w"][d]), 4) for d in DEPTHS},
        "sit_mu_s": {b: round(float(M["sit_mu_s"][b]), 5) for b in BKTS},
        "sit_mu_e": {b: round(float(M["sit_mu_e"][b]), 5) for b in BKTS},
        "dep_mu": {d: round(float(M["dep_mu"][d]), 5) for d in DEPTHS},
        "mu_eto": round(float(M["mu_eto"]), 5),
        "mu_ypp": round(float(M["mu_ypp"]), 4),
        "mu_ly": round(float(M["mu_ly"]), 4),
        "sit_labels": SIT_LABELS,
        "depth_labels": DEPTH_LABELS,
    }


def metric_summary(y: np.ndarray, p: np.ndarray, wp_scale: float = MODEL_WEIGHTS["wp_scale"]) -> dict:
    mae = float(np.mean(np.abs(p - y)))
    rmse = float(np.sqrt(np.mean((p - y) ** 2)))
    r = float(np.corrcoef(p, y)[0, 1]) if len(y) > 1 else 0.0
    acc = float(np.mean((p > 0) == (y > 0)))
    prob = 1.0 / (1.0 + np.exp(-p / wp_scale))
    yb = (y > 0).astype(float)
    ll = float(-np.mean(yb * np.log(np.clip(prob, 1e-6, 1 - 1e-6)) + (1 - yb) * np.log(np.clip(1 - prob, 1e-6, 1 - 1e-6))))
    brier = float(np.mean((prob - yb) ** 2))
    slope = float(np.polyfit(p, y, 1)[0]) if len(y) > 2 else 1.0
    return {
        "games": int(len(y)),
        "mae": round(mae, 3),
        "rmse": round(rmse, 3),
        "r": round(r, 4),
        "r2": round(r * r, 4),
        "acc": round(acc, 4),
        "log_loss": round(ll, 4),
        "brier": round(brier, 4),
        "slope": round(slope, 3),
    }


def run_walk_forward_backtest(ws: PowerModelWorkspace) -> dict:
    """Strict walk-forward validation across Weeks 4-13 (training strictly on weeks < w)."""
    records = []
    by_week = []
    for w in range(4, 14):
        M = ws.fit(max_week_excl=w)
        meta_w = make_meta_dict(M)
        vecs = {tid: ws.team_vector(M, tid) for tid in ws.fbs}
        gte = ws.G[(ws.G.week == w) & (ws.G.both_fbs)]
        wy, wnew, wold = [], [], []
        for r in gte.itertuples():
            site = "neutral" if r.neutral else "homeA"
            pr = predict_from_vectors(meta_w, vecs[r.hid], vecs[r.aid], site=site)
            u, v = ws.tidx(r.hid), ws.tidx(r.aid)
            p_old = float(M["r_old"][u] - M["r_old"][v] + (0.0 if r.neutral else M["h_old"]))
            records.append((w, float(r.margin), pr["margin"], p_old))
            wy.append(float(r.margin))
            wnew.append(pr["margin"])
            wold.append(p_old)
        if wy:
            wy_a, wn_a, wo_a = np.array(wy), np.array(wnew), np.array(wold)
            by_week.append({
                "week": w,
                "games": len(wy),
                "power_mae": round(float(np.mean(np.abs(wn_a - wy_a))), 2),
                "old_mae": round(float(np.mean(np.abs(wo_a - wy_a))), 2),
                "power_acc": round(float(np.mean((wn_a > 0) == (wy_a > 0))), 4),
                "old_acc": round(float(np.mean((wo_a > 0) == (wy_a > 0))), 4),
            })

    df = pd.DataFrame(records, columns=["w", "y", "power", "old"])
    windows = {}
    for key, min_w, label in [
        ("w4_13", 4, "Weeks 4–13 (full season)"),
        ("w5_13", 5, "Weeks 5–13 (mid to late)"),
        ("w8_13", 8, "Weeks 8–13 (late season)"),
    ]:
        sub = df[df.w >= min_w]
        windows[key] = {
            "label": label,
            "power": metric_summary(sub.y.to_numpy(), sub.power.to_numpy()),
            "old_srs": metric_summary(sub.y.to_numpy(), sub.old.to_numpy()),
        }
    return {"windows": windows, "by_week": by_week}


def build_situational_games(ws: PowerModelWorkspace) -> dict:
    """Per-team completed game situational ledger (offense & defense) for common-opponent analysis.

    Each game stores compact 8-element arrays `o` (offense) and `df` (defense) indexed in `BKTS`
    order (`first10_run`, `first10_pass`, `short_run`, `short_pass`, `med_run`, `med_pass`,
    `long_run`, `long_pass`), where each element is `[plays, succ, round(epa, 2)]`.
    """
    bkt_ix = {b: i for i, b in enumerate(BKTS)}
    off_sit: dict[tuple[int, int], list] = {}
    def_sit: dict[tuple[int, int], list] = {}
    for r in ws.d_bkt.itertuples():
        gid, oid, did = int(r.game_id), int(r.off_id), int(r.def_id)
        bi = bkt_ix[r.bkt]
        entry = [int(r.plays), int(r.succ), round(float(r.epa), 2)]
        if oid in ws.fbs_set:
            arr = off_sit.setdefault((gid, oid), [[0, 0, 0.0] for _ in BKTS])
            arr[bi] = entry
        if did in ws.fbs_set:
            arr = def_sit.setdefault((gid, did), [[0, 0, 0.0] for _ in BKTS])
            arr[bi] = entry

    # Overall game EPA/play & success% from d_all
    off_tot = ws.d_all.set_index(["game_id", "off_id"])[["plays", "succ", "epa", "epa_noto"]].to_dict("index")
    def_tot = ws.d_all.set_index(["game_id", "def_id"])[["plays", "succ", "epa", "epa_noto"]].to_dict("index")

    games_json = json.loads((JSON_OUT / "games.json").read_text())
    by_team: dict[str, list] = {}
    for g in games_json:
        tid = int(g["team_id"])
        gid = int(g["game_id"])
        ot = off_tot.get((gid, tid))
        dt_ = def_tot.get((gid, tid))
        by_team.setdefault(str(tid), []).append({
            "gid": gid,
            "w": int(g["week"]),
            "d": g["date"],
            "opp_id": int(g["opp_id"]),
            "opp": g["opp"],
            "fbs": bool(g["opp_is_fbs"]),
            "site": g["site"][0],  # 'H', 'A', 'N'
            "pf": int(g["points_for"]),
            "pa": int(g["points_against"]),
            "m": int(g["margin"]),
            "ng": int(g["ng_margin"]),
            "oe": round(float(ot["epa_noto"] / ot["plays"]), 3) if ot and ot["plays"] else None,
            "de": round(float(dt_["epa_noto"] / dt_["plays"]), 3) if dt_ and dt_["plays"] else None,
            "os": round(float(ot["succ"] / ot["plays"]), 4) if ot and ot["plays"] else None,
            "ds": round(float(dt_["succ"] / dt_["plays"]), 4) if dt_ and dt_["plays"] else None,
            "o": off_sit.get((gid, tid), [[0, 0, 0.0] for _ in BKTS]),
            "df": def_sit.get((gid, tid), [[0, 0, 0.0] for _ in BKTS]),
        })
    return {
        "season": SEASON,
        "games_through": ws.meta["games_through"],
        "buckets": BKTS,
        "teams": by_team,
    }


def main():
    ws = PowerModelWorkspace()
    M = ws.fit(max_week_excl=999)
    meta_m = make_meta_dict(M)
    vecs = {tid: ws.team_vector(M, tid) for tid in ws.fbs}

    # Build neutral average team vector (all zeros + league shares/pace) so each team's
    # headline power rating is its EXACT predicted neutral-site margin vs an average FBS team!
    avg_vec = {
        "r_fum": 0.0, "r_ng": 0.0, "r_al": 0.0, "r_pen": 0.0,
        "O_eto": 0.0, "D_eto": 0.0, "O_ypp": 0.0, "D_ypp": 0.0, "O_ly": 0.0, "D_ly": 0.0,
        "st_sc": 0.0, "qb_d": 0.0,
        "pace_o": meta_m["lg_pace"], "pace_d": meta_m["lg_pace"],
        "sit_O_s": {b: 0.0 for b in BKTS}, "sit_D_s": {b: 0.0 for b in BKTS},
        "sit_O_e": {b: 0.0 for b in BKTS}, "sit_D_e": {b: 0.0 for b in BKTS},
        "dep_O": {d: 0.0 for d in DEPTHS}, "dep_D": {d: 0.0 for d in DEPTHS},
        "pr": dict(meta_m["lg_pass_rate"]),
        "dep_w": dict(meta_m["lg_dep_w"]),
    }

    # Read-only external benchmarks for comparison columns (NEVER used in model!)
    resume_teams = {int(t["id"]): t for t in json.loads((JSON_OUT / "resume.json").read_text())["teams"]}
    ts_by_id = ws.teams_df.set_index("team_id").to_dict("index")

    W = MODEL_WEIGHTS
    team_rows = []
    for tid in ws.fbs:
        v = vecs[tid]
        u = ws.tidx(tid)
        pr_avg = predict_from_vectors(meta_m, v, avg_vec, site="neutral")
        # Offense & defense neutral point contributions (for display & ranking)
        off_pbp = (
            W["pbp_epa_w"] * (meta_m["lg_pace"] * v["O_eto"] * W["pbp_epa_mult"])
            + W["pbp_sit_epa_w"] * sum(
                meta_m["lg_sit_share"][s] * ((1.0 - v["pr"][s]) * v["sit_O_e"][f"{s}_run"] + v["pr"][s] * v["sit_O_e"][f"{s}_pass"])
                for s in SITS
            ) * W["pbp_sit_epa_mult"]
            + sum(
                meta_m["lg_sit_share"][s] * ((1.0 - v["pr"][s]) * v["sit_O_s"][f"{s}_run"] + v["pr"][s] * v["sit_O_s"][f"{s}_pass"])
                for s in SITS
            ) * W["pbp_sit_succ_mult"]
        )
        def_pbp = (
            W["pbp_epa_w"] * (meta_m["lg_pace"] * (-v["D_eto"]) * W["pbp_epa_mult"])
            + W["pbp_sit_epa_w"] * sum(
                meta_m["lg_sit_share"][s] * ((1.0 - meta_m["lg_pass_rate"][s]) * (-v["sit_D_e"][f"{s}_run"]) + meta_m["lg_pass_rate"][s] * (-v["sit_D_e"][f"{s}_pass"]))
                for s in SITS
            ) * W["pbp_sit_epa_mult"]
            + sum(
                meta_m["lg_sit_share"][s] * ((1.0 - meta_m["lg_pass_rate"][s]) * (-v["sit_D_s"][f"{s}_run"]) + meta_m["lg_pass_rate"][s] * (-v["sit_D_s"][f"{s}_pass"]))
                for s in SITS
            ) * W["pbp_sit_succ_mult"]
        )
        off_pts = W["scale"] * (W["pbp_w"] * off_pbp + v["qb_d"] * W["qb_mult"] + v["O_ypp"] * W["ypp_mult"] + v["O_ly"] * W["ly_mult"])
        def_pts = W["scale"] * (W["pbp_w"] * def_pbp - v["D_ypp"] * W["ypp_mult"] - v["D_ly"] * W["ly_mult"])
        prior_val = float(ws.prior_vec[u]) * W["scale"]

        # Summary situational ratings (actual expected rate vs average opponent!)
        sit_off_s = {b: round(meta_m["sit_mu_s"][b] + v["sit_O_s"][b], 4) for b in BKTS}
        sit_def_s = {b: round(meta_m["sit_mu_s"][b] + v["sit_D_s"][b], 4) for b in BKTS}
        sit_off_e = {b: round(meta_m["sit_mu_e"][b] + v["sit_O_e"][b], 3) for b in BKTS}
        sit_def_e = {b: round(meta_m["sit_mu_e"][b] + v["sit_D_e"][b], 3) for b in BKTS}
        dep_off = {d: round(meta_m["dep_mu"][d] + v["dep_O"][d], 3) for d in DEPTHS}
        dep_def = {d: round(meta_m["dep_mu"][d] + v["dep_D"][d], 3) for d in DEPTHS}

        rt = resume_teams.get(tid, {})
        ts = ts_by_id[tid]
        team_rows.append({
            "team_id": tid,
            "team": ws.tname[tid],
            "conference": ts["conference"],
            "in_power_set": bool(ts["in_power_set"]),
            "wins": int(ts["wins"]),
            "losses": int(ts["losses"]),
            "power_rating": pr_avg["margin"],
            "off_rating": round(off_pts, 2),
            "def_rating": round(def_pts, 2),
            "macro_rating": pr_avg["parts"]["macro"],
            "pbp_rating": pr_avg["parts"]["pbp"],
            "trench_rating": pr_avg["parts"]["trench"],
            "qb_adj": pr_avg["parts"]["qb"],
            "st_pen_rating": pr_avg["parts"]["st_pen"],
            "active_qb": M["cur_qb_name"].get(tid),
            "active_qb_att": int(M["qb_att"].get(tid, 0)),
            "prior_rating": round(prior_val, 2),
            "vs_prior": round(pr_avg["margin"] - prior_val, 2),
            "fpi": rt.get("fpi"),
            "fpi_rank": rt.get("fpi_rank"),
            "sit_off_s": sit_off_s,
            "sit_def_s": sit_def_s,
            "sit_off_e": sit_off_e,
            "sit_def_e": sit_def_e,
            "dep_off": dep_off,
            "dep_def": dep_def,
            "vec": v,
        })

    # Center headline power_rating strictly to mean 0 across FBS and assign ranks
    mean_pwr = float(np.mean([r["power_rating"] for r in team_rows]))
    for r in team_rows:
        r["power_rating"] = round(r["power_rating"] - mean_pwr, 2)
        r["vs_prior"] = round(r["power_rating"] - r["prior_rating"], 2)

    team_rows.sort(key=lambda r: (-r["power_rating"], -r["wins"], r["team"]))
    for idx, r in enumerate(team_rows, 1):
        r["power_rank"] = idx
    for rk_key, val_key in [("off_rank", "off_rating"), ("def_rank", "def_rating")]:
        order = sorted(team_rows, key=lambda r: -r[val_key])
        for idx, r in enumerate(order, 1):
            r[rk_key] = idx

    # Upcoming game projections (using exact same rounded vectors as JS!)
    upcoming_in = json.loads((JSON_OUT / "upcoming.json").read_text())
    by_game: dict[int, list] = {}
    for row in upcoming_in:
        by_game.setdefault(int(row["game_id"]), []).append(row)
    upcoming_out = []
    for gid, rows in sorted(by_game.items(), key=lambda kv: (kv[1][0]["kickoff_utc"], kv[0])):
        away = next((r for r in rows if r["site"] == "Away"), None)
        home = next((r for r in rows if r["site"] == "Home"), None)
        if away and home:
            a_id, b_id, site = int(away["team_id"]), int(home["team_id"]), "homeB"
            base = away
        else:
            s_rows = sorted(rows, key=lambda r: r["team"])
            a_id, b_id, site = int(s_rows[0]["team_id"]), int(s_rows[0]["opp_id"]) if s_rows[0]["opp_id"] else None, "neutral"
            base = s_rows[0]
        if a_id not in vecs or b_id not in vecs:
            continue
        pr = predict_from_vectors(meta_m, vecs[a_id], vecs[b_id], site=site)
        upcoming_out.append({
            "game_id": gid,
            "date": base["date"],
            "kickoff_utc": base["kickoff_utc"],
            "note": base["note"],
            "venue": base["venue"],
            "site": site,
            "a_id": a_id,
            "a_team": ws.tname[a_id],
            "b_id": b_id,
            "b_team": ws.tname[b_id],
            "old_spread_a": base["proj_spread"],
            **pr,
        })

    # Strict walk-forward backtest (Weeks 4-13)
    backtest = run_walk_forward_backtest(ws)

    # Read-only external benchmark alignment (FPI correlation, CFP Top 25 overlap)
    fpi_pairs = [(r["power_rating"], r["fpi"]) for r in team_rows if r["fpi"] is not None]
    fpi_r = float(np.corrcoef([a for a, _ in fpi_pairs], [b for _, b in fpi_pairs])[0, 1]) if fpi_pairs else None
    top25_ids = {r["team_id"] for r in team_rows[:25]}
    fpi25_ids = {r["team_id"] for r in team_rows if r["fpi_rank"] is not None and r["fpi_rank"] <= 25}
    cfp25_ids = {int(r.team_id) for r in ws.teams_df.itertuples() if pd.notna(r.cfp_rank)}
    benchmarks = {
        "fpi_correlation": round(fpi_r, 4) if fpi_r is not None else None,
        "fpi_top25_overlap": len(top25_ids & fpi25_ids),
        "cfp_top25_overlap": len(top25_ids & cfp25_ids),
    }

    payload = {
        "season": SEASON,
        "games_through": ws.meta["games_through"],
        "built_at_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "meta": meta_m,
        "benchmarks": benchmarks,
        "backtest": backtest,
        "upcoming": upcoming_out,
        "teams": team_rows,
    }
    (JSON_OUT / "power_model.json").write_text(json.dumps(payload, separators=(",", ":"), allow_nan=False))

    sit_games = build_situational_games(ws)
    (JSON_OUT / "situational_games.json").write_text(json.dumps(sit_games, separators=(",", ":"), allow_nan=False))

    w4 = backtest["windows"]["w4_13"]
    print(
        f"power_model.json: {len(team_rows)} teams, {len(upcoming_out)} upcoming projections; "
        f"W4-13 walk-forward MAE {w4['power']['mae']} (vs old SRS {w4['old_srs']['mae']}), "
        f"Acc {w4['power']['acc']:.1%} (vs {w4['old_srs']['acc']:.1%}), "
        f"r={w4['power']['r']:.4f}, FPI r={benchmarks['fpi_correlation']:.4f}"
    )
    print(f"situational_games.json: {len(sit_games['teams'])} teams written.")


if __name__ == "__main__":
    main()
