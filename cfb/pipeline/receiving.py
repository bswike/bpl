"""Receivers: who the passes were thrown to, from play-by-play.

A target is a pass attempt whose play text names the player it was thrown to ("pass complete short left to #28
J.Dye", "pass incomplete deep right to #1 D.Alexander"); the feed resolves that name to a player. Pass attempts
are the Passing page's (pipeline/passing.py): no sacks, no intentional grounding, no plays wiped out by a
penalty, and a play a stat correction entered twice counted once.

What a target leaves out:
- Interceptions. The text names the defender who caught the ball, never the receiver it was meant for, so no
  interception is in any receiver's numbers. That flatters every receiver's EPA per target next to his
  quarterback's EPA per attempt.
- Incompletions that name nobody, about 1 in 20. The text never says a ball was thrown away, so these cannot be
  called throwaways: of the 980 in the 2026 file, 116 are spikes, 143 name a defender who broke the pass up, 481
  more carry the stat crew's QB-hurry note and 240 say no more than where the ball went. Stat crews differ a
  little in how often they name the target of an incompletion (84% to 100% by home stadium in 2026, median
  95.5%), which is worth a target or two in a receiver's season.

Depth is the Passing page's: air yards from the line of scrimmage to where the ball was caught or aimed, in the
same eight bands and four buckets. Catch rate over expected compares a receiver with the catch rate of every
named target in the same depth band, so it nets out to zero over all targets. The Passing page's Cmp+/- has a
lower baseline, because its attempts include the interceptions and the incompletions that name nobody.

Position is the feed's roster label for the player (WR, TE, RB ...), the one it carries most often.
"""
from pathlib import Path

import numpy as np
import pandas as pd

from passing import AIR_RANGE, BIN_EDGES, BUCKETS
from wiped import wiped_out

PBP_COLUMNS = [
    "game_id", "game_play_number", "sequenceNumber", "period.number", "start.down", "start.distance", "start.yardsToEndzone",
    "pos_team_id", "def_pos_team_id", "type.text", "text", "pass_attempt", "completion", "int", "penalty_no_play",
    "yds_receiving", "air_yards", "EPA", "pass_td", "receiver_player_id", "receiver_player_name", "receiver_player_position",
]
MIN_TGT_PER_TEAM_GAME = 3             # a receiver is listed with this many targets per game his team has played
SUMS = ["tgt", "rec", "yds", "air", "rec_air", "epa", "td"]
CACHE_COLUMNS = ["game_id", "off_id", "def_id", "receiver_id", "receiver", "pos", "bin", *SUMS]


def _most_common(s):
    s = s[s != ""]
    return s.value_counts().index[0] if len(s) else ""


def build_receiving(pbp_path):
    """Return (per-game sums, notes).

    One row per game, offense, defense, receiver and depth bin (bin -1 = no depth), with targets, receptions,
    yards, air yards, air yards on receptions, EPA and touchdowns. Everything the table needs adds up from these
    rows, so they are cached in data/derived and the build runs without the play-by-play file.
    """
    d = pd.read_parquet(pbp_path, columns=PBP_COLUMNS).sort_values(["game_id", "game_play_number"])
    same_play = ["game_id", "sequenceNumber", "period.number", "start.down", "start.distance", "start.yardsToEndzone", "pos_team_id", "type.text"]
    is_pass = (d.pass_attempt == 1) & (d["type.text"] != "Sack") & ~wiped_out(d)
    repeated = d.duplicated(same_play, keep="last")
    p = d[is_pass & ~repeated]

    rid = pd.to_numeric(p.receiver_player_id, errors="coerce")
    named = rid > 0
    caught, picked = p.completion == 1, p["int"] == 1
    missed = ~caught & ~picked
    notes = {
        "games": int(p.game_id.nunique()), "attempts": int(len(p)), "targets": int(named.sum()),
        "completions": int(caught.sum()), "completions_with_a_receiver": int((caught & named).sum()),
        "incompletions": int(missed.sum()), "incompletions_with_a_target": int((missed & named).sum()),
        "interceptions": int(picked.sum()), "interceptions_with_a_target": int((picked & named).sum()),
    }

    t = p[named]
    air = t.air_yards.astype(float)
    air = air.where((air >= AIR_RANGE[0]) & (air <= AIR_RANGE[1]))
    rec = (t.completion == 1).astype(int)
    out = pd.DataFrame({
        "game_id": t.game_id.astype(int), "off_id": t.pos_team_id.astype(int), "def_id": t.def_pos_team_id.astype(int),
        "receiver_id": rid[named].astype(int), "receiver": t.receiver_player_name.fillna(""), "pos": t.receiver_player_position.fillna(""),
        "bin": np.where(air.notna(), np.searchsorted(BIN_EDGES, air.fillna(0), side="left"), -1),
        "tgt": 1, "rec": rec, "yds": t.yds_receiving.fillna(0).where(rec == 1, 0),
        "air": air.fillna(0), "rec_air": air.fillna(0).where(rec == 1, 0),
        "epa": t.EPA.astype(float), "td": ((t.pass_td == True) & (rec == 1)).astype(int),  # noqa: E712
    })
    # one spelling and one position per receiver: the feed mixes full names with "J.Smith" on plays it could not match
    by_id = out.groupby("receiver_id")
    out["receiver"] = out.receiver_id.map(by_id.receiver.agg(_most_common))
    out["pos"] = out.receiver_id.map(by_id.pos.agg(_most_common))
    notes.update(targets_with_depth=int((out.bin >= 0).sum()), receivers=int(out.receiver_id.nunique()))

    sums = out.groupby(["game_id", "off_id", "def_id", "receiver_id", "receiver", "pos", "bin"], as_index=False).sum()
    for c in ("yds", "air", "rec_air"):
        sums[c] = sums[c].round().astype(int)
    sums["epa"] = sums.epa.round(4)
    return sums[CACHE_COLUMNS], notes


def _stats(g, rate):
    """Stat columns for one group of cache rows (a receiver, or every target in the file)."""
    by = g.groupby("bin")[SUMS].sum()
    known = by[by.index >= 0]
    tgt, d_tgt, rec = int(by.tgt.sum()), int(known.tgt.sum()), int(by.rec.sum())
    row = {
        "tgt": tgt, "rec": rec, "catch_pct": round(rec / tgt, 4), "yds": int(by.yds.sum()), "ypt": round(by.yds.sum() / tgt, 2),
        "td": int(by.td.sum()), "epa": round(by.epa.sum() / tgt, 3), "depth_tgt": d_tgt, "catch_oe": None, "adot": None, "yac": None,
    }
    if d_tgt:
        expected = sum(n * rate[b] for b, n in known.tgt.items())
        row["catch_oe"] = round((known.rec.sum() - expected) / d_tgt, 4)
        row["adot"] = round(known.air.sum() / d_tgt, 2)
        if known.rec.sum():
            row["yac"] = round((known.yds.sum() - known.rec_air.sum()) / known.rec.sum(), 2)
    for name, bins in BUCKETS:
        b = known[known.index.isin(bins)]
        n = int(b.tgt.sum())
        row[f"{name}_tgt"] = n
        row[f"{name}_share"] = round(n / d_tgt, 4) if d_tgt else None
        row[f"{name}_catch_pct"] = round(b.rec.sum() / n, 4) if n else None
        row[f"{name}_epa"] = round(b.epa.sum() / n, 3) if n else None
    return row


def receiving_tables(sums, fbs, name):
    """The receiver table from the cached sums, plus the all-games numbers for meta.json.

    fbs: ids of the FBS teams; name: team id -> team name. The catch-rate baseline uses every named target in the
    file, FCS teams' included.
    """
    league = sums[sums.bin >= 0].groupby("bin")[["tgt", "rec"]].sum()
    rate = (league.rec / league.tgt).to_dict()
    team_games = sums.groupby("off_id").game_id.nunique()
    team_game_tgt = sums.groupby(["off_id", "game_id"]).tgt.sum()

    rows = []
    for pid, g in sums[sums.off_id.isin(fbs)].groupby("receiver_id"):
        team = int(g.groupby("off_id").tgt.sum().idxmax())
        g = g[g.off_id == team]
        if g.tgt.sum() < MIN_TGT_PER_TEAM_GAME * team_games[team]:
            continue
        games = g.game_id.unique()
        team_tgt = int(team_game_tgt.loc[team].reindex(games).sum())
        rows.append({"athlete_id": int(pid), "player": g.receiver.iloc[0], "pos": g.pos.iloc[0], "team_id": team, "team": name[team],
                     "games": int(len(games)), "tgt_share": round(float(g.tgt.sum()) / team_tgt, 4), **_stats(g, rate)})
    players = pd.DataFrame(rows).sort_values(["tgt", "yds"], ascending=False).reset_index(drop=True)

    assert (players.rec <= players.tgt).all() and (players.depth_tgt <= players.tgt).all()
    assert ((players[[f"{b}_tgt" for b, _ in BUCKETS]].sum(axis=1)) == players.depth_tgt).all()
    assert players.tgt_share.between(0, 1).all()
    everything = _stats(sums, rate)
    assert everything["catch_oe"] == 0, "the catch-rate baseline no longer nets out to zero over all targets"
    backs = sums.pos.replace({"FB": "RB"})        # fullbacks with the running backs
    by_pos = sums.assign(group=backs.where(backs.isin(["WR", "TE", "RB"]), "other")).groupby("group").tgt.sum()
    overall = {
        "targets": everything["tgt"], "with_depth_pct": round(everything["depth_tgt"] / everything["tgt"], 4),
        "catch_pct": everything["catch_pct"], "ypt": everything["ypt"], "epa": everything["epa"], "adot": everything["adot"], "yac": everything["yac"],
        "target_share_by_position": {k: round(float(v) / everything["tgt"], 4) for k, v in by_pos.items()},
        "buckets": {b: {"share": everything[f"{b}_share"], "catch_pct": everything[f"{b}_catch_pct"], "epa": everything[f"{b}_epa"]} for b, _ in BUCKETS},
    }
    return players, overall


def box_check(sums, player_box_path, fbs):
    """Compare receptions and receiving yards with the box scores, player by game. None when the box file is missing."""
    if not Path(player_box_path).exists():
        return None
    box = pd.read_parquet(player_box_path, columns=["category", "athlete_id", "team_id", "game_id", "receptions", "receivingYards"])
    box = box[box.category == "receiving"]
    box = pd.DataFrame({"game_id": box.game_id.astype(int), "team_id": box.team_id.astype(int), "aid": box.athlete_id.astype("int64"),
                        "box_rec": pd.to_numeric(box.receptions), "box_yds": pd.to_numeric(box.receivingYards)})
    box = box[(box.aid > 0) & box.team_id.isin(fbs)].drop(columns="team_id")
    mine = sums[sums.off_id.isin(fbs)].groupby(["game_id", "receiver_id"])[["rec", "yds"]].sum().reset_index().rename(columns={"receiver_id": "aid"})
    mine = mine[mine.rec > 0]                      # a target without a catch has no box-score line
    m = box.merge(mine, on=["game_id", "aid"], how="outer").fillna(0)
    season = m.groupby("aid")[["rec", "box_rec"]].sum()
    regulars = season[season.box_rec >= 30]
    return {
        "player_games_compared": int(len(m)),
        "player_games_within_one_catch": round(float(((m.rec - m.box_rec).abs() <= 1).mean()), 4),
        "receptions": int(m.rec.sum()), "receptions_box": int(m.box_rec.sum()),
        "yards": int(m.yds.sum()), "yards_box": int(m.box_yds.sum()),
        "largest_season_gap_pct_30_catches": round(float(((regulars.rec - regulars.box_rec).abs() / regulars.box_rec).max()) * 100, 2),
    }
