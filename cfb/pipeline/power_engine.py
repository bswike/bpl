"""The Power Model's rating engine. pipeline/power_fit.py fits its weights and pipeline/power_model.py builds
the site's file with it.

How a rating is made
    1. Every game gives four numbers from the home side's view, each scaled to points:
         m35     final margin, capped at 35
         al      average lead over the 60 minutes
         ed_sr   early-down (1st and 2nd) success-rate margin
         expl    explosive-play-rate margin (runs of 10+, passes of 20+)
    2. Before a given week each measure gets opponent-adjusted ridge ratings from the games already played
       (shrunk toward zero by LAM games, older games fading over TAU weeks, FCS games at W_FCS, every FCS
       opponent sharing one node):
             (L + LAM*I) r = b
    3. What is known before the season (last season's ratings, the two before that, the 247 talent rank, the
       program's level four to eight seasons back, returning production) goes through the same equation,
             (L + LAM*I) t = LAM * z
       which leaves the part of each preseason number that the games have not yet replaced.
    4. Predicted margin = sum_k beta_k (r_k[home] - r_k[away]) + sum_j gamma_j (t_j[home] - t_j[away]) + home edge.
       beta, gamma and the home edge come from one least-squares fit on earlier seasons. Nothing is hand-set.

LAM, TAU, W_FCS and the choice of measures were made on 2015-2021. Seasons from 2022 on were held back to test them.

Bowls and playoff games are week 99: they are predicted from the regular season's ratings and do not move them.

The closing betting line rides along in the game tables as a yardstick for the tests. It is never an input.
"""
import json
import tempfile
from math import erf, sqrt
from pathlib import Path

import numpy as np
import pandas as pd

from tendencies import read_plays

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
DERIVED = ROOT / "data" / "derived"
HIST = ROOT / "data" / "history"
PLAYERS = ROOT / "data" / "players"
JSON_OUT = ROOT / "data" / "json"
MODEL = ROOT / "data" / "model"

SEASON = 2026

MEASURES = ["m35", "al", "ed_sr", "expl"]                              # this season's games
PRIOR_MEASURES = ["m35", "ng", "al", "sr_ng", "epa_nt_ng", "ypp_ng"]    # what a finished season is summarised by
PRIOR = ["p1_score", "p1_pbp", "p2", "p3", "tal", "new", "base5", "known", "ret_pass", "ret_rush", "ret_rec"]
LAM, TAU, W_FCS = 2.0, 12.0, 0.35       # chosen on 2015-2021
SCALE_SEASONS = range(2009, 2015)       # seasons used only to put each measure on a points scale
FIT_FROM = 2015                         # first season with talent ranks
TEST_FROM = 2022                        # first held-back season
SD = 16.1                               # spread of the miss (2015-2021, out of season), for win probability
POSTSEASON = 99
COLS = [f"D_{c}" for c in MEASURES] + [f"Q_{z}" for z in PRIOR + ["fcs"]] + ["Hadj", "home"]

# play counts kept per game and offense; the ratings and the season summaries are sums of these
COUNTS = ["n", "expl", "ed_n", "ed_succ", "succ", "yds", "n_nt", "epa_nt", "n_ng", "succ_ng", "yds_ng", "n_nt_ng", "epa_nt_ng"]
GAME_COLUMNS = ["season", "gid", "date", "wk", "hid", "aid", "h_fbs", "a_fbs", "neutral", "y", "avg_lead", "ng_margin", "line",
                *[f"{side}_{c}" for side in "ha" for c in COUNTS]]
PBP_EXTRA = ["completion", "statYardage", "yds_rushed", "yds_receiving", "yds_sacked", "rush_td", "pass_td", "EPA",
             "fumble_lost", "int", "turnover_team"]
PHASES = (("w1_3", "Weeks 1-3", 1, 3), ("w4_8", "Weeks 4-8", 4, 8), ("w9_13", "Weeks 9-13", 9, 13),
          ("w14", "Weeks 14 and later", 14, 30), ("post", "Bowls and playoff", POSTSEASON, POSTSEASON))


# ---------------------------------------------------------------- play-by-play to per-game counts
def play_counts(pbp_path):
    """One row per game and offense. The plays are the ones pipeline/downs.py counts (runs and pass plays that
    stood, sacks included) and success is defined the same way.

    n plays, expl explosive plays (runs of 10+, pass plays of 20+), ed_* early downs, *_nt without the plays that
    ended in a turnover, *_ng outside garbage time (a lead of 38+ in the 2nd quarter, 28+ in the 3rd, 22+ in the 4th).
    """
    d, f, _ = read_plays(pbp_path, PBP_EXTRA)
    stood = ~f.wiped & (f.is_pass | f.is_run)
    d, f = d[stood], f[stood]
    run, pas = f.is_run.to_numpy(), f.is_pass.to_numpy()
    completed = (d.completion == 1).to_numpy()
    sacked = d.yds_sacked.notna().to_numpy()
    gain = np.where(run, d.yds_rushed, np.where(completed, d.yds_receiving.fillna(d.statYardage), np.where(sacked, d.yds_sacked, 0.0))).astype(float)
    gain = np.nan_to_num(gain)
    scored = np.where(run, d.rush_td == True, d.pass_td == True)  # noqa: E712
    down, dist = d["start.down"].to_numpy(), d["start.distance"].to_numpy()
    needed = np.where(down == 1, 0.5 * dist, np.where(down == 2, 0.7 * dist, dist))
    succ = ((gain >= needed) | scored).astype(float)
    epa_raw = d.EPA.astype(float).to_numpy()
    has_epa = np.isfinite(epa_raw)
    epa = np.where(has_epa, epa_raw, 0.0)
    quarter = d["period.number"].to_numpy()
    lead = np.abs(np.nan_to_num(d["start.pos_score_diff"].astype(float).to_numpy()))
    ng = ~(((quarter == 2) & (lead >= 38)) | ((quarter == 3) & (lead >= 28)) | ((quarter >= 4) & (lead >= 22)))
    turnover = (d["int"] == True).to_numpy() | ((d.fumble_lost == True) & (d.turnover_team == d.pos_team_id)).to_numpy()  # noqa: E712
    nt = ~turnover
    expl = ((run & (gain >= 10)) | (pas & (gain >= 20))).astype(float)
    early = down <= 2
    t = pd.DataFrame({
        "game_id": d.game_id.astype(int).to_numpy(), "off_id": d.pos_team_id.astype(int).to_numpy(), "def_id": d.def_pos_team_id.astype(int).to_numpy(),
        "n": 1.0, "expl": expl, "ed_n": early * 1.0, "ed_succ": succ * early, "succ": succ, "yds": gain,
        "n_nt": (nt & has_epa) * 1.0, "epa_nt": epa * nt,
        "n_ng": ng * 1.0, "succ_ng": succ * ng, "yds_ng": gain * ng, "n_nt_ng": (nt & ng & has_epa) * 1.0, "epa_nt_ng": epa * (nt & ng),
    })
    out = t.groupby(["game_id", "off_id", "def_id"], as_index=False).sum()
    whole = [c for c in COUNTS if not c.startswith("epa")]
    out[whole] = out[whole].round().astype(int)
    out[["epa_nt", "epa_nt_ng"]] = out[["epa_nt", "epa_nt_ng"]].round(4)
    return out[["game_id", "off_id", "def_id", *COUNTS]]


def closing_lines(pbp_path):
    """The closing line the feed carries, one row per game: the feed's home team and the margin the line gave it."""
    p = pd.read_parquet(pbp_path, columns=["game_id", "homeTeamId", "homeTeamSpread", "gameSpreadAvailable"])
    p = p[p.homeTeamId.notna()].drop_duplicates("game_id")
    p = p[p.gameSpreadAvailable == True]  # noqa: E712
    return pd.DataFrame({"game_id": p.game_id.astype(int), "home_id": p.homeTeamId.astype(int), "line": p.homeTeamSpread.astype(float)}).sort_values("game_id")


def clean_feed(pbp_path, folder):
    """Past seasons' feeds have a handful of rows with no team ids, which the play readers do not expect.
    Returns the path of a copy without them."""
    need = sorted({"game_id", "homeTeamId", "homeTeamSpread", "gameSpreadAvailable", *PBP_EXTRA, *_feed_columns()})
    raw = pd.read_parquet(pbp_path, columns=need)
    raw = raw[raw.pos_team_id.notna() & raw.def_pos_team_id.notna() & raw.homeTeamId.notna()]
    out = Path(folder) / Path(pbp_path).name
    raw.to_parquet(out, index=False)
    return out


def _feed_columns():
    from tendencies import PBP_COLUMNS
    return PBP_COLUMNS


# ---------------------------------------------------------------- game tables
def _attach(g, counts, lines, control):
    """Add game control, each side's play counts and the closing line to a table of games (gid, hid, aid)."""
    home = control.rename(columns={"game_id": "gid", "team_id": "hid"})[["gid", "hid", "avg_lead", "ng_margin"]]
    g = g.merge(home, on=["gid", "hid"], how="left")
    for side, key in (("h", "hid"), ("a", "aid")):
        c = counts.rename(columns={"game_id": "gid", "off_id": key, **{k: f"{side}_{k}" for k in COUNTS}}).drop(columns=["def_id"])
        g = g.merge(c, on=["gid", key], how="left")
    ln = lines.rename(columns={"game_id": "gid", "home_id": "feed_home"})
    g = g.merge(ln, on="gid", how="left")
    g["line"] = np.where(g.feed_home.isna() | (g.feed_home == g.hid), g.line, -g.line)   # the feed's home team can be the other side at neutral sites
    return g[GAME_COLUMNS]


def refresh_caches(season=SEASON):
    """Rebuild the two per-game caches of the current season when the play-by-play feed is on disk."""
    pbp = RAW / f"play_by_play_{season}.parquet"
    if not pbp.exists():
        print("WARNING: play-by-play file not found; using data/derived/power_by_game.csv and closing_lines.csv as they are (run pipeline/fetch_raw.sh to recompute)")
        return False
    play_counts(pbp).to_csv(DERIVED / "power_by_game.csv", index=False)
    closing_lines(pbp).to_csv(DERIVED / "closing_lines.csv", index=False)
    return True


def season_games(season=SEASON):
    """The current season's finished games in the layout of the history table, from the schedule and the caches."""
    s = pd.read_csv(RAW / f"cfb_schedule_{season}.csv", low_memory=False)
    s = s[s.status_type_completed == True]  # noqa: E712
    fbs = {int(t["team_id"]) for t in json.loads((JSON_OUT / "team_summary.json").read_text())}
    g = pd.DataFrame({
        "season": season, "gid": s.id.astype(int), "date": s.date.astype(str).str[:10],
        "wk": np.where(s.season_type.astype(int) == 2, s.week.astype(int), POSTSEASON),
        "hid": s.home_id.astype(int), "aid": s.away_id.astype(int), "neutral": s.neutral_site.astype(bool),
        "y": (s.home_score.astype(int) - s.away_score.astype(int)).astype(float),
    })
    g["h_fbs"], g["a_fbs"] = g.hid.isin(fbs), g.aid.isin(fbs)
    counts = pd.read_csv(DERIVED / "power_by_game.csv")
    missing = set(g.gid) - set(counts.game_id)
    assert not missing, f"{len(missing)} completed games have no play counts; run pipeline/fetch_raw.sh and rebuild"
    return _attach(g, counts, pd.read_csv(DERIVED / "closing_lines.csv"), pd.read_csv(DERIVED / "game_control_by_game.csv"))


def history_games(season, pbp_path, folder):
    """One finished past season in the layout of the history table, from that season's feed (pipeline/fetch_history.sh),
    data/history/games.csv and data/derived/history/game_control_<season>.csv."""
    hg = pd.read_csv(HIST / "games.csv", low_memory=False)
    hg = hg[hg.season == season].sort_values(["game_id", "site"])
    rows = {}
    for r in hg.itertuples():          # two rows per game between FBS teams; the first one fixes which side is "home"
        if r.game_id in rows:
            continue
        away = r.site == "Away"
        rows[r.game_id] = dict(
            season=season, gid=int(r.game_id), date=r.date, wk=int(r.week) if r.season_type == "Regular" else POSTSEASON,
            hid=int(r.opp_id if away else r.team_id), aid=int(r.team_id if away else r.opp_id), neutral=r.site == "Neutral",
            y=float(r.points_against - r.points_for if away else r.points_for - r.points_against))
    g = pd.DataFrame(rows.values())
    ts = pd.read_csv(HIST / "team_seasons.csv", usecols=["season", "team_id"])
    fbs = set(ts[ts.season == season].team_id.astype(int))
    g["h_fbs"], g["a_fbs"] = g.hid.isin(fbs), g.aid.isin(fbs)
    clean = clean_feed(pbp_path, folder)
    return _attach(g, play_counts(clean), closing_lines(clean), pd.read_csv(DERIVED / "history" / f"game_control_{season}.csv"))


def load_games(season=SEASON, with_current=True):
    """Every game the model knows: the history table, plus the current season so far."""
    g = pd.read_parquet(MODEL / "games_history.parquet")
    g = g[g.season < season]
    if with_current:
        g = pd.concat([g, season_games(season)], ignore_index=True)
    g = g.reset_index(drop=True)
    g["both"] = g.h_fbs & g.a_fbs
    g["home"] = (~g.neutral).astype(float)
    return g


# ---------------------------------------------------------------- per-game measures
def _div(a, b):
    a = np.asarray(a, float); b = np.asarray(b, float)
    return np.where(b > 0, a / np.where(b > 0, b, 1), np.nan)


def measures(g):
    """Per-game measures, home minus away, in natural units."""
    m = pd.DataFrame(index=g.index)
    rate = lambda num, den: _div(g[f"h_{num}"], g[f"h_{den}"]) - _div(g[f"a_{num}"], g[f"a_{den}"])  # noqa: E731
    m["m35"] = np.clip(g.y.to_numpy(), -35, 35)
    m["ng"] = g.ng_margin.clip(-35, 35)             # margin when garbage time began
    m["al"] = g.avg_lead
    m["ed_sr"] = rate("ed_succ", "ed_n")
    m["expl"] = rate("expl", "n")
    m["sr_ng"], m["epa_nt_ng"], m["ypp_ng"] = rate("succ_ng", "n_ng"), rate("epa_nt_ng", "n_nt_ng"), rate("yds_ng", "n_ng")
    thin = ((g.h_n_ng < 15) | (g.a_n_ng < 15)).to_numpy()   # too few non-garbage plays: use all plays
    for a, v in (("sr_ng", rate("succ", "n")), ("epa_nt_ng", rate("epa_nt", "n_nt")), ("ypp_ng", rate("yds", "n"))):
        m[a] = np.where(thin, v, m[a])
    return m


def to_points(g, m):
    """Scale each measure to points (slope of the final margin on it, same game, SCALE_SEASONS only). Games without
    play-by-play take the value the capped margin implies, so every measure covers the same games."""
    fit = (g.season.isin(SCALE_SEASONS) & g.both).to_numpy()
    y = g.y.to_numpy(); base = m["m35"].to_numpy()
    out, scale = pd.DataFrame(index=g.index), {}
    for c in m.columns:
        v = m[c].to_numpy(dtype=float)
        ok = fit & np.isfinite(v)
        scale[c] = float(np.sum(v[ok] * y[ok]) / np.sum(v[ok] ** 2))
        p = v * scale[c]
        if c != "m35":
            k = float(np.sum(p[ok] * base[ok]) / np.sum(base[ok] ** 2))
            p = np.where(np.isfinite(p), p, k * base)
        out[c] = p
    return out, scale


# ---------------------------------------------------------------- ridge ratings
def solve(h, a, w, Y, home, Z, lam, n):
    """h, a: team index of each game; w: game weights; Y: games x K measures; Z: n x J preseason numbers.
    Returns ratings (n x K), each team's share of home games in rating units (n), and what is left of Z (n x J)."""
    L = np.zeros((n, n))
    np.add.at(L, (h, h), w); np.add.at(L, (a, a), w); np.add.at(L, (h, a), -w); np.add.at(L, (a, h), -w)
    L[np.diag_indices(n)] += lam
    B = np.zeros((n, Y.shape[1] + 1))
    WY = np.column_stack([Y, home]) * w[:, None]
    np.add.at(B, h, WY); np.add.at(B, a, -WY)
    sol = np.linalg.solve(L, np.column_stack([B, lam * Z]))
    k = Y.shape[1]
    return sol[:, :k], sol[:, k], sol[:, k + 1:]


def season_index(gs, fbs=None):
    """FBS teams get a node each; every FCS opponent shares the last node. fbs: the season's FBS teams, when the
    games so far do not show them all."""
    fbs = sorted(fbs) if fbs is not None else sorted(set(gs.hid[gs.h_fbs]) | set(gs.aid[gs.a_fbs]))
    ix = {t: i for i, t in enumerate(fbs)}
    n = len(fbs) + 1
    h = np.array([ix.get(t, n - 1) for t in gs.hid]); a = np.array([ix.get(t, n - 1) for t in gs.aid])
    return fbs, n, h, a


def final_ratings(g, P):
    """End-of-season ratings of each season (all games, home edge removed): {season: DataFrame by team}."""
    out = {}
    for s, gs in g.groupby("season"):
        fbs, n, h, a = season_index(gs)
        w = np.where(gs.both, 1.0, W_FCS)
        Y = P.loc[gs.index, PRIOR_MEASURES].to_numpy(); home = gs.home.to_numpy()
        none = np.zeros((n, 0))
        R, _, _ = solve(h, a, w, Y, home, none, 1.0, n)
        hfa = np.array([np.average((Y[:, k] - (R[h, k] - R[a, k]))[home > 0], weights=w[home > 0]) for k in range(Y.shape[1])])
        R, _, _ = solve(h, a, w, Y - np.outer(home, hfa), home, none, 1.0, n)
        df = pd.DataFrame(R[:-1], index=fbs, columns=PRIOR_MEASURES)
        out[s] = df - df.mean()
    return out


# ---------------------------------------------------------------- what is known before a week
def player_logs(seasons=None):
    """Player game logs from data/players (built from ESPN box scores): one row per player, team and game he appears
    in, with his pass attempts, rushing yards and receiving yards."""
    def num(x):
        try:
            return float(x)
        except (TypeError, ValueError):
            return 0.0

    rows = []
    for path in sorted(PLAYERS.glob("[0-9]*.json")):
        for pid, p in json.loads(path.read_text()).items():
            for s in p["seasons"]:
                if seasons is not None and int(s["season"]) not in seasons:
                    continue
                per = {}
                for cat, body in s["cats"].items():
                    for r in body["rows"]:
                        e = per.setdefault(int(r[0]), [0.0, 0.0, 0.0])
                        if cat == "passing":
                            made = str(r[1]).split("/")
                            e[0] += num(made[1]) if len(made) == 2 else 0.0
                        elif cat == "rushing":
                            e[1] += num(r[2])
                        elif cat == "receiving":
                            e[2] += num(r[2])
                rows += [(int(pid), int(s["season"]), int(s["team_id"]), gid, *e) for gid, e in per.items()]
    return pd.DataFrame(rows, columns=["pid", "season", "team", "gid", "pass_att", "rush_yds", "rec_yds"])


def talent_ranks(season=SEASON):
    """{(season, team id): 247 talent rank}: past seasons from the history table, the current one from team_summary.json."""
    ts = pd.read_csv(HIST / "team_seasons.csv", usecols=["season", "team_id", "talent_rank"]).dropna()
    tal = {(int(s), int(t)): float(r) for s, t, r in zip(ts.season, ts.team_id, ts.talent_rank)}
    for t in json.loads((JSON_OUT / "team_summary.json").read_text()):
        if t.get("talent_rank") is not None:
            tal[(season, int(t["team_id"]))] = float(t["talent_rank"])
    return tal


class Prior:
    def __init__(self, g, P, players, talent):
        self.fin = final_ratings(g, P)
        self.tal = talent
        t = players.copy()
        t["wk"] = t.gid.map(dict(zip(g.gid, g.wk)))
        t = t.dropna(subset=["wk"])
        units = ["pass_att", "rush_yds", "rec_yds"]
        self.by_pt = t.groupby(["season", "team", "pid"])[units].sum().clip(lower=0)     # a player's season with one team
        self.by_t = self.by_pt.groupby(level=[0, 1]).sum()
        self.first = {k: d for k, d in t.groupby(["season", "team", "pid"]).wk.min().reset_index().groupby(["season", "team"])}
        self._ret = {}

    def returning(self, season, week):
        """Share of last season's passing, rushing and receiving that belongs to players who have already appeared this
        season (before `week`), per team, centred on the teams that have played. Unknown in week 1."""
        key = (season, week)
        if key not in self._ret:
            rows = {}
            for (s, team), d in self.first.items():
                if s != season or (season - 1, team) not in self.by_t.index:
                    continue
                seen = d.pid[d.wk < week]
                if not len(seen):
                    continue
                here = self.by_pt.loc[(season - 1, team)].reindex(seen).fillna(0.0).to_numpy().sum(axis=0)
                tot = np.maximum(self.by_t.loc[(season - 1, team)].to_numpy(), 1.0)
                rows[team] = np.minimum(1.0, here / tot)
            if rows:
                mu = np.mean(list(rows.values()), axis=0)
                rows = {t: v - mu for t, v in rows.items()}
            self._ret[key] = rows
        return self._ret[key]

    def z(self, season, fbs, week):
        """n_fbs x len(PRIOR) table of preseason numbers."""
        Z = np.zeros((len(fbs), len(PRIOR)))
        f1, f2, f3 = self.fin.get(season - 1), self.fin.get(season - 2), self.fin.get(season - 3)
        comp = lambda f, t: float(f.loc[t].mean()) if (f is not None and t in f.index) else None  # noqa: E731
        ret = self.returning(season, week)
        for i, t in enumerate(fbs):
            if f1 is not None and t in f1.index:
                Z[i, 0] = f1.loc[t, ["m35", "ng", "al"]].mean()                 # last season, score-based
                Z[i, 1] = f1.loc[t, ["sr_ng", "epa_nt_ng", "ypp_ng"]].mean()    # last season, play-based
            else:
                Z[i, 5] = 1.0                                                   # no FBS rating last season
            c2, c3 = comp(f2, t), comp(f3, t)
            Z[i, 2] = c2 if c2 is not None else (Z[i, 0] + Z[i, 1]) / 2 - 3.0 * Z[i, 5]
            Z[i, 3] = c3 if c3 is not None else Z[i, 2]
            Z[i, 4] = np.log(133.0) - np.log(self.tal.get((season, t), 120.0) + 3.0)
            old = [float(self.fin[s].loc[t].mean()) for s in range(season - 8, season - 3) if s in self.fin and t in self.fin[s].index]
            Z[i, 6] = np.mean(old) if old else Z[i, 3]                          # program level, 4-8 seasons back
            if t in ret:
                Z[i, 7] = 1.0
                Z[i, 8:11] = ret[t]
        return Z


def ratings_before(gs, P, prior, week, season=None, fbs=None):
    """Everything known about a season's teams before `week`: (fbs ids, n, h, a, R, home share, T)."""
    season = int(gs.season.iloc[0]) if season is None else season
    fbs, n, h, a = season_index(gs, fbs)
    wk = gs.wk.to_numpy()
    tr = wk < week
    wt = np.where(gs.both.to_numpy(), 1.0, W_FCS)[tr]
    if tr.any():
        age = (min(week, wk[tr].max() + 1) - wk[tr]).astype(float)
        wt = wt * np.exp(-(age - 1) / TAU)
    Z = np.vstack([prior.z(season, fbs, week), np.zeros((1, len(PRIOR)))])
    Z = np.column_stack([Z, np.r_[np.zeros(n - 1), 1.0]])            # last column: the pooled FCS side
    R, rh, T = solve(h[tr], a[tr], wt, P.loc[gs.index[tr], MEASURES].to_numpy(), gs.home.to_numpy()[tr], Z, LAM, n)
    return fbs, n, h, a, R, rh, T


def features(g, P, prior, seasons):
    """One row per FBS-v-FBS game: rating gaps as they stood before that game's week."""
    rows = []
    for s in seasons:
        gs = g[g.season == s]
        wk = gs.wk.to_numpy(); both = gs.both.to_numpy()
        for w in sorted(set(wk[both])):
            fbs, n, h, a, R, rh, T = ratings_before(gs, P, prior, w)
            tg = (wk == w) & both
            d = lambda X: X[h[tg]] - X[a[tg]]  # noqa: E731
            f = pd.DataFrame(d(R), columns=[f"D_{c}" for c in MEASURES], index=gs.index[tg])
            f["Hadj"] = d(rh)
            for j, zn in enumerate(PRIOR + ["fcs"]):
                f[f"Q_{zn}"] = d(T[:, j])
            f["home"] = gs.home.to_numpy()[tg]
            rows.append(f)
    return pd.concat(rows)[COLS].sort_index()


def fit_weights(F, y, mask):
    return dict(zip(COLS, np.linalg.lstsq(F.loc[mask, COLS].to_numpy(), y[mask], rcond=None)[0].tolist()))


def team_parts(gs, P, prior, W, week=POSTSEASON, season=None, fbs=None):
    """Each FBS team's rating before `week`, in the three parts it is the sum of: what its results say (capped margin,
    average lead), what its plays say (early-down success, explosive plays) and what is left of the preseason numbers.
    Points against an average FBS team on a neutral field."""
    fbs, n, h, a, R, rh, T = ratings_before(gs, P, prior, week, season, fbs)
    part = {
        "score": W["D_m35"] * R[:, 0] + W["D_al"] * R[:, 1] + W["Hadj"] * rh,
        "play": W["D_ed_sr"] * R[:, 2] + W["D_expl"] * R[:, 3],
        "prior": sum(W[f"Q_{z}"] * T[:, j] for j, z in enumerate(PRIOR + ["fcs"])),
    }
    t = pd.DataFrame({"team_id": fbs})
    for k, v in part.items():
        t[k] = v[:-1] - v[:-1].mean()
    return t


def win_prob(margin):
    return 0.5 * (1.0 + erf(margin / SD / sqrt(2.0)))


# ---------------------------------------------------------------- scoring a set of predictions
def tally(pred, y, line):
    """The sums behind every test number, over games that have a closing line. Against the spread: the side the
    model is on when it disagrees with the line, pushes left out."""
    pred, y, line = (np.asarray(v, float) for v in (pred, y, line))
    ok = np.isfinite(line) & np.isfinite(pred)
    p, yy, ln = pred[ok], y[ok], line[ok]
    edge, res = p - ln, yy - ln
    bet = (np.abs(edge) > 1e-9) & (res != 0)
    won = int((np.sign(edge[bet]) == np.sign(res[bet])).sum())
    return {
        "games": int(ok.sum()),
        "model_abs": round(float(np.abs(p - yy).sum()), 3), "line_abs": round(float(np.abs(ln - yy).sum()), 3),
        "model_right": int(((p > 0) == (yy > 0)).sum()), "line_right": int(((ln > 0) == (yy > 0)).sum()),
        "ats_w": won, "ats_l": int(bet.sum()) - won,
    }


def tally_by_phase(pred, y, line, wk):
    wk = np.asarray(wk)
    return {key: tally(pred[(wk >= lo) & (wk <= hi)], y[(wk >= lo) & (wk <= hi)], line[(wk >= lo) & (wk <= hi)]) for key, _, lo, hi in PHASES}


def history_table(seasons):
    """Rebuild the history table for these seasons from the raw feeds (several minutes for all of them)."""
    with tempfile.TemporaryDirectory() as folder:
        return pd.concat([history_games(s, RAW / "history" / f"play_by_play_{s}.parquet", folder) for s in seasons], ignore_index=True)
