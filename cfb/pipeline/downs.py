"""Success by down and distance, for runs and for pass plays, from play-by-play.

How well an offense moves the ball, and how well a defense stops it, in each down-and-distance spot, split by
what was run. The plays are the ones pipeline/tendencies.py counts (read_plays there), minus the plays wiped out
by a penalty, which have no result:
- Pass play: a pass attempt (interceptions included) or a sack. Spikes are left out. Because sacks are in, these
  numbers are per pass play, not per attempt as on the Passing page.
- Run: a rush with a ball carrier, exactly the Rushing page's run. A quarterback scramble is written like a
  designed run, so it is a run here too.

Success: the play gained 50% of the yards to go on first down, 70% on second, all of them on third or fourth, or
scored a touchdown for the offense. Yards are rushing yards on a run, receiving yards on a completion, the loss on
a sack, and nothing on an incompletion or an interception. A first down handed over by a penalty is not a success.

On third and fourth down success is a conversion: the play gained the yards to go or scored. Fourth downs here
are only the ones the offense went for. Counted this way, third-down attempts and conversions sit within one of
the box score in nearly every team-game (the check is in meta.json under downs.box_score_check); the box also
counts kneel-downs and spikes as attempts.

EPA is cfbfastR's expected points added, per play.
"""
from pathlib import Path

import numpy as np
import pandas as pd

from tendencies import GROUPS, dist_bin, read_plays

PBP_EXTRA = ["completion", "statYardage", "yds_rushed", "yds_receiving", "yds_sacked", "rush_td", "pass_td", "EPA"]
SUMS = ["plays", "succ", "epa"]
CACHE_COLUMNS = ["game_id", "off_id", "def_id", "down", "dist", "is_pass", *SUMS]
KINDS = (("run", 0), ("pass", 1))


def build_downs(pbp_path):
    """Return (per-game sums, notes): one row per game, offense, defense, down, distance bin and kind of play."""
    d, f, _ = read_plays(pbp_path, PBP_EXTRA)
    stood = ~f.wiped & (f.is_pass | f.is_run)
    d, f = d[stood], f[stood]

    completed = d.completion == 1
    sacked = d.yds_sacked.notna()
    gain = np.where(f.is_run, d.yds_rushed, np.where(completed, d.yds_receiving.fillna(d.statYardage), np.where(sacked, d.yds_sacked, 0.0))).astype(float)
    scored = np.where(f.is_run, d.rush_td == True, d.pass_td == True)  # noqa: E712
    down, dist = d["start.down"], d["start.distance"]
    needed = np.where(down == 1, 0.5 * dist, np.where(down == 2, 0.7 * dist, dist))
    succ = (gain >= needed) | scored

    out = pd.DataFrame({
        "game_id": d.game_id.astype(int), "off_id": d.pos_team_id.astype(int), "def_id": d.def_pos_team_id.astype(int),
        "down": down.astype(int), "dist": dist_bin(dist), "is_pass": f.is_pass.astype(int),
        "plays": 1, "succ": succ.astype(int), "epa": d.EPA.astype(float),
    })
    notes = {
        "games": int(out.game_id.nunique()), "plays": int(len(out)), "runs": int(f.is_run.sum()), "pass_plays": int(f.is_pass.sum()),
        "sacks_among_pass_plays": int((f.is_pass & sacked).sum()), "run_successes": int((f.is_run & succ).sum()),
        "completions_without_receiving_yards": int((f.is_pass & completed & d.yds_receiving.isna()).sum()),
    }
    sums = out.groupby(["game_id", "off_id", "def_id", "down", "dist", "is_pass"], as_index=False)[SUMS].sum()
    sums["epa"] = sums.epa.round(4)
    return sums[CACHE_COLUMNS], notes


def _rates(rows):
    """(plays, success rate, EPA per play) for a set of cache rows."""
    n = int(rows.plays.sum())
    if not n:
        return 0, None, None
    return n, round(float(rows.succ.sum()) / n, 4), round(float(rows.epa.sum()) / n, 3)


def _row(g):
    """Stat columns for one offense or one defense. g: the cache rows of its plays (run or faced)."""
    row = {}
    row["plays"], row["succ_pct"], row["epa"] = _rates(g)
    by_kind = {key: g[g.is_pass == flag] for key, flag in KINDS}
    for key, rows in by_kind.items():
        row[f"{key}_plays"], row[f"{key}_succ_pct"], row[f"{key}_epa"] = _rates(rows)
    for group, down, lo, hi in GROUPS:
        for key, rows in by_kind.items():
            cell = rows[(rows.down == down) & (rows.dist >= lo) & (rows.dist <= hi)]
            row[f"{group}_{key}_plays"], row[f"{group}_{key}_succ_pct"], _ = _rates(cell)
    for down in (3, 4):
        row[f"d{down}_plays"], row[f"d{down}_conv_pct"], _ = _rates(g[g.down == down])
    return row


def downs_tables(sums, fbs, name):
    """(offense table, defense table, the FBS-wide row of each for meta.json).

    fbs: ids of the FBS teams; name: team id -> team name. An offense's row covers every play it ran; a defense's
    row covers every play run against it, FCS opponents' included.
    """
    offense = pd.DataFrame([{"team_id": t, "team": name[t], **_row(g)} for t, g in sums[sums.off_id.isin(fbs)].groupby("off_id")])
    defense = pd.DataFrame([{"team_id": t, "team": name[t], **_row(g)} for t, g in sums[sums.def_id.isin(fbs)].groupby("def_id")])
    for t in (offense, defense):
        assert set(t.team_id) == set(fbs)
        assert (t.run_plays + t.pass_plays == t.plays).all()
        assert (t[[f"{g}_{k}_plays" for g, *_ in GROUPS for k, _ in KINDS]].sum(axis=1) <= t.plays).all()
    return offense, defense, {"offense": _row(sums[sums.off_id.isin(fbs)]), "defense": _row(sums[sums.def_id.isin(fbs)])}


def box_check(sums, team_box_path, fbs):
    """Compare FBS offenses' third-down attempts and conversions with the box scores. None when the box file is missing."""
    if not Path(team_box_path).exists():
        return None
    box = pd.read_parquet(team_box_path, columns=["team_id", "game_id", "thirdDownEff"])
    made = box.thirdDownEff.str.split("-", expand=True).astype(int)
    box = pd.DataFrame({"game_id": box.game_id.astype(int), "team_id": box.team_id.astype(int), "box_conv": made[0], "box_att": made[1]})
    third = sums[(sums.down == 3) & sums.off_id.isin(fbs)].groupby(["game_id", "off_id"])[["plays", "succ"]].sum().reset_index().rename(columns={"off_id": "team_id"})
    m = box.merge(third, on=["game_id", "team_id"], how="inner")
    return {
        "team_games_compared": int(len(m)),
        "attempts": int(m.plays.sum()), "attempts_box": int(m.box_att.sum()),
        "conversions": int(m.succ.sum()), "conversions_box": int(m.box_conv.sum()),
        "attempts_within_one": round(float(((m.plays - m.box_att).abs() <= 1).mean()), 4),
        "conversions_within_one": round(float(((m.succ - m.box_conv).abs() <= 1).mean()), 4),
    }
