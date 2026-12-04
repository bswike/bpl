#!/usr/bin/env python3
"""2026 Florida 8-4 Post-Mortem data generator (/cfb/florida/postmortum).

    python3 cfb/pipeline/florida_postmortem.py

Aggregates Florida's 2026 game-by-game forensic ledger, LSU mirror-image
comparison, Three-Act breakdown, midseason defensive transformation (W1-6 vs
W7-13), QB carousel split (Aaron Philo vs Tramell Jones Jr.), 8-win vs 4-loss
splits, passing-depth & coaching audit, plus hand-typed turning-point notes
for both Florida's 4 blowout losses AND its 4 cardiac 1-score wins into
cfb/data/json/florida_postmortem.json. The typed notes are checked against the
play-by-play (dossier_check.py) and the build stops if they disagree with it.
"""
import datetime as dt
import json
from pathlib import Path

import pandas as pd

import dossier_check

ROOT = Path(__file__).resolve().parents[1]
DERIVED = ROOT / "data" / "derived"
BOX = ROOT / "data" / "box"
JSON_OUT = ROOT / "data" / "json"

UF_ID = 57
LSU_ID = 99
SEASON = 2026

# Turning-point plays of Florida's 4 losses (401856708, 401856714, 401856734, 401856739), typed by hand from the
# play-by-play. Nothing here is computed, so dossier_check.check() compares every score, spot, name, yardage and
# clock with the feed before the JSON is written, and stops the build on a mismatch. A moment's `when` is the
# feed's clock for its play; `also` lists the other plays its text cites (dropped from the JSON).
LOSS_DOSSIERS = {
    401856708: {
        "headline": "Stuffed on 4th & 1 at their own 34, zero takeaways, and an 80-yard 1-play Q4 dagger",
        "verdict": "Fresh off hanging 52 on #11 Ole Miss, Florida’s Big-12 shootout defense finally hit a wall in Columbia. Missouri shredded the Gators for +0.29 EPA/play without turning the ball over once, while Aaron Philo was eventually pulled late for Tramell Jones Jr.",
        "tags": ["Def EPA +0.29", "0 takeaways forced", "80-yd 1-play Q4 TD"],
        "moments": [
            {"when": "Q2 8:37", "spot": "4th & 1 · UF 34", "kind": "coach", "also": ["Q2 7:49", "Q2 4:26"], "text": "Trailing 3–10, Florida gambles in its own territory and calls an Aaron Philo rush up the middle — stuffed for 0 yards by J. Beasley (turnover on downs). Missouri misses a 50-yard field goal four plays later, and Florida ties it 10–10 on its next drive."},
            {"when": "Q3 9:35", "spot": "3rd & 14 · UF 38", "kind": "bad", "also": ["Q3 4:30"], "text": "Down 10–27, Philo is sacked for −9 yards by D. Simpson, ending Florida’s first drive of the second half; Missouri adds a 52-yard field goal on the next possession (10–30)."},
            {"when": "Q4 13:33", "spot": "1st & 10 · MIZ 20", "kind": "bad", "also": ["Q4 14:55"], "text": "Five seconds into Q4, Jamal Roberts scores from a yard out (10–38). On Missouri’s next snap he rips off an 80-yard rushing touchdown (10–45)."},
            {"when": "Q4 11:57", "spot": "2nd & 10 · UF 42", "kind": "bad", "also": ["Q4 0:47"], "text": "Philo takes an 11-yard sack (S. Webb) on Florida’s ensuing drive before giving way to backup Tramell Jones Jr., who hits a garbage-time 42-yard TD to T. Abrams with 0:47 left (17–45)."},
        ],
    },
    401856714: {
        "headline": "Three turnovers, Patrick Durkin’s ONLY missed FG of 2026, and a 3–14 third quarter",
        "verdict": "Florida was within 13–17 early in the third quarter despite a first-half interception and a missed field goal as the half expired. South Carolina answered with touchdowns on its next two drives (13–31), and a red-zone fumble two minutes into Q4 began three straight empty possessions in a 19-point home loss.",
        "tags": ["3–0 turnovers", "Only missed FG all year (43 yds)", "3–14 third quarter"],
        "moments": [
            {"when": "Q2 3:29", "spot": "2nd & 11 · UF 24", "kind": "to", "also": ["Q2 1:47"], "text": "Tied 10–10, Aaron Philo is intercepted by V. Swain at the UF 44 and returned 18 yards to the UF 26; South Carolina scores a touchdown five plays later (10–17)."},
            {"when": "Q2 0:03", "spot": "2nd & 5 · SC 25", "kind": "bad", "text": "Patrick Durkin misses a 43-yard field goal as the first half expires — his ONLY missed field goal in 19 attempts all season."},
            {"when": "Q4 12:58", "spot": "2nd & 1 · SC 17", "kind": "to", "text": "Down 13–31 after driving 62 yards into the red zone, Philo runs for 4 yards and is stripped by D. Stewart; S. Murphy recovers for South Carolina at the SC 13."},
            {"when": "Q4 9:28", "spot": "4th & 3 · UF 27", "kind": "coach", "also": ["Q4 8:07"], "text": "Still down 13–31, Florida goes for it from its own 27; Philo’s pass to T. Abrams falls incomplete (turnover on downs). South Carolina scores a TD 3 plays later (13–38)."},
            {"when": "Q4 6:49", "spot": "2nd & 1 · UF 48", "kind": "to", "text": "Backup Tramell Jones Jr., in for the drive, is intercepted by J. Okoronkwo at the SC 39 — Florida’s third giveaway against none for South Carolina."},
        ],
    },
    401856734: {
        "headline": "Two early Philo INTs, roughing the kicker on 4th & 15, a 66-yard scoop-and-score, and an end-zone pick",
        "verdict": "Florida’s reborn defense actually held #1 Georgia to −0.11 EPA/play! Yet Florida spotted the Bulldogs a 24–0 halftime lead through catastrophic self-destruction — four turnovers (three INTs + a strip-sack TD) and 30 yards of gift penalties.",
        "tags": ["Def held #1 UGA to −0.11 EPA", "4–1 turnovers", "66-yd scoop-and-score"],
        "moments": [
            {"when": "Q1 6:02", "spot": "3rd & 6 · UF 42", "kind": "to", "also": ["Q1 4:04", "Q1 1:50"], "text": "Philo throws interception #1 (E. Robinson IV, returned to the UF 41). Four plays later, Georgia faces 4th & 15 and punts — only for Florida to commit Roughing the Kicker (J. Edgecombe, 15 yds, automatic 1st down). Georgia scores a TD five plays later (0–7)."},
            {"when": "Q2 10:59", "spot": "1st & 10 · UF 33", "kind": "to", "also": ["Q2 8:55", "Q2 8:41"], "text": "Philo throws interception #2 (D. Jones, 23-yd return to UF 32) PLUS a 15-yard Florida unsportsmanlike conduct penalty putting Georgia at the UF 17 (0–10). Tramell Jones Jr. replaces Philo on the next drive."},
            {"when": "Q2 0:29", "spot": "2nd & 5 · UGA 37", "kind": "to", "text": "Driving for points before halftime, Tramell Jones Jr. is strip-sacked by Q. Johnson; C. Cole scoops it at the UGA 34 and races 66 yards for a Georgia touchdown (0–24)."},
            {"when": "Q3 4:50", "spot": "2nd & Goal · UGA 3", "kind": "to", "text": "Trailing 0–24 with a chance to make it a game, Jones throws an interception directly into the end zone (B. Conley, touchback) — Florida’s 4th giveaway."},
            {"when": "Q4 11:11", "spot": "1st & 10 · UF 11", "kind": "good", "also": ["Q4 6:59", "Q4 2:39"], "text": "Myles Graham recovers a forced fumble and returns it 42 yards to set up Florida’s lone TD (8–24), but a −3 yard stuff on 4th & 1 at 2:39 ends it."},
        ],
    },
    401856739: {
        "headline": "An end-zone pick on 4th & 3, followed by a soul-crushing 20-play, 12-minute-45-second Oklahoma TD march",
        "verdict": "Florida’s defense again kept the Gators alive (down just 7–13 late in Q3), but Tramell Jones Jr. went 10-for-22 with 0 TD passes and 2 INTs — and on its second possession after his end-zone interception on 4th down, Oklahoma bled 12:45 off the clock on a single drive.",
        "tags": ["0 pts in 2nd half", "20-play / 12:45 Opp TD drive", "Jones 10/22, 0 TD, 2 INT"],
        "moments": [
            {"when": "Q3 6:22", "spot": "4th & 3 · OKL 17", "kind": "to", "text": "Down just 7–13 with a chance to take the lead, Florida passes on a chip-shot FG — and Tramell Jones Jr. is intercepted in the end zone by C. Guillory (touchback)."},
            {"when": "Q3 2:34 → Q4 4:56", "spot": "20 plays · 89 yds", "kind": "bad", "text": "After the teams trade punts, Oklahoma runs 20 plays for 89 yards over 12 MINUTES AND 45 SECONDS, converting repeatedly before a 6-yard TD pass on 3rd & Goal with 4:56 left (7–20)."},
            {"when": "Q4 4:20", "spot": "4th & 3 · UF 32", "kind": "bad", "also": ["Q4 1:56"], "text": "Trying to rally immediately, Jones is sacked for −15 yards back to the UF 17 (K. Lewis) — turnover on downs leading to an Oklahoma clinching FG (7–23)."},
            {"when": "Q4 0:29", "spot": "2nd & 7 · UF 48", "kind": "to", "text": "Jones throws his second interception of the half (P. Bowen) to close out a zero-point second half (Off EPA −0.10, Led 0% of the game)."},
        ],
    },
}

# Turning-point plays of Florida's 4 one-score wins (4-0), typed and checked the same way.
ESCAPE_DOSSIERS = {
    401856687: {
        "headline": "16 penalties for 138 yards — saved by a 53-yard 4th-and-1 TD, 7 sacks, and 3-for-3 Durkin kicks",
        "verdict": "Peak Act I chaos. Florida gave Auburn nearly a field-and-a-half of free penalty yards and surrendered +0.32 defensive EPA/play, yet escaped Jordan-Hare because Jadan Baugh broke open 4th & 1 and the pass rush sacked Auburn seven times.",
        "tags": ["16 flags (138 yds!)", "7 sacks made", "53-yd 4th & 1 TD"],
        "moments": [
            {"when": "Q4 12:38", "spot": "4th & 1 · UF 47", "kind": "good", "also": ["Q3 1:24"], "text": "Leading 34–24 after Auburn’s 15-play touchdown drive, Florida dials up a gutsy 4th & 1 handoff — Jadan Baugh explodes 53 yards to the house (41–24)."},
            {"when": "Q4 11:07", "spot": "4th & 10 · AUB 42", "kind": "good", "also": ["Q4 12:25"], "text": "Florida’s defensive front sacks Auburn twice on the drive (D. Kalu at 12:25, then E. Oyebadejo for −4 yds on 4th & 10) to force a turnover on downs."},
            {"when": "Q4 4:20", "spot": "4th & 5 · AUB 37", "kind": "good", "also": ["Q4 2:53"], "text": "Philo hits D. Clark for 9 yards on 4th & 5 to extend the clinching drive; Patrick Durkin drills a 40-yard FG at 2:53 (44–32, 3-for-3 on the day)."},
            {"when": "Q4 0:43", "spot": "3rd & 7 · UF 29", "kind": "good", "also": ["Q4 1:19", "Q4 0:24"], "text": "Two more late sacks (1:19 and 0:43) leave Auburn facing 4th & 13 — converted with a 35-yard TD pass at 0:24, too little, too late (44–39)."},
        ],
    },
    401856724: {
        "headline": "Down 3–17 at #4 Texas with a backup QB: 4th & 12 conversion, Arch Manning strip-sack at 1:58, and a 3rd & 7 ice",
        "verdict": "The single wildest upset on Florida’s 2026 ledger — and the exact afternoon Florida’s defense was reborn. Starting backup Tramell Jones Jr. after back-to-back blowout losses (Aaron Philo was out with a throwing-shoulder injury from the South Carolina game, per the AP), Florida trailed 0–10 and 3–17 (after a 63-yd punt return TD), led just 18% of the game, and stunned #4 Texas in Austin.",
        "tags": ["Led only 18% of game", "5 sacks · Arch strip-sack @ 1:58", "Backup QB 2 TD / 0 INT"],
        "moments": [
            {"when": "Q2 2:44", "spot": "4th & 1 · UT 50", "kind": "good", "also": ["Q2 11:27"], "text": "Down 3–17 after giving up a 63-yard punt return TD, Florida’s defense stuffs Texas for −1 yd on 4th & 1 (T. Jackson) to spark the comeback."},
            {"when": "Q2 0:51", "spot": "4th & 12 · UT 36", "kind": "good", "also": ["Q2 0:18"], "text": "Season-saving throw: Tramell Jones Jr. fires 17 yards to D. Wilson on 4th & 12, then hits L. Dippre for a 7-yard TD at 0:18 (10–17 at half)."},
            {"when": "Q3 6:50 → Q4 10:40", "spot": "Two long scoring drives", "kind": "good", "text": "Two surgical drives around a three-and-out: 15 plays / 69 yds / 8:03 (Dippre TD, 17–17), followed by 14 plays / 57 yds / 6:31 (Durkin 28-yd FG, 20–17)."},
            {"when": "Q4 8:34", "spot": "4th & 2 · UT 48", "kind": "good", "also": ["Q4 9:07", "Q4 6:22"], "text": "Florida sacks Arch Manning on 3rd & 1, then Brendan Bett stuffs Manning for −3 yds on 4th & 2 (turnover on downs); Jadan Baugh punches in an 11-yd TD six plays later (27–17)."},
            {"when": "Q4 1:58", "spot": "2nd & 8 · UT 48", "kind": "good", "also": ["Q4 5:06"], "text": "After Texas converts 4th & 6 with a 62-yd bomb, scores to make it 27–24 and gets the ball back at its 46, Myles Graham STRIP-SACKS Arch Manning (−9 yds, recovered by K. Clark at UT 39)!"},
            {"when": "Q4 1:44", "spot": "3rd & 7 · UT 36", "kind": "good", "text": "Tramell Jones Jr. scrambles left for 9 yards and the game-icing 1st down; Texas spends its last timeout and Florida kneels out a 27–24 win in Austin."},
        ],
    },
    401856884: {
        "headline": "Led for only 20% of the game: an end-zone holding safety, a 7:30 Q4 TD march, and two straight 4th-down stops",
        "verdict": "With Aaron Philo back under center after a two-week detour (0 TD, 0 INT), Florida won an ugly SEC rock fight in Lexington by leaning on its reborn defense (−0.03 Def EPA), a safety, and a relentless 14-play Q4 drive.",
        "tags": ["Led only 20% of game", "End-zone hold Safety", "2 Q4 4th-down stops"],
        "moments": [
            {"when": "Q2 2:06", "spot": "3rd & 6 · UK 8", "kind": "good", "text": "Trailing 0–7 with zero offensive rhythm, Florida gets on the board when Kentucky is flagged for holding in its own end zone (L. Heard) — automatic Safety (2–7) and free kick."},
            {"when": "Q3 14:13", "spot": "1st & 10 · UK 37", "kind": "good", "also": ["Q3 10:06"], "text": "Opening drive of the second half: edge rusher Jayden Woods strip-sacks Kentucky’s QB (−7 yds, recovered by B. Bett at the UK 30), setting up a 7-play touchdown drive and a 2-point run for Florida’s first lead (10–7)."},
            {"when": "Q4 9:08", "spot": "14 plays · 67 yds · 7:30", "kind": "good", "text": "Trailing 13–14, Florida grinds out a 7-minute-30-second march capped by an Aaron Philo 2-yard TD rush and a 2-point conversion pass to D. Wilson (21–14)."},
            {"when": "Q4 1:28", "spot": "4th & 10 · UK 35", "kind": "good", "also": ["Q4 5:29", "Q4 1:47"], "text": "After stopping UK on 4th & 9 at 5:29 (and getting stuffed on its own 4th & 1 at 1:47), B. Hanks III breaks up Kentucky’s final 4th & 10 heave to seal it."},
        ],
    },
    401856748: {
        "headline": "A 57-yard scoop-and-score, a replay-overturned 4th-down stop, and THREE sacks on Vandy’s final drive",
        "verdict": "Florida trailed 17–24 at halftime and led for just 18% of the afternoon — yet Aaron Philo went 20-for-26 (241 yds, 0 INT), Myles Graham scored a 57-yard defensive TD, and the pass rush sacked Vanderbilt three times in the final 109 seconds.",
        "tags": ["Led only 18% of game", "57-yd scoop-and-score TD", "3 sacks on final drive"],
        "moments": [
            {"when": "Q2 5:27", "spot": "1st & 10 · UF 44", "kind": "good", "text": "Two minutes after Florida takes its first lead (10–9), T. Jackson forces a Vanderbilt fumble and Myles Graham returns it 57 yards for a touchdown (17–9)."},
            {"when": "Q3 6:40", "spot": "4th & 1 · VAN 36", "kind": "good", "also": ["Q3 4:07"], "text": "With Florida down 17–24, Vanderbilt appears to convert 4th & 1 — automatic replay OVERTURNS the spot to a 0-yard stuff (turnover on downs), setting up Florida’s tying TD drive (24–24)."},
            {"when": "Q4 2:18", "spot": "1st & Goal · VAN 10", "kind": "good", "also": ["Q4 8:27"], "text": "Tied 27–27 after a 14-play Durkin FG drive and a Vanderbilt answer, Florida marches 75 yards and Jadan Baugh bursts in from 10 yards out for the go-ahead score (34–27)."},
            {"when": "Q4 1:49 → 0:30", "spot": "Final Vandy drive", "kind": "good", "text": "Total pass-rush takeover: sack #1 at 1:49 (A. Allen Jr.), sack #2 at 0:44 (replay overturns an incompletion into an E. Oyebadejo sack!), and sack #3 on 4th & 21 at 0:30 (Jayden Woods, −12 yds) to end the game."},
        ],
    },
}

DEPTH_BINS = [
    ("behind", "Behind line / LOS (≤0)", [0, 1]),
    ("short", "Short (1–9 yds)", [2, 3]),
    ("mid", "Intermediate (10–19 yds)", [4, 5]),
    ("deep", "Deep (20+ yds)", [6, 7]),
]


def main():
    meta = json.loads((JSON_OUT / "meta.json").read_text())
    pm = json.loads((JSON_OUT / "power_model.json").read_text())
    pm_by_id = {int(t["team_id"]): t for t in pm["teams"]}
    eye = json.loads((JSON_OUT / "eye_test.json").read_text())
    eye_by_id = {int(t["team_id"]): t for t in eye["teams"]}
    sig_all = json.loads((JSON_OUT / "signals.json").read_text())["teams"]
    sig_df = pd.DataFrame(sig_all)
    sig_uf = next(t for t in sig_all if int(t["team_id"]) == UF_ID)
    sig_lsu = next(t for t in sig_all if int(t["team_id"]) == LSU_ID)
    lsu_pm_doc = json.loads((JSON_OUT / "lsu_postmortem.json").read_text())

    games_all = json.loads((JSON_OUT / "games.json").read_text())
    uf_games = sorted([g for g in games_all if int(g["team_id"]) == UF_ID], key=lambda g: g["date"])
    gids = {int(g["game_id"]) for g in uf_games}
    win_gids = {int(g["game_id"]) for g in uf_games if g["result"] == "W"}
    loss_gids = {int(g["game_id"]) for g in uf_games if g["result"] == "L"}

    downs = pd.read_csv(DERIVED / "downs_by_game.csv")
    downs = downs[downs.game_id.isin(gids)]
    passing = pd.read_csv(DERIVED / "passing_by_game.csv")
    passing = passing[passing.game_id.isin(gids)]
    rushing = pd.read_csv(DERIVED / "rushing_by_game.csv")
    rushing = rushing[rushing.game_id.isin(gids)]
    tend = pd.read_csv(DERIVED / "tendencies_by_game.csv")
    tend = tend[tend.game_id.isin(gids)]

    # Build per-game forensic ledger + collect box QB/defensive hero totals
    game_rows = []
    tot_fgm = tot_fga = 0
    qb_box = {}
    def_box = {}

    for g in uf_games:
        gid = int(g["game_id"])
        wk = int(g["week"])
        b = json.loads((BOX / f"{gid % 2000}.json").read_text())[str(gid)]
        is_away = int(b["away"]["id"]) == UF_ID
        si = 0 if is_away else 1
        sname = "away" if is_away else "home"
        oname = "home" if is_away else "away"
        tstats = {r[0]: (r[1], r[2]) for r in b.get("team_stats", [])}

        def pi(k, j):
            try:
                return int(tstats[k][j])
            except Exception:
                return 0

        dcols = b["players"].get("defensive", {}).get("cols", [])
        ix_s = dcols.index("SACKS") + 2 if "SACKS" in dcols else None
        ix_t = dcols.index("TFL") + 2 if "TFL" in dcols else None

        def sum_def(side_name, ix_):
            if ix_ is None:
                return 0.0
            tot = 0.0
            for row in b["players"].get("defensive", {}).get(side_name, []):
                try:
                    tot += float(row[ix_])
                except Exception:
                    pass
            return tot

        # Accumulate individual defensive box totals
        for row in b["players"].get("defensive", {}).get(sname, []):
            name = row[0]
            rec = def_box.setdefault(name, {"athlete_id": row[1], "sacks": 0.0, "tfl": 0.0, "pd": 0.0, "td": 0.0, "tot": 0.0})
            for ci, col in enumerate(dcols):
                key = col.lower()
                if key in rec:
                    try:
                        rec[key] += float(row[ci + 2])
                    except Exception:
                        pass

        # Accumulate QB passing lines & build per-game primary QB summary
        qb_parts = []
        for row in b["players"].get("passing", {}).get(sname, []):
            name, aid = str(row[0]).strip(), row[1]
            if not name or name.lower() == "team":
                continue
            ca = str(row[2]).split("/")
            c, a = (int(ca[0]), int(ca[1])) if len(ca) == 2 else (0, 0)
            yds, td, it = int(row[3]), int(row[5]), int(row[6])
            if a >= 3:
                short = name.split()[-1] if name != "Tramell Jones Jr." else "Jones"
                qb_parts.append(f"{short} {c}/{a} ({td}TD/{it}I)")
            rec = qb_box.setdefault(name, {"athlete_id": aid, "games": 0, "cmp": 0, "att": 0, "yds": 0, "td": 0, "int": 0})
            rec["games"] += 1
            rec["cmp"] += c
            rec["att"] += a
            rec["yds"] += yds
            rec["td"] += td
            rec["int"] += it

        sacks_allowed = sum_def(oname, ix_s)
        tfl_allowed = sum_def(oname, ix_t)
        sacks_made = sum_def(sname, ix_s)
        tfl_made = sum_def(sname, ix_t)

        uf_to, opp_to = pi("Turnovers", si), pi("Turnovers", 1 - si)
        uf_fum, opp_fum = pi("Fumbles lost", si), pi("Fumbles lost", 1 - si)
        uf_int, opp_int = pi("Interceptions thrown", si), pi("Interceptions thrown", 1 - si)
        uf_pen = tstats.get("Penalties-yards", ("0-0", "0-0"))[si]
        opp_pen = tstats.get("Penalties-yards", ("0-0", "0-0"))[1 - si]
        pen_n, pen_y = [int(x) for x in uf_pen.split("-")] if "-" in uf_pen else (0, 0)

        fg_m = fg_a = 0
        for row in b["players"].get("kicking", {}).get(sname, []):
            try:
                m, a = str(row[2]).split("/")
                fg_m += int(m)
                fg_a += int(a)
            except Exception:
                pass
        tot_fgm += fg_m
        tot_fga += fg_a

        # Per-game turnover-regressed EPA/play (off & def)
        do = downs[(downs.game_id == gid) & (downs.off_id == UF_ID)]
        dd = downs[(downs.game_id == gid) & (downs.def_id == UF_ID)]
        off_epa = float((do.epa.sum() + 4.2 * uf_fum + 2.5 * uf_int) / max(do.plays.sum(), 1))
        def_epa = float((dd.epa.sum() + 4.2 * opp_fum + 2.5 * opp_int) / max(dd.plays.sum(), 1))

        d4 = do[do.down == 4]
        d4_att = int(d4.plays.sum())
        d4_conv = int(d4.succ.sum())
        d4_epa = round(float(d4.epa.sum()), 2)

        uf_lines = [int(x) for x in b[sname]["lines"]]
        opp_lines = [int(x) for x in b[oname]["lines"]]
        q3_diff = sum(uf_lines[:3]) - sum(opp_lines[:3]) if len(uf_lines) >= 3 else 0
        q4_diff = uf_lines[3] - opp_lines[3] if len(uf_lines) >= 4 else 0

        act = "Act I" if wk <= 4 else ("Act II" if wk <= 10 else "Act III")
        opp_pm = pm_by_id.get(int(g["opp_id"]))
        row_out = {
            "game_id": gid,
            "week": wk,
            "act": act,
            "date": g["date"],
            "site": g["site"],
            "opp_id": int(g["opp_id"]),
            "opp": g["opp"],
            "opp_fbs": bool(g["opp_is_fbs"]),
            "opp_power_rank": opp_pm["power_rank"] if opp_pm else None,
            "result": g["result"],
            "pf": int(g["points_for"]),
            "pa": int(g["points_against"]),
            "margin": int(g["margin"]),
            "overtime": bool(g["overtime"]),
            "ng_margin": int(g["ng_margin"]),
            "avg_lead": round(float(g["avg_lead"]), 1),
            "led_pct": round(float(g["led_pct"]), 4),
            "uf_lines": uf_lines,
            "opp_lines": opp_lines,
            "q3_diff": q3_diff,
            "q4_diff": q4_diff,
            "off_epa": round(off_epa, 2),
            "def_epa": round(def_epa, 2),
            "sacks_allowed": int(round(sacks_allowed)),
            "tfl_allowed": int(round(tfl_allowed)),
            "sacks_made": int(round(sacks_made)),
            "tfl_made": int(round(tfl_made)),
            "uf_to": uf_to,
            "opp_to": opp_to,
            "uf_fum": uf_fum,
            "opp_fum": opp_fum,
            "uf_int": uf_int,
            "opp_int": opp_int,
            "fg_m": fg_m,
            "fg_a": fg_a,
            "pen_str": uf_pen,
            "opp_pen_str": opp_pen,
            "pen_n": pen_n,
            "pen_y": pen_y,
            "d4_att": d4_att,
            "d4_conv": d4_conv,
            "d4_epa": d4_epa,
            "qb_line": " / ".join(qb_parts),
        }
        if gid in LOSS_DOSSIERS:
            row_out["loss_dossier"] = LOSS_DOSSIERS[gid]
        if gid in ESCAPE_DOSSIERS:
            row_out["escape_dossier"] = ESCAPE_DOSSIERS[gid]
        game_rows.append(row_out)

    # The typed dossiers must agree with the play-by-play, or nothing is written (see dossier_check.py).
    dossier_check.check(SEASON, UF_ID, "UF", "Florida", game_rows)
    dossier_check.publish(SEASON, UF_ID, game_rows)

    # Generic split builder for wins vs losses (and acts)
    def split_block(id_set):
        gr = [r for r in game_rows if r["game_id"] in id_set]
        n = len(gr)
        do = downs[(downs.game_id.isin(id_set)) & (downs.off_id == UF_ID)]
        dd = downs[(downs.game_id.isin(id_set)) & (downs.def_id == UF_ID)]
        ro = rushing[(rushing.game_id.isin(id_set)) & (rushing.off_id == UF_ID)]
        po = passing[(passing.game_id.isin(id_set)) & (passing.off_id == UF_ID) & (passing.bin >= 0)]
        to_n = tend[(tend.game_id.isin(id_set)) & (tend.off_id == UF_ID) & (tend.neutral == 1)]
        run_d = do[do.is_pass == 0]
        pass_d = do[do.is_pass == 1]
        d3 = do[do.down == 3]
        d4 = do[do.down == 4]
        deep_p = po[po.bin.isin([6, 7])]
        los_p = po[po.bin.isin([0, 1])]
        return {
            "games": n,
            "ppg": round(sum(r["pf"] for r in gr) / n, 1),
            "papg": round(sum(r["pa"] for r in gr) / n, 1),
            "avg_margin": round(sum(r["margin"] for r in gr) / n, 1),
            "avg_q4_diff": round(sum(r["q4_diff"] for r in gr) / n, 1),
            "run_succ": round(float(run_d.succ.sum() / run_d.plays.sum()), 4),
            "run_epa": round(float(run_d.epa.sum() / run_d.plays.sum()), 3),
            "stuff_pct": round(float(ro.stuff.sum() / ro.att.sum()), 4),
            "line_ypc": round(float(ro.line_yds.sum() / ro.att.sum()), 2),
            "expl_run_pct": round(float(ro.expl.sum() / ro.att.sum()), 4),
            "pass_succ": round(float(pass_d.succ.sum() / pass_d.plays.sum()), 4),
            "pass_epa": round(float(pass_d.epa.sum() / pass_d.plays.sum()), 3),
            "deep_share": round(float(deep_p.att.sum() / po.att.sum()), 4),
            "deep_att": int(deep_p.att.sum()),
            "deep_cmp_pct": round(float(deep_p.cmp.sum() / max(deep_p.att.sum(), 1)), 4),
            "deep_epa": round(float(deep_p.epa.sum() / max(deep_p.att.sum(), 1)), 2),
            "los_att": int(los_p.att.sum()),
            "los_share": round(float(los_p.att.sum() / po.att.sum()), 4),
            "los_epa": round(float(los_p.epa.sum() / max(los_p.att.sum(), 1)), 2),
            "sacks_allowed_pg": round(sum(r["sacks_allowed"] for r in gr) / n, 1),
            "tfl_allowed_pg": round(sum(r["tfl_allowed"] for r in gr) / n, 1),
            "sacks_made_pg": round(sum(r["sacks_made"] for r in gr) / n, 1),
            "tfl_made_pg": round(sum(r["tfl_made"] for r in gr) / n, 1),
            "d3_conv": round(float(d3.succ.sum() / d3.plays.sum()), 4),
            "d4_conv_str": f"{int(d4.succ.sum())}/{int(d4.plays.sum())}",
            "d4_epa": round(float(d4.epa.sum()), 2),
            "to_margin": sum(r["opp_to"] - r["uf_to"] for r in gr),
            "uf_to_tot": sum(r["uf_to"] for r in gr),
            "pen_y_pg": round(sum(r["pen_y"] for r in gr) / n, 1),
            "pen_n_pg": round(sum(r["pen_n"] for r in gr) / n, 1),
            "fg_str": f"{sum(r['fg_m'] for r in gr)}/{sum(r['fg_a'] for r in gr)}",
            "off_epa": round(float(do.epa.sum() / do.plays.sum()), 3),
            "def_epa": round(float(dd.epa.sum() / dd.plays.sum()), 3),
            "neut_pass_pct": round(float(to_n.passes.sum() / to_n.plays.sum()), 4),
        }

    # Three-Act narrative breakdown
    acts = []
    for key, label, wk_lo, wk_hi, note in [
        ("act1", "Act I · Weeks 1–4 (Shootout Fireworks)", 1, 4, "{ppg} PPG and {low_off:+.2f} or better Off EPA every week — including blowing out #11 Ole Miss 52–28 — while hiding a leaky defense."),
        ("act2", "Act II · Weeks 5–10 (The Cliff + Austin Miracle)", 5, 10, "4 blowout losses (9 giveaways, QB carousel whiplash) sandwiched around the stunning 27–24 backup-QB upset AT #4 Texas."),
        ("act3", "Act III · Weeks 11–13 (Defense Reborn & Closers)", 11, 13, "Philo returns with 0 INTs (and 0 passing TDs!), Durkin goes 7/7 FG, and the pass rush steals 3 straight to finish 8–4."),
    ]:
        ids = {r["game_id"] for r in game_rows if wk_lo <= r["week"] <= wk_hi}
        gr = [r for r in game_rows if r["game_id"] in ids]
        blk = split_block(ids)
        w_n = sum(1 for r in gr if r["result"] == "W")
        l_n = len(gr) - w_n
        acts.append({
            "key": key,
            "label": label,
            "record": f"{w_n}-{l_n}",
            "ppg": blk["ppg"],
            "papg": blk["papg"],
            "off_epa": blk["off_epa"],
            "def_epa": blk["def_epa"],
            "sacks_made_pg": blk["sacks_made_pg"],
            "uf_to_tot": blk["uf_to_tot"],
            "to_margin": blk["to_margin"],
            "fg_str": blk["fg_str"],
            "note": note.format(ppg=blk["ppg"], low_off=min(r["off_epa"] for r in gr)),
        })

    # Midseason Defensive Transformation: Weeks 1-6 vs Weeks 7-13
    def def_half(label, wk_lo, wk_hi, opp_note):
        gr = [r for r in game_rows if wk_lo <= r["week"] <= wk_hi]
        ids = {r["game_id"] for r in gr}
        dd = downs[(downs.game_id.isin(ids)) & (downs.def_id == UF_ID)]
        rd = rushing[(rushing.game_id.isin(ids)) & (rushing.def_id == UF_ID)]
        pd_opp = passing[(passing.game_id.isin(ids)) & (passing.def_id == UF_ID) & (passing.bin >= 0)]
        d_pass = dd[dd.is_pass == 1]
        d_run = dd[dd.is_pass == 0]
        fbs_rks = [r["opp_power_rank"] for r in gr if r["opp_power_rank"] is not None]
        return {
            "label": label,
            "games": len(gr),
            "record": f"{sum(1 for r in gr if r['result'] == 'W')}-{sum(1 for r in gr if r['result'] == 'L')}",
            "papg": round(sum(r["pa"] for r in gr) / len(gr), 1),
            "def_epa": round(float(dd.epa.sum() / dd.plays.sum()), 3),
            "opp_pass_epa": round(float(pd_opp.epa.sum() / pd_opp.att.sum()), 3),
            "opp_pass_succ": round(float(d_pass.succ.sum() / d_pass.plays.sum()), 4),
            "opp_run_succ": round(float(d_run.succ.sum() / d_run.plays.sum()), 4),
            "stuff_pct": round(float(rd.stuff.sum() / rd.att.sum()), 4),
            "sacks_made_pg": round(sum(r["sacks_made"] for r in gr) / len(gr), 1),
            "tfl_made_pg": round(sum(r["tfl_made"] for r in gr) / len(gr), 1),
            "avg_opp_pwr": round(sum(fbs_rks) / len(fbs_rks), 1) if fbs_rks else None,
            "opp_note": opp_note,
        }

    def_transform = [
        def_half("Weeks 1–6 (Big-12 Shootout Era)", 1, 6, "FAU, Campbell, @ Auburn, Ole Miss, @ Mizzou, South Carolina"),
        def_half("Weeks 7–13 (SEC Havoc Rebirth)", 7, 13, "@ #4 Texas, #1 Georgia, #17 Oklahoma, @ Kentucky, Vandy, @ FSU"),
    ]

    # QB Carousel split: Aaron Philo vs Tramell Jones Jr.
    qb_rows = []
    for name, role_note in [
        ("Aaron Philo", "Starter W1–6; hurt his throwing shoulder late vs. South Carolina and missed Texas (per the AP); replaced mid-Georgia after 2 INTs; returned W11–13 with 0 TD & 0 INT across 3 straight wins."),
        ("Tramell Jones Jr.", "Miracle upset starter AT #4 Texas (22/35, 2 TD, 0 INT + game-icing 3rd & 7 scramble), then crushed by Georgia & Oklahoma (0 TD, 3 INT + scoop-and-score)."),
    ]:
        sub = passing[(passing.off_id == UF_ID) & (passing.passer == name)]
        sub_d = sub[sub.bin >= 0]
        att = int(sub.att.sum())
        cmp_n = int(sub.cmp.sum())
        yds = int(sub.yds.sum())
        ints = int(sub.ints.sum())
        epa_att = float(sub.epa.sum() / max(att, 1))
        los = sub_d[sub_d.bin.isin([0, 1])]
        deep = sub_d[sub_d.bin.isin([6, 7])]
        d_att = int(sub_d.att.sum())
        adot = float(sub_d.air.sum() / max(d_att, 1))
        bx = qb_box.get(name, {})
        qb_rows.append({
            "player": name,
            "athlete_id": bx.get("athlete_id"),
            "games": bx.get("games", 0),
            "cmp": cmp_n,
            "att": att,
            "cmp_pct": round(cmp_n / max(att, 1), 4),
            "yds": yds,
            "td": bx.get("td", 0),
            "ints": ints,
            "int_rate": round(ints / max(att, 1), 4),
            "epa_att": round(epa_att, 3),
            "adot": round(adot, 1),
            "los_share": round(float(los.att.sum() / max(d_att, 1)), 4),
            "los_epa": round(float(los.epa.sum() / max(los.att.sum(), 1)), 2),
            "deep_share": round(float(deep.att.sum() / max(d_att, 1)), 4),
            "deep_cmp_pct": round(float(deep.cmp.sum() / max(deep.att.sum(), 1)), 4),
            "deep_epa": round(float(deep.epa.sum() / max(deep.att.sum(), 1)), 2),
            "note": role_note,
        })

    # Passing depth breakdown (8 wins vs 4 losses)
    depth_rows = []
    tot_w = int(passing[(passing.game_id.isin(win_gids)) & (passing.off_id == UF_ID) & (passing.bin >= 0)].att.sum())
    tot_l = int(passing[(passing.game_id.isin(loss_gids)) & (passing.off_id == UF_ID) & (passing.bin >= 0)].att.sum())
    for key, label, bins in DEPTH_BINS:
        pw = passing[(passing.game_id.isin(win_gids)) & (passing.off_id == UF_ID) & (passing.bin.isin(bins))]
        pl = passing[(passing.game_id.isin(loss_gids)) & (passing.off_id == UF_ID) & (passing.bin.isin(bins))]
        aw, cw, ew, iw = int(pw.att.sum()), int(pw.cmp.sum()), float(pw.epa.sum()), int(pw.ints.sum())
        al, cl, el, il = int(pl.att.sum()), int(pl.cmp.sum()), float(pl.epa.sum()), int(pl.ints.sum())
        depth_rows.append({
            "key": key,
            "label": label,
            "w_att": aw,
            "w_share": round(aw / max(tot_w, 1), 4),
            "w_cmp": round(cw / max(aw, 1), 4),
            "w_epa": round(ew / max(aw, 1), 2),
            "w_int": iw,
            "l_att": al,
            "l_share": round(al / max(tot_l, 1), 4),
            "l_cmp": round(cl / max(al, 1), 4),
            "l_epa": round(el / max(al, 1), 2),
            "l_int": il,
        })

    # Coaching & play-calling audit vs FBS. The ranks quoted in the first note are computed like the row's own
    # rank: other teams' numbers move a rank without Florida's changing.
    uf_rank = lambda col: int((sig_df[col] > float(sig_uf[col])).sum() + 1)
    audit_spec = [
        ("d1_pass_rate", "1st & 10 neutral pass rate", "pct", f"Stubbornly run-heavy (#{uf_rank('d1_pass_rate')} of 138) despite passing at 51.8% success (#{uf_rank('d1_pass_succ')}) vs rushing at 40.0% (#{uf_rank('d1_run_succ')})."),
        ("first_down_leak", "1st-down play-calling leak", "pct", "18th-worst play-calling leak in FBS — left free early-down efficiency on the table every Saturday."),
        ("behind_share", "Behind-the-line / LOS throw share", "pct", "#5 highest screen/LOS throw rate in America (nearly 3 in 10 passes!)."),
        ("pass_mix", "Pass depth mix value (EPA/att)", "epa", "#134 of 138 in FBS — one of the 5 most conservative throw-depth profiles in college football."),
        ("pass_exec", "Passing execution above depth mix", "epa", "Top-25 nationally (#23) — when the staff actually let Philo & Jones push the ball past the sticks, they delivered."),
        ("d4_short_go_pct", "4th & 1–2 Go rate", "pct", "Aggressive and decisive (#27 in FBS) — paid off with Baugh’s 53-yd TD at Auburn and 9-for-14 (+13.2 EPA) on 4th down in wins."),
    ]
    coaching_audit = []
    for col, label, fmt, note in audit_spec:
        val = float(sig_uf[col])
        med = float(sig_df[col].median())
        rk = int((sig_df[col] > val).sum() + 1)
        coaching_audit.append({
            "key": col,
            "label": label,
            "fmt": fmt,
            "value": round(val, 4),
            "fbs_median": round(med, 4),
            "rank": rk,
            "note": note,
        })

    # Mirror-Image Twin comparison vs 2026 LSU
    pm_uf = pm_by_id[UF_ID]
    pm_lsu = pm_by_id[LSU_ID]
    eye_uf = eye_by_id[UF_ID]
    eye_lsu = eye_by_id[LSU_ID]
    lsu_s = lsu_pm_doc["summary"]

    # The numbers inside these notes are computed, not typed: typed ones had drifted from the data
    # ("19 spots lower", "lost by 1, 1, and 6", "+26.6 vs Ole Miss").
    uf_lost_by = sorted(-r["margin"] for r in game_rows if r["result"] == "L")
    lsu_lost_by = sorted(-g["margin"] for g in lsu_pm_doc["games"] if g["result"] == "L")
    lsu_close = [str(m) for m in lsu_lost_by if m <= 8]
    d1_rank = lambda team: int((sig_df["d1_pass_rate"] > float(team["d1_pass_rate"])).sum() + 1)
    signed = lambda v: f"{'+' if v > 0 else '−' if v < 0 else ''}{abs(v)}"
    versus = lambda r: f"{signed(r['margin'])} {'at' if r['site'] == 'Away' else 'vs'} {r['opp']}"
    swing = max(zip(game_rows, game_rows[1:]), key=lambda pair: abs(pair[1]["margin"] - pair[0]["margin"]))

    mirror_vs_lsu = [
        {"metric": "Actual W-L record", "uf": "8–4", "lsu": "7–5", "note": f"Florida finished a full game ahead despite ranking {pm_uf['power_rank'] - pm_lsu['power_rank']} spots lower in Power Rating."},
        {"metric": "Power Model / Eye Test rank", "uf": f"#{pm_uf['power_rank']} / #{eye_uf['eye_rank']}", "lsu": f"#{pm_lsu['power_rank']} / #{eye_lsu['eye_rank']}", "note": f"Models see LSU as a Top-10 roster; Florida profiles as #{pm_uf['power_rank']} with #{eye_uf['eye_rank']} Playoff DNA."},
        {"metric": "Played-Like wins (Luck)", "uf": f"{sig_uf['played_like']:.2f} ({sig_uf['luck']:+.2f})", "lsu": f"{sig_lsu['played_like']:.2f} ({sig_lsu['luck']:+.2f})", "note": f"A {sig_uf['luck'] - sig_lsu['luck']:.2f}-win Luck swing between the two SEC rivals!"},
        {"metric": "1-Score game record", "uf": f"{eye_uf['os_w']}–{eye_uf['os_l']}", "lsu": f"{eye_lsu['os_w']}–{eye_lsu['os_l']}", "note": f"Florida won every nail-biter ({eye_uf['os_w']}–{eye_uf['os_l']}); LSU lost every single one ({eye_lsu['os_w']}–{eye_lsu['os_l']})."},
        {"metric": "Close entering Q4 (Q4 margin)", "uf": f"{eye_uf['cq4_w']}–{eye_uf['cq4_l']} ({eye_uf['cq4_m']:+.1f})", "lsu": f"{eye_lsu['cq4_w']}–{eye_lsu['cq4_l']} ({eye_lsu['cq4_m']:+.1f})", "note": f"Exact opposite fourth-quarter identities: {eye_uf['archetype']} vs. {lsu_s['nov_q4_for']}–{lsu_s['nov_q4_against']} November collapse."},
        {"metric": "Avg loss margin (closest loss)", "uf": f"{sum(r['margin'] for r in game_rows if r['result'] == 'L') / 4:+.1f} (−{uf_lost_by[0]})", "lsu": f"{lsu_s['avg_loss_margin']:+.1f} (−{lsu_lost_by[0]})", "note": f"Florida NEVER lost close — every loss was by {uf_lost_by[0]}–{uf_lost_by[-1]} pts. LSU’s one-score losses were by {', '.join(lsu_close[:-1])}, and {lsu_close[-1]}."},
        {"metric": "Field goal kicking", "uf": f"{tot_fgm}/{tot_fga} ({tot_fgm / tot_fga * 100:.1f}%)", "lsu": f"{lsu_s['fg_str']} ({lsu_s['fg_pct'] * 100:.1f}%)", "note": "Patrick Durkin missed once all season; LSU’s missed 38-yd FG cost them Texas."},
        {"metric": "1st & 10 neutral pass rate", "uf": f"{sig_uf['d1_pass_rate'] * 100:.1f}% (#{d1_rank(sig_uf)})", "lsu": f"{sig_lsu['d1_pass_rate'] * 100:.1f}% (#{d1_rank(sig_lsu)})", "note": "Florida ran into brick walls on 1st down; LSU threw aggressively early."},
        {"metric": "Game-to-game volatility (SD)", "uf": f"{eye_uf['game_sd']:.1f} pts", "lsu": f"{eye_lsu['game_sd']:.1f} pts", "note": f"Florida had the wildest week-to-week swing in the Top 25 (from {versus(swing[0])} to {versus(swing[1])})."},
    ]

    # Key season heroes
    rushing_players = json.loads((JSON_OUT / "rushing_players.json").read_text())
    baugh = next((r for r in rushing_players if int(r["team_id"]) == UF_ID and r["player"] == "Jadan Baugh"), None)
    jw = def_box.get("Jayden Woods", {})
    mg = def_box.get("Myles Graham", {})
    heroes = [
        {
            "name": "Jayden Woods",
            "athlete_id": jw.get("athlete_id"),
            "role": "EDGE · Havoc Engine",
            "stat": f"{jw.get('sacks', 0):.1f} sacks · {jw.get('tfl', 0):.1f} TFL · {int(jw.get('tot', 0))} tackles",
            "note": "Strip-sacked Kentucky to flip Week 11, then closed Vanderbilt with a −12 yd sack on 4th & 21 with 0:30 left.",
        },
        {
            "name": "Myles Graham",
            "athlete_id": mg.get("athlete_id"),
            "role": "LB · Closer-in-Chief",
            "stat": f"{int(mg.get('tot', 0))} tackles · {mg.get('sacks', 0):.1f} sacks · {mg.get('tfl', 0):.1f} TFL · 1 TD",
            "note": "Strip-sacked Arch Manning at #4 Texas (1:58 Q4), housed a 57-yd scoop-and-score vs Vandy, and returned a fumble 42 yds vs #1 Georgia.",
        },
        {
            "name": "Jadan Baugh",
            "athlete_id": baugh["athlete_id"] if baugh else None,
            "role": "RB · Short-Yardage Hammer",
            "stat": f"{baugh['att']} att · {baugh['ypc']:.1f} YPC · {baugh['short_conv_pct'] * 100:.1f}% short-yd conv" if baugh else "",
            "note": "Broke Auburn on a 53-yd 4th & 1 TD, scored the winning TD at #4 Texas (6:22 Q4), and punched in the winner vs Vandy (2:18 Q4).",
        },
        {
            "name": "Patrick Durkin",
            "athlete_id": 5219725,
            "role": "K · Automatic Points",
            "stat": f"{tot_fgm}/{tot_fga} FG ({tot_fgm / tot_fga * 100:.1f}%) · Long 53 yds",
            "note": "Went 18-for-19 with makes from 53, 49, 48, 45, 42, 40, and 40 — including 3/3 at Auburn, 2/2 at #4 Texas, and 4/4 at FSU.",
        },
    ]

    payload = {
        "season": SEASON,
        "games_through": meta["games_through"],
        "built_at_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "team_id": UF_ID,
        "summary": {
            "record": "8-4",
            "wins": 8,
            "losses": 4,
            "power_rank": pm_uf["power_rank"],
            "power_rating": pm_uf["power_rating"],
            "off_rank": pm_uf["off_rank"],
            "def_rank": pm_uf["def_rank"],
            "eye_rank": eye_uf["eye_rank"],
            "eye_grade": eye_uf["eye_grade"],
            "archetype": eye_uf["archetype"],
            "havoc_rank": eye_uf["havoc_rank"],
            "prot_rank": eye_uf["prot_rank"],
            "clutch_rank": eye_uf["clutch_rank"],
            "ap_rank": eye_uf["ap_rank"],
            "cfp_rank": eye_uf["cfp_rank"],
            "fpi_rank": pm_uf["fpi_rank"],
            "sor_rank": sig_uf["sor_rank"],
            "played_like": round(float(sig_uf["played_like"]), 2),
            "luck": round(float(sig_uf["luck"]), 2),
            "active_qb": pm_uf["active_qb"],
            "one_score": f"{eye_uf['os_w']}-{eye_uf['os_l']}",
            "close_q4": f"{eye_uf['cq4_w']}-{eye_uf['cq4_l']}",
            "close_q4_margin": eye_uf["cq4_m"],
            "fg_str": f"{tot_fgm}/{tot_fga}",
            "fg_pct": round(tot_fgm / max(tot_fga, 1), 4),
            "game_sd": eye_uf["game_sd"],
            "max_upside": eye_uf["max_upside"],
            "def_td": eye_uf["def_td"],
            "sacks_tot": int(round(eye_uf["sacks"])),
            "tfl_tot": int(round(eye_uf["tfl"])),
            "avg_win_margin": round(sum(r["margin"] for r in game_rows if r["result"] == "W") / 8, 1),
            "avg_loss_margin": round(sum(r["margin"] for r in game_rows if r["result"] == "L") / 4, 1),
            "closest_loss": max(r["margin"] for r in game_rows if r["result"] == "L"),
            "w1_4_ppg": acts[0]["ppg"],
            "w5_10_ppg": acts[1]["ppg"],
            "w11_13_ppg": acts[2]["ppg"],
        },
        "mirror_vs_lsu": mirror_vs_lsu,
        "acts": acts,
        "def_transform": def_transform,
        "qbs": qb_rows,
        "splits": {
            "wins": split_block(win_gids),
            "losses": split_block(loss_gids),
        },
        "depth": depth_rows,
        "coaching_audit": coaching_audit,
        "heroes": heroes,
        "games": game_rows,
    }
    (JSON_OUT / "florida_postmortem.json").write_text(json.dumps(payload, separators=(",", ":"), allow_nan=False))
    print(
        f"florida_postmortem.json written ({len(game_rows)} games, "
        f"W1-6 Def EPA {def_transform[0]['def_epa']:+.3f} -> W7-13 {def_transform[1]['def_epa']:+.3f}, "
        f"FG {tot_fgm}/{tot_fga}, 1-score {payload['summary']['one_score']})."
    )


if __name__ == "__main__":
    main()
