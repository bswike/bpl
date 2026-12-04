"""Which plays a penalty wiped out.

The feed's `penalty_no_play` flag is set when a play's text says "NO PLAY". For an ordinary snap that is right:
the snap has an entry of its own and the foul replaced it. A touchdown's entry also holds the try that followed,
so when the flag came on the extra point or the two-point try the feed marks the touchdown itself as wiped out:

    #28 S.Alexander rush middle for 2 yards gain to the UGA00 TOUCHDOWN, clock 00:31 ... PENALTY VAN False Start
    (#50 G.Givens) 5 yards from UGA03 to UGA08. NO PLAY #88 B.Taylor kick attempt good

That touchdown stood: the "NO PLAY" is the first kick, which was tried again from five yards back. The rule used
by every play-by-play table is therefore: a play the feed marks wiped out stood when the feed types it as a
touchdown and its text does not say the touchdown was nullified. A touchdown called back by a foul on the play
itself reads "TOUCHDOWN nullified by penalty" (239 in the 2026 file); it is nearly always typed "Penalty" or as
the play without the score, and it stays wiped out.

In the 2026 file the rule restores 39 plays: 18 touchdown passes, 18 touchdown runs, 2 sacks whose fumble the
defense returned for a touchdown, and 1 kickoff return. The box scores have every one of them. scoreboard_check
tests the rule against the running score each time the tables are built: a touchdown that stood puts 6 to 8
points on the board that never come off, and the one touchdown pass in the file that is typed as a touchdown but
was called back shows its 6 points coming straight off on the next play.

The error came with the stat crews' wording. The 2025 file has 12 such plays (10 touchdown passes, 2 touchdown
runs), all from 25 October 2025 on, the week ESPN's play text became that wording, and the files from 2004 to
2024 have no pass, run or sack the rule changes. They do hold one play it reads wrongly: a 2014 punt return typed
as a touchdown and flagged, whose points came off. No table counts punt returns, so nothing uses it; a table
that ever does should take such plays from the scoreboard.

The Power Model's history table (data/model/games_history.parquet) counts plays through the same rule
(power_engine.play_counts reads them with tendencies.read_plays). Its 2025 rows were rebuilt and the weights
refitted when the rule went in (2026-12-04). A change to which plays count has to reach that table as well
(power_fit.py history <season>, then power_fit.py, then availability.py history and fit), or the current season
is rated on plays the weights never saw.
"""
import pandas as pd


def stood_touchdown(d):
    """True where the feed marks a play wiped out although it was a touchdown that stood (the flag came on the try).

    d: plays with the feed's penalty_no_play, type.text and text.
    """
    flagged = d.penalty_no_play == True  # noqa: E712
    typed_touchdown = d["type.text"].fillna("").str.contains("Touchdown", regex=False)
    called_back = d.text.fillna("").str.contains("nullified", case=False, regex=False)
    return flagged & typed_touchdown & ~called_back


def wiped_out(d):
    """True where a penalty wiped the play out: the feed's flag, less the touchdowns that stood."""
    return (d.penalty_no_play == True) & ~stood_touchdown(d)  # noqa: E712


def scoreboard_check(pbp_path):
    """Compare the rule with the running score, for meta.json.

    Points went on the board and stayed when the running total (home plus away) rose by 6 or more on the play and
    never fell below that later in the game. Every touchdown the rule counts as standing should show that, and no
    touchdown it leaves wiped out should.
    """
    d = pd.read_parquet(pbp_path, columns=["game_id", "game_play_number", "type.text", "text", "penalty_no_play", "homeScore", "awayScore"])
    d = d.sort_values(["game_id", "game_play_number"])
    total = d.homeScore.astype(float) + d.awayScore.astype(float)
    points = total - total.groupby(d.game_id).shift(1).fillna(0)
    lowest_later = total[::-1].groupby(d.game_id[::-1]).cummin()[::-1]
    stayed = (points >= 6) & (lowest_later >= total)
    marked = (d.penalty_no_play == True) & d["type.text"].fillna("").str.contains("Touchdown", regex=False)  # noqa: E712
    stood = stood_touchdown(d)
    back = marked & ~stood
    kinds = d[stood]["type.text"].str.replace(" Touchdown", "", regex=False).value_counts()
    return {
        "touchdowns_marked_wiped_out": int(marked.sum()),
        "counted_as_standing": int(stood.sum()),
        "standing_whose_points_stayed_on_the_scoreboard": int((stood & stayed).sum()),
        "left_wiped_out": int(back.sum()),
        "left_wiped_out_whose_points_stayed_on_the_scoreboard": int((back & stayed).sum()),
        "standing_by_type": {k: int(v) for k, v in kinds.items()},
    }
