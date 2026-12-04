"""Sacks from play-by-play: how often a pass play ends in one, who took it and who made it.

A pass play is the Down & Distance page's (read_plays in pipeline/tendencies.py): a pass attempt or a sack on a
play that stood (pipeline/wiped.py decides which did), spikes left out. A quarterback scramble is written exactly like a designed run, so it is not a
pass play here, and sack rate is sacks per (attempt + sack): a little above sacks per true dropback, more so
for a quarterback who scrambles often.

A sack is a play the feed flags as one. That follows official scoring, which also charges a sack for
intentional grounding (98 of 3,573 in 2026) and credits the defender who forced it. Counted this way the feed
sits within one sack of the box score in 99.8% of team-games; counting only plays whose text says "sacked"
matches less often.

The feed leaves a few sacks without the flag and without a play type (9 in 2026): the play stood but a foul was
declined or tacked on, so it is typed "Penalty", or the ball came out and was run back and it is typed as the
return. Their text says "sacked" as the play itself, the box score has the sack in every one of those games, and
they are counted here as pass plays and as sacks. That makes this page's pass plays the Down & Distance page's
plus those few.

Who made it: the text names one or two defenders, and a shared sack counts half for each, as in the box score.
About 1 sack in 100 names a defender the feed could not match to a player, or nobody; those count for the team
and for no one.

What the feed lacks: charted pressures, blitzes, who was blocking whom and how long the quarterback held the
ball. It does carry the stat crews' "QB hurried by" note (qb_hurry, on 8.7% of pass attempts in 2026), which is
not used: crews note it almost only on throws that fall incomplete, and at very different rates. A defense's
rate at home and its rate away do not correlate at all, while the two defenses in one stadium do (0.44), so it
describes the scorer. A sack rate says how often a pass play ended in a sack, not why.

Sack rate over expected: sacks come about twice as often on third and long (10%) as on first down (5%), so an
offense that lives in third and long is sacked more for that reason alone. The expectation is the sack rate of
every pass play in the file on the same down, with the yards to go in four bands (1-3, 4-6, 7-10, 11 or more).

Yards lost are the feed's sack yardage; intentional grounding and the unflagged sacks carry none and are left
out of yards per sack. EPA is cfbfastR's expected points added on the sack plays, fumbles on them included.
"""
from pathlib import Path

import numpy as np
import pandas as pd

from tendencies import dist_bin, read_plays

PBP_EXTRA = ["sack", "yds_sacked", "EPA", "passer_player_id", "passer_player_name", "fumble_vec", "fumble_lost",
             "sack_player_id", "sack_player_name", "sack_player_position", "sack_player_id2", "sack_player_name2", "sack_player_position2"]
MIN_PLAYS_PER_TEAM_GAME = 12          # a quarterback is listed with this many pass plays per game his team has played
MIN_SACKS = 3                         # a defender is listed with this many sacks
LONG = 7                              # "3rd or 4th and long": this many yards to go or more
BANDS = [3, 6, 10]                    # yards-to-go bands for the expected sack rate: 1-3, 4-6, 7-10, 11 or more
SUMS = ["plays", "sacks", "yds", "yds_n", "epa", "fum", "fum_lost"]
CACHE_COLUMNS = ["game_id", "off_id", "def_id", "passer_id", "passer", "down", "dist", "late", *SUMS]
CREDIT_SUMS = ["sacks", "solo", "yds", "third", "late", "fum", "epa"]
CREDIT_COLUMNS = ["game_id", "def_id", "off_id", "sacker_id", "sacker", "pos", *CREDIT_SUMS]


def _most_common(s):
    s = s[s != ""]
    return s.value_counts().index[0] if len(s) else ""


def build_sacks(pbp_path):
    """Return (per-game pass plays and sacks, per-game sack credits, notes).

    Plays: one row per game, offense, defense, passer, down, distance bin and late flag (4th quarter or overtime),
    with pass plays, sacks, yards lost, the sacks that carry a yardage, EPA on the sacks, and the sacks on which
    the ball was fumbled and lost. Credits: one row per game, defense, offense and defender. Both are cached in
    data/derived, so the build runs without the play-by-play file.
    """
    d, f, _ = read_plays(pbp_path, PBP_EXTRA)
    # the play as the text describes it, before any foul or any quoted call that a replay overturned
    play_text = d.text.fillna("").str.split(r"PENALTY|\(Original Play", n=1, regex=True).str[0]
    said = play_text.str.contains("sacked", regex=False)
    # sacks the feed gives no flag and no play type: typed "Penalty" (the foul was declined or tacked on) or as a fumble return
    untyped = ~f.wiped & said & (d.sack != 1) & (d["pass"] != 1) & (d["rush"] != 1) & ~f.is_punt & ~f.is_fg
    stood = (~f.wiped & f.is_pass) | untyped
    p, said, untyped = d[stood], said[stood], untyped[stood]
    sack = ((p.sack == 1) | untyped).astype(int)
    lost_yds = -p.yds_sacked.astype(float)
    has_yds = (sack == 1) & lost_yds.notna()
    fum = ((sack == 1) & (p.fumble_vec == 1)).astype(int)
    fum_lost = ((sack == 1) & (p.fumble_lost == 1)).astype(int)
    late = (p["period.number"] >= 4).astype(int)

    plays = pd.DataFrame({
        "game_id": p.game_id.astype(int), "off_id": p.pos_team_id.astype(int), "def_id": p.def_pos_team_id.astype(int),
        "passer_id": pd.to_numeric(p.passer_player_id, errors="coerce").fillna(-1).clip(lower=-1).astype(int), "passer": p.passer_player_name.fillna(""),
        "down": p["start.down"].astype(int), "dist": dist_bin(p["start.distance"]), "late": late,
        "plays": 1, "sacks": sack, "yds": lost_yds.where(has_yds, 0.0), "yds_n": has_yds.astype(int),
        "epa": p.EPA.astype(float).where(sack == 1, 0.0), "fum": fum, "fum_lost": fum_lost,
    })
    spelling = plays[plays.passer_id >= 0].groupby("passer_id").passer.agg(_most_common)
    plays["passer"] = plays.passer_id.map(spelling).fillna("")
    sums = plays.groupby(["game_id", "off_id", "def_id", "passer_id", "passer", "down", "dist", "late"], as_index=False)[SUMS].sum()
    sums["yds"] = sums.yds.round().astype(int)
    sums["epa"] = sums.epa.round(4)

    # ---- who made each sack: one or two defenders, half each when shared
    s = p[sack == 1]
    first, second = pd.to_numeric(s.sack_player_id, errors="coerce"), pd.to_numeric(s.sack_player_id2, errors="coerce")
    shared = s.sack_player_name2.fillna("") != ""
    weight = np.where(shared, 0.5, 1.0)
    common = {
        "game_id": s.game_id.astype(int), "def_id": s.def_pos_team_id.astype(int), "off_id": s.pos_team_id.astype(int),
        "sacks": weight, "solo": (~shared).astype(int), "yds": weight * lost_yds[s.index].fillna(0.0),
        "third": weight * (s["start.down"] >= 3), "late": weight * late[s.index], "fum": weight * fum[s.index], "epa": weight * -s.EPA.astype(float),
    }
    parts = []
    for ids, names, pos in ((first, s.sack_player_name, s.sack_player_position), (second, s.sack_player_name2, s.sack_player_position2)):
        part = pd.DataFrame({**common, "sacker_id": ids, "sacker": names.fillna(""), "pos": pos.fillna("")})
        parts.append(part[part.sacker_id > 0])
    credit = pd.concat(parts)
    credit["sacker_id"] = credit.sacker_id.astype(int)
    by_id = credit.groupby("sacker_id")
    credit["sacker"] = credit.sacker_id.map(by_id.sacker.agg(_most_common))
    credit["pos"] = credit.sacker_id.map(by_id.pos.agg(_most_common))
    credits = credit.groupby(["game_id", "def_id", "off_id", "sacker_id", "sacker", "pos"], as_index=False)[CREDIT_SUMS].sum()
    for c in ("yds", "epa"):
        credits[c] = credits[c].round(4)

    notes = {
        "games": int(plays.game_id.nunique()), "pass_plays": int(len(plays)), "sacks": int(sack.sum()),
        "sacks_from_intentional_grounding": int(((sack == 1) & ~said).sum()), "sacks_the_feed_did_not_flag": int(untyped.sum()),
        "sacks_with_yards": int(has_yds.sum()),
        "sacks_with_a_fumble": int(fum.sum()), "sacks_with_a_fumble_lost": int(fum_lost.sum()),
        "shared_sacks": int(shared.sum()), "sacks_credited_to_players": round(float(credits.sacks.sum()), 1),
        "sacks_with_no_player_credited": int(((first.fillna(0) <= 0) & (second.fillna(0) <= 0)).sum()),
    }
    return sums[CACHE_COLUMNS], credits[CREDIT_COLUMNS], notes


def _band(dist):
    """Yards-to-go band of a cached distance bin: 0 for 1-3, 1 for 4-6, 2 for 7-10, 3 for 11 or more."""
    return np.searchsorted(BANDS, dist, side="left")


def _rate(rows):
    n = int(rows.plays.sum())
    return n, (round(float(rows.sacks.sum()) / n, 4) if n else None)


def _row(g, rate, games):
    """Stat columns for one offense, defense or passer. g: its cache rows; rate: league sack rate by (down, band)."""
    plays, sacks = int(g.plays.sum()), int(g.sacks.sum())
    cells = g.groupby(["down", _band(g.dist)]).plays.sum()
    expected = sum(n * rate[k] for k, n in cells.items())
    with_yds = int(g.yds_n.sum())
    row = {
        "games": int(games), "plays": plays, "sacks": sacks, "sack_pct": round(sacks / plays, 4), "sack_oe": round((sacks - expected) / plays, 4),
        "yds_per_sack": round(float(g.yds.sum()) / with_yds, 2) if with_yds else None,
        "epa_pg": round(float(g.epa.sum()) / games, 2), "fum": int(g.fum.sum()), "fum_lost": int(g.fum_lost.sum()),
    }
    third = g.down >= 3
    for key, part in (("early", g[~third]), ("third", g[third]), ("long", g[third & (g.dist >= LONG)]), ("late", g[g.late == 1])):
        row[f"{key}_plays"], row[f"{key}_sack_pct"] = _rate(part)
    return row


def sacks_tables(sums, credits, fbs, name):
    """(offense, defense, passers, defenders, the all-games numbers for meta.json).

    fbs: ids of the FBS teams; name: team id -> team name. The expected sack rate uses every pass play in the
    file, FCS teams' included, because those plays count for the FBS defenses and offenses that were in them.
    """
    cells = sums.groupby(["down", _band(sums.dist)])[["plays", "sacks"]].sum()
    rate = (cells.sacks / cells.plays).to_dict()
    off_games, def_games = sums.groupby("off_id").game_id.nunique(), sums.groupby("def_id").game_id.nunique()

    offense = pd.DataFrame([{"team_id": t, "team": name[t], **_row(g, rate, off_games[t])} for t, g in sums[sums.off_id.isin(fbs)].groupby("off_id")])
    defense = pd.DataFrame([{"team_id": t, "team": name[t], **_row(g, rate, def_games[t])} for t, g in sums[sums.def_id.isin(fbs)].groupby("def_id")])
    rows = []
    for pid, g in sums[sums.off_id.isin(fbs) & (sums.passer_id >= 0)].groupby("passer_id"):
        team = int(g.groupby("off_id").plays.sum().idxmax())
        g = g[g.off_id == team]
        if g.plays.sum() < MIN_PLAYS_PER_TEAM_GAME * off_games[team]:
            continue
        rows.append({"athlete_id": int(pid), "player": g.passer.iloc[0], "team_id": team, "team": name[team], **_row(g, rate, g.game_id.nunique())})
    passers = pd.DataFrame(rows).sort_values("plays", ascending=False).reset_index(drop=True)

    rows = []
    for pid, g in credits[credits.def_id.isin(fbs)].groupby("sacker_id"):
        team = int(g.groupby("def_id").sacks.sum().idxmax())
        g = g[g.def_id == team]
        if g.sacks.sum() < MIN_SACKS:
            continue
        t = g[CREDIT_SUMS].sum()
        rows.append({"athlete_id": int(pid), "player": g.sacker.iloc[0], "pos": g.pos.iloc[0], "team_id": team, "team": name[team],
                     "games": int(g.game_id.nunique()), "sacks": round(float(t.sacks), 1), "solo": int(t.solo), "yds": round(float(t.yds), 1),
                     "third": round(float(t.third), 1), "late": round(float(t.late), 1), "fum": round(float(t.fum), 1), "epa": round(float(t.epa), 2)})
    players = pd.DataFrame(rows).sort_values(["sacks", "epa"], ascending=False).reset_index(drop=True)

    for t in (offense, defense):
        assert set(t.team_id) == set(fbs)
        assert (t.early_plays + t.third_plays == t.plays).all() and (t.sacks <= t.plays).all()
        assert (t.long_plays <= t.third_plays).all() and (t.late_plays <= t.plays).all() and (t.fum_lost <= t.fum).all()
    credited = credits.groupby(["game_id", "def_id"]).sacks.sum()
    made = sums.groupby(["game_id", "def_id"]).sacks.sum().reindex(credited.index).fillna(0)
    assert (credited <= made + 1e-9).all(), "a defense is credited with more sacks than it made in a game"

    n, s = int(sums.plays.sum()), int(sums.sacks.sum())
    assert abs(sum(k * rate[c] for c, k in cells.plays.items()) - s) < 1e-6, "the expected sack rate no longer nets out to zero"
    by_down = sums.groupby("down")[["plays", "sacks"]].sum()
    third = sums.down >= 3
    overall = {
        "pass_plays": n, "sacks": s, "sack_pct": round(s / n, 4),
        "yds_per_sack": round(float(sums.yds.sum()) / int(sums.yds_n.sum()), 2), "epa_per_sack": round(float(sums.epa.sum()) / s, 3),
        "fum": int(sums.fum.sum()), "fum_lost": int(sums.fum_lost.sum()),
        "sack_pct_by_down": {int(k): round(float(r.sacks) / float(r.plays), 4) for k, r in by_down.iterrows()},
        "early_sack_pct": _rate(sums[~third])[1], "third_sack_pct": _rate(sums[third])[1],
        "long_sack_pct": _rate(sums[third & (sums.dist >= LONG)])[1], "late_sack_pct": _rate(sums[sums.late == 1])[1],
        "expected_sack_pct": {f"down {int(dn)}, {('1-3', '4-6', '7-10', '11+')[int(b)]} to go": round(float(v), 4) for (dn, b), v in sorted(rate.items())},
    }
    return offense, defense, passers, players, overall


def box_check(sums, credits, player_box_path, fbs):
    """Compare sacks with the box scores' defensive lines: FBS defenses by game, and defenders by season.

    Returns None when the box file is not there. The team box score has no sack column, so a defense's box
    total is the sum of its players' sacks.
    """
    if not Path(player_box_path).exists():
        return None
    box = pd.read_parquet(player_box_path, columns=["category", "athlete_id", "team_id", "game_id", "sacks"])
    box = box[box.category == "defensive"]
    box = pd.DataFrame({"game_id": box.game_id.astype(int), "team_id": box.team_id.astype(int), "aid": box.athlete_id.astype("int64"),
                        "box": pd.to_numeric(box.sacks, errors="coerce").fillna(0.0)})
    box = box[box.team_id.isin(fbs) & box.game_id.isin(set(sums.game_id))]
    team_box = box.groupby(["game_id", "team_id"]).box.sum()
    mine = sums[sums.def_id.isin(fbs)].groupby(["game_id", "def_id"]).sacks.sum().rename_axis(["game_id", "team_id"]).rename("mine")
    m = pd.concat([team_box, mine], axis=1, join="inner")
    credited = credits[credits.def_id.isin(fbs)].groupby("sacker_id").sacks.sum().rename("mine")
    season = pd.concat([box[box.aid > 0].groupby("aid").box.sum(), credited], axis=1).fillna(0.0)
    regulars = season[season.box >= 5]
    return {
        "team_games_compared": int(len(m)),
        "team_games_exact": round(float((m.box == m.mine).mean()), 4), "team_games_within_one": round(float(((m.box - m.mine).abs() <= 1).mean()), 4),
        "sacks": int(m.mine.sum()), "sacks_box": round(float(m.box.sum()), 1),
        "defenders_with_5_box_sacks": int(len(regulars)),
        "their_seasons_within_one": round(float(((regulars.box - regulars.mine).abs() <= 1).mean()), 4),
        "their_largest_gap": round(float((regulars.box - regulars.mine).abs().max()), 1),
    }
