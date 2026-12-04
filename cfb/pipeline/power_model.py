#!/usr/bin/env python3
"""The Power Model file for the site.

    python3 cfb/pipeline/power_model.py

Ratings, projections and the test tables come from pipeline/power_engine.py, with the weights that
pipeline/power_fit.py fitted on finished seasons (data/model/power_fit.json). Read the engine's header for how a
rating is made.

Next to them the file carries opponent-adjusted unit ratings: offense and defense as a whole, by situation
(8 down-and-distance x run/pass buckets, 4 throw depths), special teams and penalties, plus play-calling
tendencies, pace and each team's current quarterback. Those are descriptive: the model and matchup pages show
them and pipeline/eye_test.py builds on them (off_rating, vec.st_sc, vec.r_pen, the situational buckets, pace),
so they are computed here exactly as they always were. None of them is part of a rating or a projection.

Writes
  - cfb/data/json/power_model.json
  - cfb/data/json/situational_games.json
      Per-team game ledger with offensive and defensive situational splits (1st&10, short, medium, long x run/pass)
      so the site can compare any two teams against their common opponents.
  - cfb/data/derived/power_by_game.csv and closing_lines.csv, when the play-by-play feed is on disk

Yardsticks only, never inputs: the closing betting line, ESPN FPI and the site's older SRS.
"""
import datetime as dt
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

import power_engine as E

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
MANUAL = ROOT / "data" / "manual"
DERIVED = ROOT / "data" / "derived"
HIST = ROOT / "data" / "history"
BOX = ROOT / "data" / "box"
JSON_OUT = ROOT / "data" / "json"

SEASON = E.SEASON
FPI_HOME = 2.5      # points given to the home team when FPI is used as a yardstick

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

# Shrinkage per situational bucket (larger for thinner buckets)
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

# What the unit ratings are shrunk toward early in the season: last season's SRS and the 247 talent rank
# (next_srs ~ prev_srs + log(talent + 3), fitted on 2015-2024). Not the Power rating's prior.
PRIOR_INTERCEPT = 15.19
PRIOR_PREV_SRS = 0.467
PRIOR_LOG_TALENT = -3.778
FCS_GAME_WEIGHT = 0.35
BACKUP_QB_WEIGHT = 0.70     # a game led by someone other than the current quarterback counts this much in r_pen

# Hand-set weights of the offense and defense unit ratings (off_rating, def_rating). Not fitted, not tested
# against results: the two numbers describe a unit, they do not project a game.
UNIT_WEIGHTS = {
    "scale": 1.06,
    "pbp_w": 0.48,
    "pbp_epa_w": 0.55,
    "pbp_epa_mult": 0.65,
    "pbp_sit_epa_w": 0.45,
    "pbp_sit_epa_mult": 45.0,
    "pbp_sit_succ_mult": 35.0,
    "qb_mult": 14.0,
    "ypp_mult": 1.15,
    "ly_mult": 0.80,
}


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
    """Preseason expectation the unit ratings lean on: last regular season's SRS and this season's 247 talent."""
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
    """The season's regular-season games and per-game play-by-play sums, for the unit ratings."""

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

        def played(name: str) -> pd.DataFrame:
            df = pd.read_csv(DERIVED / f"{name}_by_game.csv")
            df = df[df.game_id.isin(done_ids)].copy()
            df["week"] = df.game_id.map(self.g_week)
            return df

        downs, passing, rushing, tend = played("downs"), played("passing"), played("rushing"), played("tendencies")
        downs["sit"] = [sit_bucket(dn, ds) for dn, ds in zip(downs.down, downs.dist)]
        downs["bkt"] = downs.sit + "_" + np.where(downs.is_pass == 1, "pass", "run")
        tend["sit"] = [sit_bucket(dn, ds) for dn, ds in zip(tend.down, tend.dist)]
        passing["db"] = passing.bin.map(depth_bucket)
        self.passing = passing
        self.box_team = load_box_team_stats(self.done)

        def hf_arr(df: pd.DataFrame) -> np.ndarray:
            hid = df.game_id.map(self.g_home).to_numpy()
            neut = df.game_id.map(self.g_neut).to_numpy()
            return np.where(neut, 0.0, np.where(df.off_id.to_numpy() == hid, 1.0, -1.0))

        def box(df: pd.DataFrame, key: str) -> list:
            return [self.box_team[(int(g), int(o))][key] for g, o in zip(df.game_id, df.off_id)]

        # Per-game play-by-play tables. epa_noto: EPA with a fixed amount added back per turnover.
        d_all = downs.groupby(["game_id", "week", "off_id", "def_id"], as_index=False)[["plays", "succ", "epa"]].sum()
        d_all["hf"] = hf_arr(d_all)
        d_all["both_fbs"] = d_all.off_id.isin(self.fbs_set) & d_all.def_id.isin(self.fbs_set)
        d_all["off_fum"], d_all["off_ints"] = box(d_all, "fum"), box(d_all, "ints")
        d_all["epa_noto"] = d_all.epa + 4.2 * d_all.off_fum + 2.5 * d_all.off_ints
        d_all["off_yds"] = box(d_all, "total_yds")
        for key in ("fg_m", "fg_a", "punt_n", "punt_y"):
            d_all[key] = box(d_all, key)
        self.d_all = d_all

        d_kind = downs.groupby(["game_id", "week", "off_id", "def_id", "is_pass"], as_index=False)[["plays", "succ", "epa"]].sum()
        d_kind["hf"] = hf_arr(d_kind)
        d_kind["both_fbs"] = d_kind.off_id.isin(self.fbs_set) & d_kind.def_id.isin(self.fbs_set)
        d_kind["off_fum"], d_kind["off_ints"] = box(d_kind, "fum"), box(d_kind, "ints")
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

        # Lead passer per offense per game
        p_lead = passing[passing.passer_id >= 0].groupby(["game_id", "off_id", "passer_id"], as_index=False)["att"].sum()
        p_lead = p_lead.sort_values("att", ascending=False).drop_duplicates(["game_id", "off_id"])
        game_lead_qb = p_lead.set_index(["game_id", "off_id"])["passer_id"].to_dict()

        self.G = pd.DataFrame([
            dict(
                gid=int(r.gid),
                week=int(r.week),
                hid=int(r.home_id),
                aid=int(r.away_id),
                neutral=bool(r.neutral),
                both_fbs=(int(r.home_id) in self.fbs_set) and (int(r.away_id) in self.fbs_set),
                margin=float(r.margin),
                pen_y_diff=float(self.box_team[(int(r.gid), int(r.away_id))]["pen_y"] - self.box_team[(int(r.gid), int(r.home_id))]["pen_y"]),
                h_qb=game_lead_qb.get((int(r.gid), int(r.home_id)), -1),
                a_qb=game_lead_qb.get((int(r.gid), int(r.away_id)), -1),
            )
            for r in self.done.itertuples()
        ])

    def tidx(self, t: int) -> int:
        return self.ix.get(int(t), self.N - 1)

    def solve_sym(self, df: pd.DataFrame, y_arr: np.ndarray, w_arr: np.ndarray, lam: float = 2.0) -> tuple[np.ndarray, float]:
        """One rating per team from home-minus-away values `y_arr` of the games in `df`: ratings and home edge."""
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
            A[i, i] += lam
        A[N, N] += 1e-3
        sol = np.linalg.solve(A, b)
        return sol[:N], float(sol[N])

    def old_srs_before(self, week: int) -> tuple[np.ndarray, float]:
        """The site's older SRS (margin capped at 24, no preseason prior) from games before `week`: ratings and home edge."""
        df = self.G[self.G.week < week]
        return self.solve_sym(df, df.margin.clip(-24, 24).to_numpy(), np.ones(len(df)), lam=0.01)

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

    def units(self) -> dict:
        """Opponent-adjusted unit ratings, tendencies, pace and current quarterbacks. Descriptive only."""
        p_tr = self.passing[(self.passing.off_id.isin(self.fbs_set)) & (self.passing.passer_id >= 0)]

        # Current quarterback per team: the lead passer in its most recent game
        qb_g = p_tr.groupby(["off_id", "week", "game_id", "passer_id", "passer"], as_index=False)[["att"]].sum()
        last_g = qb_g.sort_values(["week", "game_id", "att"], ascending=[True, True, False]).drop_duplicates(["off_id", "game_id"])
        cur_rows = last_g.sort_values(["week", "game_id"]).drop_duplicates("off_id", keep="last")
        cur_qb = cur_rows.set_index("off_id")["passer_id"].to_dict()
        cur_qb_name = cur_rows.set_index("off_id")["passer"].to_dict()

        # Penalty yards drawn minus committed. Games another quarterback led count less.
        gtr = self.G
        qb_mh = np.array([1.0 if (r.hid not in cur_qb or r.h_qb == cur_qb[r.hid]) else BACKUP_QB_WEIGHT for r in gtr.itertuples()])
        qb_ma = np.array([1.0 if (r.aid not in cur_qb or r.a_qb == cur_qb[r.aid]) else BACKUP_QB_WEIGHT for r in gtr.itertuples()])
        w_qb = np.where(gtr.both_fbs, 1.0, FCS_GAME_WEIGHT) * np.sqrt(qb_mh * qb_ma)
        r_pen, _ = self.solve_sym(gtr, gtr.pen_y_diff.clip(-80, 80).to_numpy(), w_qb, lam=10.0)

        # Whole-offense and whole-defense EPA per play
        da = self.d_all
        bf = da.both_fbs.to_numpy()
        O_eto, D_eto, _, _ = self.solve_od(da.off_id.to_numpy(), da.def_id.to_numpy(), (da.epa_noto / da.plays).to_numpy(), da.plays.to_numpy(), da.hf.to_numpy(), lam=3.5, prior_O=self.prior_O_epa, prior_D=self.prior_D_epa, both_fbs=bf)
        O_ypp, D_ypp, _, _ = self.solve_od(da.off_id.to_numpy(), da.def_id.to_numpy(), (da.off_yds / da.plays).to_numpy(), da.plays.to_numpy(), da.hf.to_numpy(), lam=4.0, both_fbs=bf)

        # Run and pass units, which the situational buckets are shrunk toward
        dk_r = self.d_kind[self.d_kind.is_pass == 0]
        dk_p = self.d_kind[self.d_kind.is_pass == 1]
        O_rs, D_rs, _, _ = self.solve_od(dk_r.off_id.to_numpy(), dk_r.def_id.to_numpy(), (dk_r.succ / dk_r.plays).to_numpy(), dk_r.plays.to_numpy(), dk_r.hf.to_numpy(), lam=4.5, prior_O=self.prior_O_succ, prior_D=self.prior_D_succ, both_fbs=dk_r.both_fbs.to_numpy())
        O_re, D_re, _, _ = self.solve_od(dk_r.off_id.to_numpy(), dk_r.def_id.to_numpy(), (dk_r.epa_noto / dk_r.plays).to_numpy(), dk_r.plays.to_numpy(), dk_r.hf.to_numpy(), lam=4.5, prior_O=self.prior_O_epa, prior_D=self.prior_D_epa, both_fbs=dk_r.both_fbs.to_numpy())
        O_ps, D_ps, _, _ = self.solve_od(dk_p.off_id.to_numpy(), dk_p.def_id.to_numpy(), (dk_p.succ / dk_p.plays).to_numpy(), dk_p.plays.to_numpy(), dk_p.hf.to_numpy(), lam=4.5, prior_O=self.prior_O_succ, prior_D=self.prior_D_succ, both_fbs=dk_p.both_fbs.to_numpy())
        O_pe, D_pe, _, _ = self.solve_od(dk_p.off_id.to_numpy(), dk_p.def_id.to_numpy(), (dk_p.epa_noto / dk_p.plays).to_numpy(), dk_p.plays.to_numpy(), dk_p.hf.to_numpy(), lam=4.5, prior_O=self.prior_O_epa, prior_D=self.prior_D_epa, both_fbs=dk_p.both_fbs.to_numpy())

        ra = self.r_all
        O_ly, D_ly, _, _ = self.solve_od(ra.off_id.to_numpy(), ra.def_id.to_numpy(), (ra.line_yds / ra.att).to_numpy(), ra.att.to_numpy(), ra.hf.to_numpy(), lam=5.0, both_fbs=ra.both_fbs.to_numpy())

        # Special teams: field goals made over expected and punting average, both shrunk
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

        # 8 situational buckets (shrunk toward the team's run or pass unit)
        db_tr = self.d_bkt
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

        # 4 throw-depth buckets (interceptions evened out, winsorized)
        pdb_tr = self.p_db
        dep_O, dep_D, dep_mu = {}, {}, {}
        for d_k in DEPTHS:
            sub = pdb_tr[pdb_tr.db == d_k]
            Oe, De, me, _ = self.solve_od(
                sub.off_id.to_numpy(), sub.def_id.to_numpy(), np.clip((sub.epa_noint / sub.att).to_numpy(), -1.5, 1.5),
                sub.att.to_numpy(), sub.hf.to_numpy(), lam=DEPTH_LAM,
                prior_O=O_pe, prior_D=D_pe, both_fbs=sub.both_fbs.to_numpy(),
            )
            dep_O[d_k], dep_D[d_k], dep_mu[d_k] = Oe, De, me

        # Play-calling tendencies in neutral situations and throw-depth shares (shrunk toward the FBS rate)
        tn = self.t_neut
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

        # The current quarterback's passing against the team's passing as a whole, opponents evened out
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

        return dict(
            O_eto=O_eto, D_eto=D_eto, O_ypp=O_ypp, D_ypp=D_ypp, O_ly=O_ly, D_ly=D_ly,
            r_pen=r_pen, st_sc=st_sc, qb_delta=qb_delta,
            sit_O_s=sit_O_s, sit_D_s=sit_D_s, sit_mu_s=sit_mu_s,
            sit_O_e=sit_O_e, sit_D_e=sit_D_e, sit_mu_e=sit_mu_e,
            dep_O=dep_O, dep_D=dep_D, dep_mu=dep_mu,
            team_pr=team_pr, lg_pass_rate=lg_pass_rate, lg_sit_share=lg_sit_share,
            off_dep_w=off_dep_w, lg_dep_w=lg_dep_w,
            cur_qb_name=cur_qb_name, qb_att=qb_att,
            pace_off=da.groupby("off_id")["plays"].mean().to_dict(), pace_def=da.groupby("def_id")["plays"].mean().to_dict(),
            lg_pace=float(da.plays.mean()),
        )

    def team_vector(self, M: dict, tid: int) -> dict:
        """Per-team unit numbers stored in power_model.json: for the matchup tables (powerModel.js), and r_pen and
        st_sc for pipeline/eye_test.py."""
        u = self.tidx(tid)
        return {
            "r_pen": round(float(M["r_pen"][u]), 3),
            "st_sc": round(float(M["st_sc"][tid]), 4),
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


def unit_points(ws: PowerModelWorkspace, M: dict, meta_m: dict, v: dict, tid: int) -> tuple[float, float]:
    """off_rating and def_rating: a unit against an average FBS team, in rough points a game. A hand-weighted blend
    (UNIT_WEIGHTS) of EPA per play with turnovers evened out, the situational buckets, yards per play, line yards
    and, on offense, the current quarterback against the team's passing as a whole."""
    W = UNIT_WEIGHTS
    u = ws.tidx(tid)
    v = {
        **v,
        "O_eto": round(float(M["O_eto"][u]), 5), "D_eto": round(float(M["D_eto"][u]), 5),
        "O_ypp": round(float(M["O_ypp"][u]), 4), "D_ypp": round(float(M["D_ypp"][u]), 4),
        "O_ly": round(float(M["O_ly"][u]), 4), "D_ly": round(float(M["D_ly"][u]), 4),
        "qb_d": round(float(M["qb_delta"][tid]), 5),
    }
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
    return off_pts, def_pts


def predict(ta: dict, tb: dict, site: str, home_edge: float) -> dict:
    """Projected margin of team A over team B from the rounded team rows, so the browser gets the same numbers
    (powerModel.js mirrors this). site: 'homeA', 'homeB' or 'neutral'."""
    hf = 1.0 if site == "homeA" else -1.0 if site == "homeB" else 0.0
    parts = {k: round(ta[f"{k}_part"] - tb[f"{k}_part"], 2) for k in ("results", "plays", "prior")}
    parts["hfa"] = round(hf * home_edge, 2)
    margin = round(parts["results"] + parts["plays"] + parts["prior"] + parts["hfa"], 2)
    half_up = lambda x, per: math.floor(x * per + 0.5) / per     # halves round up as Math.round does; round() sends 62.25 to 62.2
    return {
        "margin": margin,
        "spread": half_up(-margin, 2.0),                     # nearest half point
        "win_prob": round(E.win_prob(margin), 4),
        "pace_a": half_up(0.5 * ta["vec"]["pace_o"] + 0.5 * tb["vec"]["pace_d"], 10.0),
        "pace_b": half_up(0.5 * tb["vec"]["pace_o"] + 0.5 * ta["vec"]["pace_d"], 10.0),
        "parts": parts,
    }


def make_meta_dict(M: dict, fit: dict, scale: dict) -> dict:
    return {
        "home_edge": round(float(fit["weights"]["home"]), 2),
        "sd": E.SD,
        "weights": {k: round(float(v), 4) for k, v in fit["weights"].items()},
        "points_per_unit": {k: round(float(scale[k]), 3) for k in E.MEASURES},
        "settings": {"lam": E.LAM, "tau": E.TAU, "w_fcs": E.W_FCS},
        "fitted_on": fit["fitted_on"],
        "games_fitted": fit["games_fitted"],
        "lg_pace": round(float(M["lg_pace"]), 2),
        "lg_sit_share": {s: round(float(M["lg_sit_share"][s]), 4) for s in SITS},
        "lg_pass_rate": {s: round(float(M["lg_pass_rate"][s]), 4) for s in SITS},
        "lg_dep_w": {d: round(float(M["lg_dep_w"][d]), 4) for d in DEPTHS},
        "sit_mu_s": {b: round(float(M["sit_mu_s"][b]), 5) for b in BKTS},
        "sit_mu_e": {b: round(float(M["sit_mu_e"][b]), 5) for b in BKTS},
        "dep_mu": {d: round(float(M["dep_mu"][d]), 5) for d in DEPTHS},
        "sit_labels": SIT_LABELS,
        "depth_labels": DEPTH_LABELS,
    }


# ---------------------------------------------------------------- tests
def shown(t: dict) -> dict:
    """A tally (power_engine.tally) as the site shows it."""
    n = t["games"]
    return {
        "games": n,
        "model_mae": round(t["model_abs"] / n, 3) if n else None,
        "line_mae": round(t["line_abs"] / n, 3) if n else None,
        "model_right": t["model_right"], "line_right": t["line_right"],
        "ats_w": t["ats_w"], "ats_l": t["ats_l"],
    }


def pooled(tallies) -> dict:
    tallies = list(tallies)
    return {k: round(sum(t[k] for t in tallies), 3) for k in tallies[0]}


def this_season_games(ws: PowerModelWorkspace, g: pd.DataFrame, P: pd.DataFrame, prior, W: dict) -> pd.DataFrame:
    """Every finished FBS-v-FBS game of the season with what was projected before its week: by this model, by the
    closing line, by ESPN FPI as it stood that week, and by the site's older SRS (from week 4, once it has games)."""
    F = E.features(g, P, prior, [SEASON])
    d = g.loc[F.index, ["gid", "wk", "hid", "aid", "neutral", "y", "line"]].copy()
    d["model"] = F[E.COLS].to_numpy() @ np.array([W[c] for c in E.COLS])
    fpi_path = RAW / f"cfb_fpi_weekly_{SEASON}.parquet"
    fpi = {}
    if fpi_path.exists():
        fw = pd.read_parquet(fpi_path, columns=["week", "team_id", "fpi"])
        fpi = {(int(r.week), int(r.team_id)): float(r.fpi) for r in fw.itertuples()}
    d["fpi"] = [fpi.get((int(w), int(h)), np.nan) - fpi.get((int(w), int(a)), np.nan) + (0.0 if n else FPI_HOME)
                for w, h, a, n in zip(d.wk, d.hid, d.aid, d.neutral)]
    d["old"] = np.nan
    for w in sorted(set(d.wk[d.wk >= 4])):
        r_old, h_old = ws.old_srs_before(int(w))
        k = d.wk == w
        d.loc[k, "old"] = [float(r_old[ws.tidx(h)] - r_old[ws.tidx(a)] + (0.0 if n else h_old)) for h, a, n in zip(d.hid[k], d.aid[k], d.neutral[k])]
    return d


def yardsticks(d: pd.DataFrame) -> dict:
    """Average miss and winners picked for each projection over the games that have a closing line."""
    d = d[d.line.notna()]
    out = {"games": int(len(d))}
    for key, col in (("model", "model"), ("line", "line"), ("fpi", "fpi"), ("old", "old")):
        k = d[col].notna()
        out[f"{key}_mae"] = round(float((d.loc[k, col] - d.loc[k, "y"]).abs().mean()), 3) if k.any() else None
        out[f"{key}_right"] = int(((d.loc[k, col] > 0) == (d.loc[k, "y"] > 0)).sum()) if k.any() else None
        out[f"{key}_games"] = int(k.sum())
    return out


def build_backtest(d: pd.DataFrame, fit: dict) -> dict:
    """Finished seasons from power_fit.json plus the current season so far, every game predicted out of sample."""
    by_season = {int(s): phases for s, phases in fit["forward_test"].items()}
    by_season[SEASON] = E.tally_by_phase(d.model.to_numpy(), d.y.to_numpy(), d.line.to_numpy(), d.wk.to_numpy())
    seasons = [{"season": s, "final": s < SEASON, **shown(pooled(ph.values()))} for s, ph in sorted(by_season.items())]
    phases = [{"key": key, "label": label, **shown(pooled(ph[key] for ph in by_season.values()))} for key, label, _, _ in E.PHASES]
    weeks = [{"week": int(w), **yardsticks(d[d.wk == w])} for w in sorted(set(d.wk))]
    return {
        "first_season": min(by_season),
        "seasons": seasons,
        "pooled": shown(pooled(p for ph in by_season.values() for p in ph.values())),
        "phases": [p for p in phases if p["games"]],
        "w4_13": shown(pooled(ph[k] for ph in by_season.values() for k in ("w4_8", "w9_13"))),
        "this_season": {"weeks": weeks, "w4_13": yardsticks(d[d.wk.between(4, 13)]), "all": yardsticks(d)},
    }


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
    E.refresh_caches()
    fit = json.loads((E.MODEL / "power_fit.json").read_text())
    assert fit["for_season"] == SEASON, f"data/model/power_fit.json was fitted for {fit['for_season']}; run pipeline/power_fit.py"
    W = fit["weights"]

    # ---- ratings
    g = E.load_games()
    P, scale = E.to_points(g, E.measures(g))
    prior = E.Prior(g, P, E.player_logs({SEASON - 1, SEASON}), E.talent_ranks())
    gs = g[g.season == SEASON]
    ws = PowerModelWorkspace()
    now = E.team_parts(gs, P, prior, W, season=SEASON, fbs=ws.fbs).set_index("team_id")            # every regular-season game so far
    pre = E.team_parts(gs, P, prior, W, week=1, season=SEASON, fbs=ws.fbs).set_index("team_id")    # before the first one

    # ---- unit ratings (descriptive)
    M = ws.units()
    meta_m = make_meta_dict(M, fit, scale)
    resume_teams = {int(t["id"]): t for t in json.loads((JSON_OUT / "resume.json").read_text())["teams"]}
    ts_by_id = ws.teams_df.set_index("team_id").to_dict("index")

    team_rows = []
    for tid in ws.fbs:
        v = ws.team_vector(M, tid)
        off_pts, def_pts = unit_points(ws, M, meta_m, v, tid)
        parts = {k: round(float(now.loc[tid, src]), 2) for k, src in (("results", "score"), ("plays", "play"), ("prior", "prior"))}
        power = round(parts["results"] + parts["plays"] + parts["prior"], 2)
        pre_rating = round(float(pre.loc[tid, ["score", "play", "prior"]].sum()), 2)
        rt = resume_teams.get(tid, {})
        ts = ts_by_id[tid]
        team_rows.append({
            "exact": {"power": float(now.loc[tid, ["score", "play", "prior"]].sum()), "off": off_pts, "def": def_pts},
            "team_id": tid,
            "team": ws.tname[tid],
            "conference": ts["conference"],
            "in_power_set": bool(ts["in_power_set"]),
            "wins": int(ts["wins"]),
            "losses": int(ts["losses"]),
            "power_rating": power,
            "results_part": parts["results"],
            "plays_part": parts["plays"],
            "prior_part": parts["prior"],
            "pre_rating": pre_rating,
            "vs_pre": round(power - pre_rating, 2),
            "off_rating": round(off_pts, 2),     # unit ratings (unit_points); not part of power_rating
            "def_rating": round(def_pts, 2),
            "active_qb": M["cur_qb_name"].get(tid),
            "active_qb_att": int(M["qb_att"].get(tid, 0)),
            "fpi": rt.get("fpi"),
            "fpi_rank": rt.get("fpi_rank"),
            # expected rate against an average opponent
            "sit_off_s": {b: round(meta_m["sit_mu_s"][b] + v["sit_O_s"][b], 4) for b in BKTS},
            "sit_def_s": {b: round(meta_m["sit_mu_s"][b] + v["sit_D_s"][b], 4) for b in BKTS},
            "sit_off_e": {b: round(meta_m["sit_mu_e"][b] + v["sit_O_e"][b], 3) for b in BKTS},
            "sit_def_e": {b: round(meta_m["sit_mu_e"][b] + v["sit_D_e"][b], 3) for b in BKTS},
            "dep_off": {d: round(meta_m["dep_mu"][d] + v["dep_O"][d], 3) for d in DEPTHS},
            "dep_def": {d: round(meta_m["dep_mu"][d] + v["dep_D"][d], 3) for d in DEPTHS},
            "vec": v,
        })

    # Ranks go by the unrounded numbers, so two teams that print the same rating are still in their true order
    for key in ("off", "def", "power"):
        team_rows.sort(key=lambda r: (-r["exact"][key], -r["wins"], r["team"]))
        for idx, r in enumerate(team_rows, 1):
            r[f"{key}_rank"] = idx
    for r in team_rows:
        del r["exact"]
    by_id = {r["team_id"]: r for r in team_rows}

    # ---- upcoming games
    by_game: dict[int, list] = {}
    for row in json.loads((JSON_OUT / "upcoming.json").read_text()):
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
        if a_id not in by_id or b_id not in by_id:
            continue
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
            **predict(by_id[a_id], by_id[b_id], site, meta_m["home_edge"]),
        })

    # ---- tests and outside comparisons
    backtest = build_backtest(this_season_games(ws, g, P, prior, W), fit)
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

    now_w, all_w = backtest["this_season"]["w4_13"], backtest["w4_13"]
    print(
        f"power_model.json: {len(team_rows)} teams, {len(upcoming_out)} upcoming projections; "
        f"{SEASON} weeks 4-13 average miss {now_w['model_mae']} (closing line {now_w['line_mae']}, FPI {now_w['fpi_mae']}, old SRS {now_w['old_mae']}); "
        f"{backtest['first_season']}-{SEASON} weeks 4-13 {all_w['model_mae']} (line {all_w['line_mae']}, {all_w['games']} games); FPI r={benchmarks['fpi_correlation']}"
    )
    print(f"situational_games.json: {len(sit_games['teams'])} teams written.")


if __name__ == "__main__":
    main()
