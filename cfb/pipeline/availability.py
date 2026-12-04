#!/usr/bin/env python3
"""Who played: which regulars have a box-score line in each game, which games a team played without an established
starter, and what such games have cost on average.

    python pipeline/availability.py                   the season's file, data/json/availability.json (after boxscores.py)
    python pipeline/availability.py fit               once a year: data/model/availability_fit.json
    python pipeline/availability.py history [years]   rebuild data/model/onfield_history.parquet from the past-season feeds

What the data can and cannot say
    A player with no box-score line did not play, or played and recorded nothing. The play-by-play settles it for
    passers, runners and receivers: anyone it names on a snap of the game was on the field (a receiver held without a
    catch, a quarterback hurt before his first throw). So a player PLAYED a game when he has a passing, rushing,
    receiving or defensive line in its box score or is named on one of its snaps, and was OUT otherwise. A defender
    with no tackle and an offensive lineman look the same as an absent player, and nothing here says why a player was
    out: injury, benching and suspension are alike.

The starters whose absence is flagged (rules fixed on 2026-12-03, before any outcome was looked at)
    quarterback   the same player led the team in pass attempts, with at least half of them, in each of its two
                  previous games this season. `led` counts how many straight games he had led coming in.
                    out1     he is out: the first game without him
                    later    a later game of the same absence
                    back     his first game back
                    partial  he plays, but throws fewer than half the team's passes
    runner        the season-to-date leader in carries among players with fewer than 10 pass attempts, with at least
                  30% of those carries, after two games or more, who played the game before.
    receiver      the season-to-date leader in receiving yards with at least 20% of them, same conditions.
                    out1 / later / back as above; `shut` when he plays without a carry or a catch.
    A quarterback change inside a game is shown on the site and is no part of the fit: one of the grid's
    quarterbacks took the game's first dropback and none in the later half of the team's, of 10 or more, in a game
    the team did not win by 21 or more (a starter sat down in a rout is not a change).
    One correction was made the same day, after the first fit: "played" as defined above. Until then a runner or
    receiver whose only line was a tackle counted as out, and one held without a catch or a line counted as not
    having played the game before. The fit was run again; what moved is in docs/methodology.md.

What an absence costs (the `fit` command)
    Every game between FBS teams since 2015 has the Power Model's projection as it stood before the game
    (pipeline/power_engine.py). The miss, final margin minus projection, is regressed on the labels above, home side
    minus away side, all in one fit so that one absence is not charged with another's cost. Only finished seasons go
    in. A quarterback's first game out gets a straight line in `led` (2 to 8 or more, the cut named beforehand), not
    bins: the bins are printed as a check, and two of them traded places when one season was left out. The closing
    line's distance from the projection gets the same regression, as a yardstick for how much of the absence the
    market had priced; it is never an input.
"""
import json
import sys
from datetime import datetime, timezone

import numpy as np
import pandas as pd

import power_engine as E
from tendencies import read_plays

FIT_PATH = E.MODEL / "availability_fit.json"
ONFIELD_HISTORY = E.MODEL / "onfield_history.parquet"
ONFIELD_SEASON = E.DERIVED / "onfield_by_game.csv"

RB_SHARE, WR_SHARE = 0.30, 0.20           # least share of the team's carries / receiving yards for a "lead" player
PASSER_ATTEMPTS = 10                      # a player with this many pass attempts to date is not a runner
LED_CAP, LED_CENTRE = 8, 4                # the line in `led`: capped at 8 straight games, centred on 4
QB_BINS = ((2, 3), (4, 5), (6, 7), (8, 999))    # the same events in bins, printed by the fit as a check
# who gets a row in the grid: (role, most rows, least season volume); see regulars()
GRID = (("QB", 3, 20), ("RB", 3, 20), ("REC", 6, 8), ("DEF", 12, 10))
ROLE_STAT = {"QB": "att", "RB": "car", "REC": "rec", "DEF": "tkl"}
REST_MARGIN = 21                          # no in-game quarterback change is flagged in a win this big


def num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return 0.0


# ---------------------------------------------------------------- box scores and play-by-play
def box_logs():
    """One row per player, team and game from data/players (pipeline/boxscores.py): pass attempts and yards, carries
    and rushing yards, catches and receiving yards, tackles. `off` marks a passing, rushing or receiving line and
    `dfn` a defensive one."""
    rows = []
    for path in sorted(E.PLAYERS.glob("[0-9]*.json")):
        for pid, p in json.loads(path.read_text()).items():
            for s in p["seasons"]:
                per = {}
                for cat, body in s["cats"].items():
                    if cat not in ("passing", "rushing", "receiving", "defensive"):
                        continue
                    for r in body["rows"]:
                        e = per.setdefault(int(r[0]), [0.0] * 9)
                        if cat == "passing":
                            made = str(r[1]).split("/")
                            e[0] += num(made[1]) if len(made) == 2 else 0.0
                            e[1] += num(r[2])
                        elif cat == "rushing":
                            e[2] += num(r[1]); e[3] += num(r[2])
                        elif cat == "receiving":
                            e[4] += num(r[1]); e[5] += num(r[2])
                        else:
                            e[6] += num(r[1]); e[8] = 1.0
                        if cat != "defensive":
                            e[7] = 1.0
                rows += [(int(pid), p["name"], int(s["season"]), int(s["team_id"]), gid, *e) for gid, e in per.items()]
    return pd.DataFrame(rows, columns=["pid", "name", "season", "team", "gid", "att", "pass_yds", "car", "rush_yds", "rec", "rec_yds", "tkl", "off", "dfn"])


def engine_logs(logs):
    """The same lines in the layout power_engine.player_logs returns, so the files are read once."""
    t = logs[logs.off > 0]
    return pd.DataFrame({"pid": t.pid, "season": t.season, "team": t.team, "gid": t.gid, "pass_att": t.att, "rush_yds": t.rush_yds, "rec_yds": t.rec_yds})


def named_in_feed(pbp_path):
    """(game, player) for everyone a feed names as passer, runner or receiver on any snap."""
    p = pd.read_parquet(pbp_path, columns=["game_id", "passer_player_id", "rusher_player_id", "receiver_player_id"])
    out = []
    for c in ("passer_player_id", "rusher_player_id", "receiver_player_id"):
        pid = pd.to_numeric(p[c], errors="coerce")
        ok = pid.notna() & (pid > 0) & p.game_id.notna()
        out.append(pd.DataFrame({"gid": p.game_id[ok].astype(int), "pid": pid[ok].astype(int)}))
    return pd.concat(out).drop_duplicates().sort_values(["gid", "pid"]).reset_index(drop=True)


def onfield_season(season=E.SEASON):
    """The current season's (game, player) pairs named on a snap, with each passer's dropbacks in order: how many,
    which of the team's dropbacks were his first and last, and in which quarters. Rebuilt from the play-by-play
    feed when it is on disk, read from data/derived/onfield_by_game.csv when it is not."""
    pbp = E.RAW / f"play_by_play_{season}.parquet"
    if not pbp.exists():
        print(f"WARNING: play-by-play file not found; using {ONFIELD_SEASON.name} as it is (run pipeline/fetch_raw.sh to recompute)")
        return pd.read_csv(ONFIELD_SEASON)
    d, f, _ = read_plays(pbp, ["passer_player_id"])
    p = d[(~f.wiped & f.is_pass).to_numpy()].copy()
    p["pid"] = pd.to_numeric(p.passer_player_id, errors="coerce")
    p = p[p.pid.notna() & (p.pid > 0)]
    p["idx"] = p.groupby(["game_id", "pos_team_id"]).cumcount() + 1          # read_plays returns the snaps in order
    passers = p.groupby(["game_id", "pid"], as_index=False).agg(
        db=("idx", "size"), db_first=("idx", "min"), db_last=("idx", "max"), q_first=("period.number", "min"), q_last=("period.number", "max"))
    passers = passers.rename(columns={"game_id": "gid"}).astype(int)
    out = named_in_feed(pbp).merge(passers, on=["gid", "pid"], how="left")
    for c in ("db", "db_first", "db_last", "q_first", "q_last"):
        out[c] = out[c].fillna(0).astype(int)
    out.to_csv(ONFIELD_SEASON, index=False)
    return out


def rebuild_history(seasons):
    """data/model/onfield_history.parquet: (season, game, player) named on a snap in the past-season feeds."""
    old = pd.read_parquet(ONFIELD_HISTORY) if ONFIELD_HISTORY.exists() else None
    seasons = seasons or list(range(E.FIT_FROM, E.SEASON))
    parts = [] if old is None else [old[~old.season.isin(seasons)]]
    for s in seasons:
        t = named_in_feed(E.RAW / "history" / f"play_by_play_{s}.parquet")
        parts.append(t.assign(season=s)[["season", "gid", "pid"]])
        print(f"  {s}: {len(t)} players named in {t.gid.nunique()} games")
    table = pd.concat(parts, ignore_index=True).sort_values(["season", "gid", "pid"]).reset_index(drop=True).astype("int64")
    E.MODEL.mkdir(parents=True, exist_ok=True)
    table.to_parquet(ONFIELD_HISTORY, index=False)
    print(f"{ONFIELD_HISTORY.name}: {len(table)} rows, {int(table.season.min())}-{int(table.season.max())}")


# ---------------------------------------------------------------- labels
def team_games(g):
    """One row per FBS team and game, in playing order. side is +1 for the home column of the game table."""
    cols = ["season", "gid", "date", "wk", "team", "opp", "side", "both"]
    h = g[g.h_fbs].rename(columns={"hid": "team", "aid": "opp"}).assign(side=1)
    a = g[g.a_fbs].rename(columns={"aid": "team", "hid": "opp"}).assign(side=-1)
    return pd.concat([h[cols], a[cols]], ignore_index=True).sort_values(["season", "team", "date", "gid"]).reset_index(drop=True)


def qb_states(tg, logs, played):
    """Label every team-game by its quarterback situation (see the header). One row per row of `tg`. `ret` is a
    missing starter who is back in this game, also when the game carries another label."""
    by = {k: d for k, d in logs[logs.att > 0].groupby(["team", "gid"])}
    rows = []
    for (_, team), d in tg.groupby(["season", "team"], sort=False):
        hist = []            # (lead passer, his share) of each earlier game with a passing line
        spell = None         # [the missing starter, games missed so far]
        for r in d.itertuples():
            box = by.get((team, r.gid))
            if box is None:                       # no passer on record: the game cannot be read either way
                rows.append((r.gid, team, "nobox", None, 0, 0, None))
                continue
            att = dict(zip(box.pid, box.att))
            total = sum(att.values())
            lead = max(att, key=att.get)
            ret = None
            if spell is not None and (r.gid, spell[0]) in played:
                ret, spell = spell[0], None
            inc = hist[-1][0] if len(hist) >= 2 and hist[-1][0] == hist[-2][0] and hist[-1][1] >= 0.5 and hist[-2][1] >= 0.5 else None
            state, who, k = "none", None, 0
            if inc is not None:
                who, mine = inc, att.get(inc, 0.0)
                if (r.gid, inc) not in played:
                    state, k, spell = "out1", 1, [inc, 1]
                elif mine / total < 0.5:
                    state = "partial"
                else:
                    state = "full"
            if state != "out1":
                if ret is not None:
                    state, who = "back", ret
                elif spell is not None:
                    spell[1] += 1
                    if state in ("none", "full"):
                        state, who, k = "later", spell[0], spell[1]
            led = 0                                # straight games `who` had led coming in
            for hl, hs in reversed(hist):
                if hl != who or hs < 0.5:
                    break
                led += 1
            rows.append((r.gid, team, state, who, k, led, ret))
            hist.append((lead, att[lead] / total))
    return pd.DataFrame(rows, columns=["gid", "team", "st", "pid", "k", "led", "ret"])


def top_option(tg, logs, col, share_min, played, exclude_passers=False):
    """Label every team-game by its season-to-date leader in `col` (carries or receiving yards): `full` when he has a
    carry or a catch, `shut` when he played without either, `out1` when he is out, then `later` and `back`. `share`
    is his part of the team's total coming in."""
    by = {k: d for k, d in logs[logs.off > 0].groupby(["team", "gid"])}
    rows = []
    for (_, team), d in tg.groupby(["season", "team"], sort=False):
        tot, passes, n_games, before, spell = {}, {}, 0, None, None      # before: the last game that could be read
        for r in d.itertuples():
            box = by.get((team, r.gid))
            if box is None or not (box[col] > 0).any():
                rows.append((r.gid, team, "nobox", None, 0, np.nan))
                continue
            here = set(box.pid[(box.car > 0) | (box.rec > 0)])
            state, who, k, share = "none", None, 0, np.nan
            if n_games >= 2:
                cand = {p: v for p, v in tot.items() if not (exclude_passers and passes.get(p, 0.0) >= PASSER_ATTEMPTS)}
                if cand:
                    top = max(cand, key=cand.get)
                    sh = cand[top] / max(sum(cand.values()), 1.0)
                    if sh >= share_min and (before, top) in played:
                        who, share = top, sh
                        state = "full" if top in here else ("shut" if (r.gid, top) in played else "out1")
                        if state == "out1":
                            spell, k = [top, 1], 1
            if state != "out1" and spell is not None:
                if (r.gid, spell[0]) in played:
                    if state in ("none", "full"):
                        state, who = "back", spell[0]
                    spell = None
                else:
                    spell[1] += 1
                    if state in ("none", "full"):
                        state, who, k = "later", spell[0], spell[1]
            rows.append((r.gid, team, state, who, k, share))
            for pid, v, pa in zip(box.pid, box[col], box.att):
                if v > 0:
                    tot[pid] = tot.get(pid, 0.0) + v
                passes[pid] = passes.get(pid, 0.0) + pa
            n_games += 1
            before = r.gid
    return pd.DataFrame(rows, columns=["gid", "team", "st", "pid", "k", "share"])


def played_set(logs, named):
    """(game, player) for everyone who played: a line in the box score, or named on a snap."""
    return set(zip(logs.gid.astype(int), logs.pid.astype(int))) | {(int(g), int(p)) for g, p in named}


def labels(tg, logs, named):
    """The three label tables side by side: one row per team-game with qb_*, rb_* and wr_* columns."""
    played = played_set(logs, named)
    out = tg.copy()
    for prefix, t in (("qb", qb_states(tg, logs, played)),
                      ("rb", top_option(tg, logs, "car", RB_SHARE, played, exclude_passers=True)),
                      ("wr", top_option(tg, logs, "rec_yds", WR_SHARE, played))):
        t = t.rename(columns={c: f"{prefix}_{c}" for c in t.columns if c not in ("gid", "team")})
        out = out.merge(t, on=["gid", "team"], how="left")
    return out


def led_x(led):
    """Where a quarterback's run of games led sits on the fitted line."""
    return float(min(int(led), LED_CAP) - LED_CENTRE)


def qb_cost(fit_json, led, postseason):
    """Average miss in the first game without an established quarterback: {pts, se, games}."""
    if postseason:
        c = fit_json["costs"]["qb_bowl"]
        return {"pts": c["pts"], "se": c["se"], "games": c["games"]}
    f, x = fit_json["qb_first"], led_x(led)
    var = f["var_at"] + x * x * f["var_slope"] + 2 * x * f["cov"]
    return {"pts": round(f["at_centre"] + f["per_game"] * x, 1), "se": round(float(np.sqrt(var)), 1), "games": f["games"]}


def events(lab):
    """What each team-game is, for the fit: one name per position (or None), e.g. qb_led8, rb_first, wr_bowl."""
    post = (lab.wk == E.POSTSEASON).to_numpy()
    qb = np.array([None] * len(lab), dtype=object)
    first = (lab.qb_st == "out1").to_numpy()
    qb[first] = np.where(post[first], "qb_bowl", "qb_first")
    for st, name in (("later", "qb_later"), ("back", "qb_back"), ("partial", "qb_partial")):
        qb[(lab.qb_st == st).to_numpy()] = name
    out = {"qb": qb}
    for pos in ("rb", "wr"):
        st = lab[f"{pos}_st"].to_numpy()
        e = np.array([None] * len(lab), dtype=object)
        e[(st == "out1") & ~post] = f"{pos}_first"
        e[(st == "out1") & post] = f"{pos}_bowl"
        for s in ("later", "back", "shut"):
            e[st == s] = f"{pos}_{s}"
        out[pos] = e
    return out


# ---------------------------------------------------------------- the yearly fit
def ols(X, y):
    """Least squares with heteroskedasticity-robust (HC1) standard errors."""
    X, y = np.asarray(X, float), np.asarray(y, float)
    n, k = X.shape
    XtXi = np.linalg.inv(X.T @ X)
    b = XtXi @ X.T @ y
    e = y - X @ b
    V = XtXi @ (X.T * e ** 2) @ X @ XtXi * n / (n - k)
    return b, np.sqrt(np.diag(V)), V


def projections(g, logs, seasons):
    """Games between FBS teams in `seasons` with the Power Model's projection as it stood before each (the published
    weights), home side's view."""
    P, _ = E.to_points(g, E.measures(g))
    prior = E.Prior(g, P, engine_logs(logs), E.talent_ranks())
    F = E.features(g, P, prior, seasons)
    W = json.loads((E.MODEL / "power_fit.json").read_text())["weights"]
    out = g.loc[F.index, ["season", "gid", "wk", "hid", "aid", "y", "line"]].copy()
    out["pred"] = F[E.COLS].to_numpy() @ np.array([W[c] for c in E.COLS])
    return out


def signed_design(games, lab, ev):
    """Games x event indicator columns, home side minus away side, and how many team-games carry each event. The
    last column, `qb_first_led`, is the first-game indicator times where the quarterback's run sits on the line."""
    names = sorted({v for arr in ev.values() for v in arr if v is not None}) + ["qb_first_led"]
    col = {n: i for i, n in enumerate(names)}
    row = {gid: i for i, gid in enumerate(games.gid)}
    X = np.zeros((len(games), len(names)))
    count = np.zeros(len(names), dtype=int)
    unreadable = np.zeros(len(games), dtype=bool)
    for arr in ev.values():
        for gid, side, name in zip(lab.gid, lab.side, arr):
            if name is not None and gid in row:
                X[row[gid], col[name]] += side
                count[col[name]] += 1
    for gid, side, name, led in zip(lab.gid, lab.side, ev["qb"], lab.qb_led):
        if name == "qb_first" and gid in row:
            X[row[gid], col["qb_first_led"]] += side * led_x(led)
            count[col["qb_first_led"]] += 1
    for gid, a, b, c in zip(lab.gid, lab.qb_st, lab.rb_st, lab.wr_st):
        if gid in row and "nobox" in (a, b, c):
            unreadable[row[gid]] = True
    return names, X, count, unreadable


def fit():
    g = E.load_games(with_current=False)
    last = int(g.season.max())
    assert last == E.SEASON - 1, f"the history table ends in {last}; add {E.SEASON - 1} with `power_fit.py history {E.SEASON - 1}` first"
    seasons = range(E.FIT_FROM, last + 1)
    hist = pd.read_parquet(ONFIELD_HISTORY)
    missing = sorted(set(seasons) - set(hist.season))
    assert not missing, f"{ONFIELD_HISTORY.name} has no {missing}; run `availability.py history {' '.join(map(str, missing))}`"
    named = set(zip(hist.gid, hist.pid))
    logs = box_logs()
    games = projections(g, logs, seasons).reset_index(drop=True)
    lab = labels(team_games(g[g.season.isin(seasons)]), logs[logs.season.isin(seasons)], named)
    ev = events(lab)
    names, X, count, unreadable = signed_design(games, lab, ev)
    col = {n: i for i, n in enumerate(names)}

    def regress(outcome, keep, design=X):
        ok = keep & ~unreadable & np.isfinite(outcome)
        b, se, V = ols(np.column_stack([np.ones(ok.sum()), design[ok]]), outcome[ok])
        return b[1:], se[1:], V[1:, 1:], int(ok.sum())

    miss = (games.y - games.pred).to_numpy()
    gap = (games.line - games.pred).to_numpy()
    everything = np.ones(len(games), dtype=bool)
    b, se, V, n_games = regress(miss, everything)
    lb, lse, _, n_line = regress(gap, np.isfinite(gap))
    costs = {n: {"games": int(count[i]), "pts": round(float(b[i]), 2), "se": round(float(se[i]), 2),
                 "line": round(float(lb[i]), 2), "line_se": round(float(lse[i]), 2)}
             for i, n in enumerate(names) if n not in ("qb_first", "qb_first_led")}
    i0, i1 = col["qb_first"], col["qb_first_led"]
    qb_first = {"games": int(count[i0]), "centre": LED_CENTRE, "cap": LED_CAP,
                "at_centre": round(float(b[i0]), 3), "per_game": round(float(b[i1]), 3),
                "var_at": round(float(V[i0, i0]), 4), "var_slope": round(float(V[i1, i1]), 4), "cov": round(float(V[i0, i1]), 4),
                "line_at_centre": round(float(lb[i0]), 2), "line_per_game": round(float(lb[i1]), 2)}

    # checks, not used by the site: the first games in bins, and as one number on each half of the seasons
    others = np.delete(X, [i0, i1], axis=1)
    key = lab.set_index(["gid", "team"])
    led_h = key.qb_led.reindex(pd.MultiIndex.from_arrays([games.gid, games.hid])).to_numpy()
    led_a = key.qb_led.reindex(pd.MultiIndex.from_arrays([games.gid, games.aid])).to_numpy()
    first_h = (pd.Series(ev["qb"], index=key.index).reindex(pd.MultiIndex.from_arrays([games.gid, games.hid])) == "qb_first").to_numpy()
    first_a = (pd.Series(ev["qb"], index=key.index).reindex(pd.MultiIndex.from_arrays([games.gid, games.aid])) == "qb_first").to_numpy()
    binned = np.column_stack([(first_h & (led_h >= lo) & (led_h <= hi)).astype(float) - (first_a & (led_a >= lo) & (led_a <= hi)).astype(float) for lo, hi in QB_BINS])
    bb, bse, _, _ = regress(miss, everything, np.column_stack([binned, others]))
    bins = [{"from": lo, "to": None if hi > 99 else hi, "games": int((first_h & (led_h >= lo) & (led_h <= hi)).sum() + (first_a & (led_a >= lo) & (led_a <= hi)).sum()),
             "pts": round(float(bb[i]), 2), "se": round(float(bse[i]), 2)} for i, (lo, hi) in enumerate(QB_BINS)]
    one = np.column_stack([X[:, i0], others])
    halves = {}
    for label, sel in (("design", games.season < E.TEST_FROM), ("held_back", games.season >= E.TEST_FROM), ("all", games.season > 0)):
        hb, hse, _, hn = regress(miss, sel.to_numpy(), one)
        halves[label] = {"seasons": [int(games.season[sel].min()), int(games.season[sel].max())], "games": hn,
                         "pts": round(float(hb[0]), 2), "se": round(float(hse[0]), 2)}

    out = {
        "for_season": E.SEASON,
        "fitted_on": [E.FIT_FROM, last],
        "games": n_games,
        "games_with_line": n_line,
        "miss_sd": round(float(np.std(miss)), 1),
        "qb_first": qb_first,
        "costs": costs,
        "checks": {"qb_first_bins": bins, "qb_first_one_number": halves},
    }
    FIT_PATH.write_text(json.dumps(out, indent=1) + "\n")

    print(f"fitted on {E.FIT_FROM}-{last}: {n_games} games between FBS teams ({n_line} with a closing line); a game's miss has sd {out['miss_sd']}")
    print(f"  first game without the established quarterback, regular season ({qb_first['games']} team-games), by straight games he had led:")
    for led in range(2, LED_CAP + 1):
        c = qb_cost(out, led, False)
        print(f"    led {led}{'+' if led == LED_CAP else ' '}  {c['pts']:+5.1f} ± {c['se']:.1f}")
    print("    the same events in bins (check): " + "  ".join(f"{x['from']}{'+' if x['to'] is None else '-' + str(x['to'])}: {x['pts']:+.1f} ± {x['se']:.1f} ({x['games']})" for x in bins))
    print("    as one number (check): " + "  ".join(f"{h['seasons'][0]}-{h['seasons'][1]}: {h['pts']:+.2f} ± {h['se']:.2f}" for h in halves.values()))
    print(f"  {'event':14s}{'team-games':>11s}{'pts vs projection':>20s}{'line had moved':>18s}")
    for n, c in costs.items():
        print(f"  {n:14s}{c['games']:11d}{c['pts']:+12.2f} ± {c['se']:<5.2f}{c['line']:+11.2f} ± {c['line_se']:<5.2f}")


# ---------------------------------------------------------------- the season's file
def regulars(logs, on_field, n_games):
    """Who gets a row in a team's grid. A player's weight in a role is his share of the team's total in the games he
    played, so a starter who was lost early still makes the list; GRID gives the most rows and least volume per role.
    A player appears once, in the role where he ranks highest."""
    per = logs.groupby("pid").agg(name=("name", "first"), att=("att", "sum"), car=("car", "sum"), rec=("rec", "sum"), rec_yds=("rec_yds", "sum"), tkl=("tkl", "sum"))
    team_by_game = logs.groupby("gid")[["att", "car", "rec_yds", "tkl"]].sum()
    played = logs.groupby("pid").gid.apply(set)
    basis = {"QB": "att", "RB": "car", "REC": "rec_yds", "DEF": "tkl"}
    picked, taken = [], set()
    for role, most, least in GRID:
        stat = ROLE_STAT[role]
        cand = []
        for pid, r in per.iterrows():
            if r[stat] < least or len(played[pid]) < min(2, n_games):
                continue
            if role == "RB" and r.att >= PASSER_ATTEMPTS:
                continue
            base = team_by_game.loc[list(played[pid]), basis[role]].sum()
            cand.append((r[basis[role]] / max(base, 1.0), r[basis[role]], pid))
        for share, vol, pid in sorted(cand, reverse=True):
            if pid in taken:
                continue
            if sum(1 for p in picked if p["role"] == role) >= most:
                break
            taken.add(pid)
            picked.append({"id": int(pid), "name": per.name[pid], "role": role, "vol": int(per.loc[pid, stat]), "share": round(float(share), 3)})
    order = {role: i for i, (role, _, _) in enumerate(GRID)}
    picked.sort(key=lambda p: (order[p["role"]], -p["vol"]))
    return picked


def style_by_game(season=E.SEASON):
    """{(game, offense): pass rate on neutral early downs, success rate, yards per play} from the per-game caches."""
    t = pd.read_csv(E.DERIVED / "tendencies_by_game.csv")
    t = t[(t.neutral == 1) & (t.down <= 2)].groupby(["game_id", "off_id"])[["plays", "passes"]].sum()
    p = pd.read_csv(E.DERIVED / "power_by_game.csv").set_index(["game_id", "off_id"])
    out = {}
    for key, r in p.iterrows():
        ne = t.loc[key] if key in t.index else None
        out[key] = {
            "pass_rate": round(float(ne.passes / ne.plays), 3) if ne is not None and ne.plays >= 10 else None,
            "succ": round(float(r.succ / r.n), 3) if r.n else None,
            "ypp": round(float(r.yds / r.n), 2) if r.n else None,
        }
    return out


def build():
    fit_json = json.loads(FIT_PATH.read_text())
    assert fit_json["for_season"] == E.SEASON, f"{FIT_PATH.name} was fitted for {fit_json['for_season']}; run `availability.py fit`"
    costs = fit_json["costs"]
    g = E.load_games()
    all_logs = box_logs()
    logs = all_logs[all_logs.season == E.SEASON]
    proj = projections(g, all_logs, [E.SEASON])
    proj_by_game = {int(r.gid): (float(r.pred), float(r.y)) for r in proj.itertuples()}
    on = onfield_season()
    named = set(zip(on.gid, on.pid))
    passers = {k: d.sort_values("db_first") for k, d in on[on.db > 0].groupby("gid")}
    tg = team_games(g[g.season == E.SEASON])
    lab = labels(tg, logs, named)
    style = style_by_game()
    teams = {int(t["team_id"]): t for t in json.loads((E.JSON_OUT / "team_summary.json").read_text())}
    meta = json.loads((E.JSON_OUT / "meta.json").read_text())
    game_rows = {}
    for r in json.loads((E.JSON_OUT / "games.json").read_text()):
        game_rows[(int(r["team_id"]), int(r["game_id"]))] = r
    names = dict(zip(logs.pid, logs.name))
    logs_by_team = {k: d for k, d in logs.groupby("team")}

    def cost_of(key):
        c = costs[key]
        return {"pts": round(c["pts"], 1), "se": round(c["se"], 1), "games": c["games"]}

    out_teams, n_flags = {}, 0
    for team, lt in lab.groupby("team", sort=True):
        lt = lt.reset_index(drop=True)
        L = logs_by_team.get(team)
        if L is None:
            continue
        gids = [int(x) for x in lt.gid]
        gid_set = set(gids)
        line_of = {(int(r.pid), int(r.gid)): r for r in L.itertuples()}
        on_here = {(int(p), int(gm)) for gm, p in named if gm in gid_set}       # (player, game) named on a snap
        mine = set(L.pid)

        def absence(who, i):
            """How many games in a row, from game i on, `who` was out of, and whether he has played since."""
            n = 0
            for gid in gids[i:]:
                if (who, gid) in line_of or (who, gid) in on_here:
                    return n, True
                n += 1
            return n, False

        games = []
        for r in lt.itertuples():
            row = game_rows[(team, int(r.gid))]
            p = proj_by_game.get(int(r.gid))
            margin = row["points_for"] - row["points_against"]
            opp = teams.get(int(r.opp))
            s = style.get((int(r.gid), team), {})
            qbs = []
            if int(r.gid) in passers:
                d = passers[int(r.gid)]
                d = d[d.pid.isin(mine)]
                total = int(d.db.sum())
                qbs = [{"id": int(q.pid), "name": names.get(q.pid, "Unknown"), "db": int(q.db), "from": int(q.db_first), "to": int(q.db_last),
                        "q1": int(q.q_first), "q2": int(q.q_last), "of": total} for q in d.itertuples()]
            games.append({
                "game_id": int(r.gid), "date": row["date"], "week": "P" if r.wk == E.POSTSEASON else int(r.wk), "site": row["site"],
                "opp_id": int(r.opp), "opp": row["opp"], "opp_abbr": opp["abbreviation"] if opp else row["opp"][:4].upper(), "opp_fbs": bool(row["opp_is_fbs"]),
                "result": row["result"], "pf": int(row["points_for"]), "pa": int(row["points_against"]), "margin": int(margin),
                "proj": None if p is None else round(r.side * p[0], 1),
                "vs_proj": None if p is None else round(margin - r.side * p[0], 1),
                "pass_rate": s.get("pass_rate"), "succ": s.get("succ"), "ypp": s.get("ypp"), "qbs": qbs,
            })

        # ---- absences of an established starter: one entry each, at its first game
        flags = []
        flagged = {}                               # player -> game indexes of his flagged absences
        for prefix, pos in (("qb", "QB"), ("rb", "RB"), ("wr", "REC")):
            for i in np.flatnonzero((lt[f"{prefix}_st"] == "out1").to_numpy()):
                who = int(lt[f"{prefix}_pid"][i])
                missed, back = absence(who, i)
                assert missed >= 1, (team, who, gids[i])
                post = bool(lt.wk[i] == E.POSTSEASON)
                if prefix == "qb":
                    led = int(lt.qb_led[i])
                    extra = {"led": led, "cost": qb_cost(fit_json, led, post)}
                    if pd.notna(lt.qb_ret[i]):                # the starter he had been standing in for is back
                        extra["for"] = names.get(int(lt.qb_ret[i]), "Unknown")
                else:
                    share = round(float(lt[f"{prefix}_share"][i]), 3)
                    twin = next((f for f in flags if f["id"] == who and f["game_id"] == gids[i]), None)
                    if twin is not None:                       # the lead runner is the lead receiver too: one entry
                        twin["also"] = {"pos": pos, "share": share}
                        continue
                    extra = {"share": share, "cost": cost_of(f"{prefix}_{'bowl' if post else 'first'}")}
                flags.append({"game_id": gids[i], "pos": pos, "kind": "out", "id": who, "name": names.get(who, "Unknown"),
                              "missed": missed, "returned": back, "bowl": post, **extra})
                flagged.setdefault(who, []).extend(range(i, i + missed))
        # ---- the grid
        players = []
        for p in regulars(L, on_here, len(gids)):
            stat = ROLE_STAT[p["role"]]
            cells, gp = [], 0
            for gid in gids:
                r = line_of.get((p["id"], gid))
                if r is not None and (p["role"] != "DEF" or r.dfn > 0):
                    cells.append(int(getattr(r, stat))); gp += 1
                elif r is not None or (p["id"], gid) in on_here:
                    cells.append(0); gp += 1          # on the field, nothing in this column
                else:
                    cells.append(None)
            players.append({**p, "gp": gp, "cells": cells, "flagged": sorted(set(flagged.get(p["id"], [])))})
        # a flagged starter always has a row, even below the volume cut
        for who, idx in flagged.items():
            if any(p["id"] == who for p in players):
                continue
            role = next(f["pos"] for f in flags if f.get("id") == who and f["kind"] == "out")
            stat = ROLE_STAT[role]
            cells = [int(getattr(line_of[(who, gid)], stat)) if (who, gid) in line_of else (0 if (who, gid) in on_here else None) for gid in gids]
            players.append({"id": who, "name": names.get(who, "Unknown"), "role": role, "vol": int(sum(c or 0 for c in cells)), "share": None,
                            "gp": sum(c is not None for c in cells), "cells": cells, "flagged": sorted(set(idx))})
        rank = {role: i for i, (role, _, _) in enumerate(GRID)}
        players.sort(key=lambda p: (rank[p["role"]], -p["vol"]))
        # ---- a quarterback change inside a game: the one who took the first dropback took none in the later half of
        # them. (Fewer than half is not enough: two passers taking turns all game is a rotation, not a change.) He must
        # be one of the grid's quarterbacks, which leaves out a receiver or a punter throwing the game's first pass,
        # and the game must not be a win by REST_MARGIN or more, where the starter is simply sat down.
        passers_here = {p["id"] for p in players if p["role"] == "QB"}
        for gm in games:
            q = gm["qbs"]
            if (len(q) >= 2 and q[0]["id"] in passers_here and q[0]["to"] < 0.5 * q[0]["of"] and q[0]["of"] >= 10
                    and gm["margin"] < REST_MARGIN):
                flags.append({"game_id": gm["game_id"], "pos": "QB", "kind": "left", "id": q[0]["id"], "name": q[0]["name"],
                              "db": q[0]["db"], "of": q[0]["of"], "q": q[0]["q2"], "then": max(q[1:], key=lambda x: x["db"])["name"]})
        order = {gid: i for i, gid in enumerate(gids)}
        flags.sort(key=lambda f: (order[f["game_id"]], f["pos"] != "QB", f["kind"]))
        n_flags += len(flags)

        out_teams[str(int(team))] = {"team_id": int(team), "team": teams[int(team)]["team"], "games": games, "players": players, "flags": flags}

    out = {
        "season": E.SEASON,
        "games_through": meta["games_through"],
        "built_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "fit": {"fitted_on": fit_json["fitted_on"], "games": fit_json["games"], "miss_sd": fit_json["miss_sd"],
                "qb_first": {"games": fit_json["qb_first"]["games"], "cap": LED_CAP,
                             "by_led": {str(n): qb_cost(fit_json, n, False) for n in range(2, LED_CAP + 1)}},
                "qb_bowl": cost_of("qb_bowl"), "rb_first": cost_of("rb_first"), "wr_first": cost_of("wr_first")},
        "teams": out_teams,
    }
    (E.JSON_OUT / "availability.json").write_text(json.dumps(out, separators=(",", ":"), allow_nan=False) + "\n")
    n_games = sum(len(t["games"]) for t in out_teams.values())
    print(f"availability.json: {len(out_teams)} teams, {n_games} team-games, {n_flags} flags "
          f"({sum(1 for t in out_teams.values() for f in t['flags'] if f['kind'] == 'out')} absences of an established starter, "
          f"{sum(1 for t in out_teams.values() for f in t['flags'] if f['kind'] == 'left')} in-game quarterback changes)")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "build"
    if cmd == "history":
        rebuild_history([int(x) for x in sys.argv[2:]])
    elif cmd == "fit":
        fit()
    elif cmd == "build":
        build()
    else:
        sys.exit(f"unknown command {cmd!r}; see the header of this file")
