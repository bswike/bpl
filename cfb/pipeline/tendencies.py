"""Run/pass tendencies by down and distance, from play-by-play.

A called play is a snap on which the offense ran the ball or dropped back to pass:
- Pass: a pass attempt (interceptions included) or a sack. Spikes are left out.
- Run: the Rushing page's run (pipeline/rushing.py): a rush with a ball carrier, so no kneel-downs and no snaps
  charged to the team.

What the feed cannot tell apart: a quarterback scramble is written exactly like a designed run, so a called pass
that ended in a scramble counts as a run. Quarterbacks carry on about 22% of all runs but on more than half of the
runs on third and 7 or more. The split is what happened, not what was called.

Plays wiped out by a penalty count when the text still describes the play ("... rush left for 7 yards ... PENALTY
... Holding ... NO PLAY"): the offense made the call, and leaving them out would drop every pass that drew an
interference flag. A snap with only a pre-snap foul has no play to count. A touchdown is not wiped out by a flag
on the try that followed it, whatever the feed's flag says (pipeline/wiped.py). A stat correction sometimes
enters a play twice (same sequence number, down, distance and spot); the last entry is kept.

Neutral situations: the score and the clock change what an offense calls far more than its preferences do. On
first and 10 in the fourth quarter, teams ahead by 1-8 pass about 24% of the time and teams behind by 1-8 about
55%; in the last two minutes of a half the rate is about 62% against 42% otherwise. In the first three quarters
with the score within 14 the mix barely moves with the score. So "neutral" is: quarters 1-3, a margin of 14 or
less at the snap, and not the last two minutes of the second quarter.

Fourth downs: the offense "went for it" when it ran a play instead of punting or trying a field goal (a fake
counts as going for it). A kick wiped out by a penalty still counts as a decision to kick.

Shotgun: the stat crew's play text starts with "Shotgun" when the quarterback was in the gun. Unlike the
left/middle/right mark on runs, this follows the offense more than the stadium (the check is in meta.json under
tendencies.shotgun_check). Plays in ESPN's own wording (some touchdowns, the odd whole game) carry no tag either
way and are left out of the shotgun split. The "No Huddle" tag does follow the stadium and is not used.
"""
import numpy as np
import pandas as pd

from wiped import wiped_out

PBP_COLUMNS = [
    "game_id", "game_play_number", "sequenceNumber", "period.number", "start.down", "start.distance", "start.yardsToEndzone",
    "pos_team_id", "def_pos_team_id", "homeTeamId", "type.text", "text", "rush", "pass", "kneel_down", "penalty_no_play",
    "start.pos_score_diff", "start.TimeSecsRem", "rusher_player_id",
]
NEUTRAL_MAX_MARGIN = 14               # neutral situations: quarters 1-3 with the margin within this ...
NEUTRAL_HALF_END_SECONDS = 120        # ... and not this close to halftime
NEUTRAL_LABEL = "quarters 1-3, score within 14 at the snap, not the last 2:00 of the second quarter"
# Distance bins for the expected pass rate: every yard from 1 to 10, then 11-15 and 16 or more.
DIST_LONG, DIST_VERY_LONG = 11, 12
# Down-and-distance groups shown on the site: (key, down, shortest distance bin, longest distance bin).
GROUPS = [
    ("d1_10", 1, 10, 10),
    ("d2_short", 2, 1, 3), ("d2_mid", 2, 4, 6), ("d2_long", 2, 7, DIST_VERY_LONG),
    ("d3_short", 3, 1, 2), ("d3_mid", 3, 3, 6), ("d3_long", 3, 7, DIST_VERY_LONG),
]
GROUP_LABELS = {"d1_10": "1st and 10", "d2_short": "2nd and 1-3", "d2_mid": "2nd and 4-6", "d2_long": "2nd and 7 or more",
                "d3_short": "3rd and 1-2", "d3_mid": "3rd and 3-6", "d3_long": "3rd and 7 or more"}
FOURTH_SHORT = 2                      # "4th and short": this many yards to go or fewer
COUNTS = ["plays", "passes", "punts", "fgs"]
CACHE_COLUMNS = ["game_id", "off_id", "def_id", "home", "neutral", "down", "dist", "gun", *COUNTS]

# the first thing the stat crew's text says happened: "#7 K.Jackson pass complete ...", "#16 L.Sellers sacked ..."
_FIRST_ACTION = r"#\d+ ?\S[^#]{0,30}? (rush|pass|sacked|punt) "
_NAMES_RUNNER = r"#\d+ ?\S[^#]{0,30}? rush"


def dist_bin(dist):
    """Yards to go as a distance bin: 1-10 as they are, then 11-15 and 16 or more."""
    return np.where(dist <= 10, dist, np.where(dist <= 15, DIST_LONG, DIST_VERY_LONG)).astype(int)


def read_plays(pbp_path, extra_columns=()):
    """Every snap on downs 1-4, with what it was. Shared with pipeline/downs.py so both count the same plays.

    Returns (plays, flags, repeated plays dropped). `flags` has one row per play: wiped (by a penalty, as
    pipeline/wiped.py decides it), is_pass,
    is_run, is_punt, is_fg (each already clear of spikes, kneel-downs and team snaps), kneel, team_run, spiked,
    no_play_text (a wiped snap whose text describes no play), crew_wording and shotgun.
    """
    d = pd.read_parquet(pbp_path, columns=[*PBP_COLUMNS, *extra_columns]).sort_values(["game_id", "game_play_number"])
    same_play = ["game_id", "sequenceNumber", "period.number", "start.down", "start.distance", "start.yardsToEndzone", "pos_team_id", "type.text"]
    repeated = d.duplicated(same_play, keep="last")
    d = d[~repeated & d["start.down"].between(1, 4) & (d["start.distance"] > 0)]

    text = d.text.fillna("")
    wiped = wiped_out(d)                                                 # the feed's flag, less the touchdowns that stood
    play_text = text.str.split("PENALTY", n=1).str[0]                    # the play itself, before any foul
    said = play_text.str.extract(_FIRST_ACTION)[0]
    kind_of = d["type.text"].fillna("")

    # plays that stood: the feed's own flags, as on the Passing and Rushing pages
    stood_pass = ~wiped & (d["pass"] == 1)
    stood_run = ~wiped & (d["rush"] == 1) & (d["pass"] != 1)
    kneel = stood_run & (d.kneel_down == True)  # noqa: E712
    carrier = pd.to_numeric(d.rusher_player_id, errors="coerce")
    team_run = stood_run & ~kneel & (carrier.isna() | (carrier < 0)) & ~text.str.contains(_NAMES_RUNNER, regex=True)
    spike = text.str.contains("Spike", case=False, regex=False)
    # plays wiped out by a penalty: whatever the text says was run (a kneel-down or a team snap names no runner)
    wiped_pass = wiped & said.isin(["pass", "sacked"])
    wiped_run = wiped & (said == "rush")

    is_punt = (~wiped & kind_of.str.contains("Punt", regex=False)) | (wiped & (said == "punt"))
    is_fg = ~is_punt & ((~wiped & kind_of.str.contains("Field Goal", regex=False)) | (wiped & said.isna() & play_text.str.contains("field goal attempt", regex=False)))
    flags = pd.DataFrame({
        "wiped": wiped, "is_punt": is_punt, "is_fg": is_fg,
        "is_pass": ~is_punt & ~is_fg & (stood_pass | wiped_pass) & ~spike,
        "is_run": ~is_punt & ~is_fg & ((stood_run & ~kneel & ~team_run) | wiped_run),
        "kneel": kneel, "team_run": team_run, "spiked": (stood_pass | wiped_pass) & spike, "no_play_text": wiped & said.isna(),
        "crew_wording": play_text.str.contains("#", regex=False), "shotgun": play_text.str.contains("Shotgun", regex=False),
    }, index=d.index)
    return d, flags, int(repeated.sum())


def build_tendencies(pbp_path):
    """Return (per-game counts, notes).

    One row per game, offense, defense, situation (neutral or not), down, distance bin and shotgun tag, with the
    called plays, the passes among them, and the punts and field goal tries. Everything the tables need adds up
    from these rows, so they are cached in data/derived and the build runs without the play-by-play file.
    """
    d, f, repeated = read_plays(pbp_path)
    is_pass, is_run, wiped = f.is_pass, f.is_run, f.wiped
    called = is_pass | is_run
    fourth = d["start.down"] == 4
    keep = called | (fourth & (f.is_punt | f.is_fg))

    quarter, margin, left_in_half = d["period.number"], d["start.pos_score_diff"].abs(), d["start.TimeSecsRem"]
    neutral = (quarter <= 3) & (margin <= NEUTRAL_MAX_MARGIN) & ~((quarter == 2) & (left_in_half <= NEUTRAL_HALF_END_SECONDS))
    gun = np.where(called & f.crew_wording, f.shotgun.astype(int), -1)   # -1: no reading

    out = pd.DataFrame({
        "game_id": d.game_id.astype(int), "off_id": d.pos_team_id.astype(int), "def_id": d.def_pos_team_id.astype(int),
        "home": (d.pos_team_id == d.homeTeamId).astype(int), "neutral": neutral.astype(int), "down": d["start.down"].astype(int),
        "dist": dist_bin(d["start.distance"]), "gun": gun,
        "plays": called.astype(int), "passes": is_pass.astype(int), "punts": (fourth & f.is_punt).astype(int), "fgs": (fourth & f.is_fg).astype(int),
    })[keep]
    notes = {
        "games": int(out.game_id.nunique()), "plays": int(called.sum()), "passes": int(is_pass.sum()), "runs": int(is_run.sum()),
        "runs_that_stood": int((is_run & ~wiped).sum()),
        "wiped_by_penalty_counted": int((called & wiped).sum()), "wiped_by_penalty_no_play_to_count": int((wiped & ~keep & f.no_play_text).sum()),
        "spikes_left_out": int(f.spiked.sum()), "kneel_downs_left_out": int(f.kneel.sum()), "team_rushes_left_out": int(f.team_run.sum()),
        "repeated_plays_dropped": repeated, "plays_in_neutral_situations": int((called & neutral).sum()),
        "plays_without_shotgun_reading": int((called & ~f.crew_wording).sum()),
        "fourth_downs": int((fourth & keep).sum()),
    }
    sums = out.groupby(["game_id", "off_id", "def_id", "home", "neutral", "down", "dist", "gun"], as_index=False)[COUNTS].sum()
    return sums[CACHE_COLUMNS], notes


def _share(a, b):
    return round(float(a) / float(b), 4) if b else None


def _row(g, rate):
    """Stat columns for one offense in one situation. g: its cache rows; rate: the FBS pass rate by (down, distance bin)."""
    c = g.groupby(["down", "dist"], as_index=False)[COUNTS].sum()
    plays, passes = int(c.plays.sum()), int(c.passes.sum())
    expected = sum(n * rate[(dn, ds)] for dn, ds, n in zip(c.down, c.dist, c.plays) if n)
    row = {"plays": plays, "pass_pct": _share(passes, plays), "pass_oe": round((passes - expected) / plays, 4) if plays else None}
    for key, down, lo, hi in GROUPS:
        b = c[(c.down == down) & (c.dist >= lo) & (c.dist <= hi)]
        row[f"{key}_plays"] = int(b.plays.sum())
        row[f"{key}_pass_pct"] = _share(b.passes.sum(), b.plays.sum())
    d4 = c[c.down == 4]
    short = d4[d4.dist <= FOURTH_SHORT]
    row["d4_n"] = int((d4.plays + d4.punts + d4.fgs).sum())
    row["d4_go_pct"] = _share(d4.plays.sum(), row["d4_n"])
    row["d4_short_n"] = int((short.plays + short.punts + short.fgs).sum())
    row["d4_short_go_pct"] = _share(short.plays.sum(), row["d4_short_n"])
    row["d4_short_plays"] = int(short.plays.sum())
    row["d4_short_pass_pct"] = _share(short.passes.sum(), short.plays.sum())
    tagged = g[g.gun >= 0].groupby("gun")[["plays", "passes"]].sum().reindex([0, 1], fill_value=0)
    row["gun_read_plays"] = int(tagged.plays.sum())
    row["gun_share"] = _share(tagged.plays[1], tagged.plays.sum())
    row["gun_plays"] = int(tagged.plays[1])
    row["gun_pass_pct"] = _share(tagged.passes[1], tagged.plays[1])
    row["nogun_plays"] = int(tagged.plays[0])
    row["nogun_pass_pct"] = _share(tagged.passes[0], tagged.plays[0])
    return row


def tendency_tables(sums, fbs, name):
    """(neutral-situations table, all-snaps table, the FBS-wide row of each for meta.json).

    fbs: ids of the FBS teams; name: team id -> team name. Only FBS offenses are counted, in every game they
    played. The expected pass rate is what FBS offenses as a whole did on the same down and distance in the same
    kind of situation.
    """
    mine = sums[sums.off_id.isin(fbs)]
    tables, league_rows = [], {}
    for key, rows in (("neutral", mine[mine.neutral == 1]), ("all", mine)):
        league = rows.groupby(["down", "dist"])[["plays", "passes"]].sum()
        rate = (league.passes / league.plays.where(league.plays > 0)).to_dict()
        table = pd.DataFrame([{"team_id": t, "team": name[t], **_row(g, rate)} for t, g in rows.groupby("off_id")])
        assert set(table.team_id) == set(fbs), "an FBS team has no plays in this situation"
        group_plays = table[[f"{k}_plays" for k, *_ in GROUPS]].sum(axis=1)
        assert (group_plays <= table.plays).all() and (table.d4_short_n <= table.d4_n).all() and (table.gun_read_plays <= table.plays).all()
        everyone = _row(rows, rate)
        assert abs(everyone["pass_oe"]) < 1e-9
        everyone["pass_oe"] = 0.0
        tables.append(table)
        league_rows[key] = everyone
    return tables[0], tables[1], league_rows


def shotgun_check(sums, fbs):
    """Does the Shotgun tag follow the offense or the stadium's stat crew?

    Compares each FBS offense's share of tagged plays at home with its share on the road, and each host's share
    with what its visitors showed in the same stadium. A tag that described the crew, not the offense, would show
    a weak first number and a strong second one (the run-direction mark does: about 0.4 and 0.6).
    """
    r = sums[(sums.gun >= 0) & sums.off_id.isin(fbs)]
    r = r.assign(tagged=r.plays * r.gun)
    mine = r.groupby(["off_id", "home"])[["plays", "tagged"]].sum()
    share = (mine.tagged / mine.plays).unstack("home")
    enough = mine.plays.unstack("home").min(axis=1) >= 150
    home_games = r[r.home == 1].groupby("off_id")[["plays", "tagged"]].sum()
    hosts = sums[(sums.gun >= 0) & (sums.home == 0) & sums.def_id.isin(fbs)]
    hosts = hosts.assign(tagged=hosts.plays * hosts.gun).groupby("def_id")[["plays", "tagged"]].sum()
    both = pd.concat([home_games.tagged / home_games.plays, hosts.tagged / hosts.plays], axis=1, keys=["host", "visitors"]).dropna()
    return {
        "plays_read": int(r.plays.sum()), "share_tagged_shotgun": round(float(r.tagged.sum() / r.plays.sum()), 4),
        "offenses_compared": int(enough.sum()),
        "home_vs_away_correlation": round(float(share[enough][1].corr(share[enough][0])), 3),
        "host_vs_visitors_correlation": round(float(both.host.corr(both.visitors)), 3),
        "largest_home_minus_away_gap": round(float((share[enough][1] - share[enough][0]).abs().max()), 3),
    }
