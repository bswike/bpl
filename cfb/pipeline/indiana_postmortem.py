#!/usr/bin/env python3
"""2026 Indiana 11-2 Post-Mortem data generator (/cfb/indiana/postmortum).

    python3 cfb/pipeline/indiana_postmortem.py

Forensic breakdown of Indiana's 2026 season through the Big Ten Championship
(11-2, a 31-21 title-game win over UCLA): how 7 points, 4 missed/blocked field
goals, and a 3rd-down shortfall separated the Hoosiers from 13-0 — plus the vertical passing
attack (#138/138 behind-LOS, #3 Pass Depth Mix, #3 Boom), QB room audit
(Josh Hoover vs Grant Wilson), complete 10-miss Field Goal Horror Ledger,
hand-written dossiers checked against ESPN's play-by-play (dossier_check.py)
for both losses and the three wildest escapes (including dueling 60-yard field
goals vs Minnesota), a three-way comparison with 2026 Florida & LSU, and the Big
Ten Championship result vs UCLA, set against this site's pregame projection.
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

IU_ID = 84
UF_ID = 57
LSU_ID = 99
UCLA_ID = 26
SEASON = 2026
BIG_TEN_TITLE_GID = 401869534

# This site's Power Model projection for the Big Ten title game, as published on the page before kickoff
# (build of 2026-12-04). The model drops a game from its projections once it is played, so it is kept here.
B1G_PREGAME = {"spread": -7.0, "margin": 7.2, "win_prob": 0.6731}

# Turning-point play sequences for Indiana's 2 losses (combined margin: -7 pts).
# Checked against ESPN's play-by-play by dossier_check.check() on every build;
# `also` lists additional play clocks cited in a moment's prose (dropped from JSON).
LOSS_DOSSIERS = {
    401858488: {
        "headline": "0-for-2 on field goals (including a 32-yd shank), two Q3 fumbles, and two OSU 4th-down TDs in a 4-pt loss",
        "verdict": "Indiana edged Ohio State in turnover-regressed EPA/play (+0.07 vs +0.04), picked off Julian Sayin twice, sacked OSU four times, and drove to the Buckeye 27 in the final two minutes — yet lost 15–19 because of six points left on missed field goals and two Q3 fumbles.",
        "tags": ["0/2 FG (32 & 55 yds)", "2–2 turnovers", "Two OSU 4th-down TDs"],
        "moments": [
            {"when": "Q2 5:11", "spot": "4th & 6 · OSU 14", "kind": "bad", "text": "Leading 7–3 at the end of a 12-play, 66-yard drive, Nico Radicic pushes a chip-shot 32-yard field goal wide — three free points evaporated in a 4-point game."},
            {"when": "Q2 0:07", "spot": "4th & Goal · IU 2", "kind": "bad", "text": "Ohio State answers with a 15-play, 80-yard march capped by a 4th & Goal touchdown pass from Julian Sayin to B. Jackson with 7 seconds left in the half (7–10)."},
            {"when": "Q3 14:21", "spot": "2nd & 9 · IU 26", "kind": "to", "also": ["Q3 11:51", "Q3 9:05"], "text": "Twin Q3 fumbles crush Indiana’s momentum: D. Chandler is stripped after a 19-yard catch (leading to an OSU FG at 11:51, 7–13), then Josh Hoover is strip-sacked for −11 yards on 4th & 4 at 9:05."},
            {"when": "Q3 1:56", "spot": "4th & 6 · OSU 37", "kind": "bad", "also": ["Q3 6:21", "Q4 12:46"], "text": "After Amare Ferrell’s 2nd INT of Julian Sayin at 6:21 gives IU life, Radicic misses his second FG of the day (55 yards). Seven plays later at 12:46, Sayin hits Jeremiah Smith for a 38-yard TD on 4th & 1 (7–19)."},
            {"when": "Q4 1:53 → 1:02", "spot": "OSU 33 → OSU 27", "kind": "flag", "also": ["Q4 10:30", "Q4 3:22"], "text": "Down 15–19 after Hoover’s 19-yard TD to Nick Marsh (10:30) and a punt forced against OSU backup L. Fahey (intentional grounding at 3:22), an IU holding penalty (A. Ajani) creates 2nd & 20; Hoover is stuffed for 0 yards on 3rd & 4 and throws incomplete to Marsh on 4th & 4."},
        ],
    },
    401858535: {
        "headline": "One Washington lineman (#74 D. Azzopardi) blocks TWO field goals — including the 37-yd OT game-tyer!",
        "verdict": "Zero turnovers committed (0–1 turnovers), 4 sacks made, 9 TFLs, and a 24–17 lead in the fourth quarter on the road — yet Indiana’s kicking protection unit surrendered two blocked field goals to the same Washington defender, handing the Huskies a 27–24 walk-off win in overtime.",
        "tags": ["2 BLOCKED FGs by #74 Azzopardi", "0–1 turnovers", "Lost in OT by 3"],
        "moments": [
            {"when": "Q1 13:26 → 13:10", "spot": "3rd & 16 · WASH 35", "kind": "good", "text": "Sixteen seconds after Washington’s Demond Williams Jr. rips off a 65-yard TD run on 3rd & 16 (13:26, 0–7), backup Grant Wilson answers on play #1 with a 74-yard bomb to Charlie Becker (7–7)."},
            {"when": "Q2 1:49", "spot": "4th & 2 · WASH 40", "kind": "coach", "text": "Tied 14–14, Lee Beebe Jr. is stuffed for 0 yards on 4th & 2 (turnover on downs) — one of several failed short-yardage spots."},
            {"when": "Q3 12:36", "spot": "4th & 6 · WASH 27", "kind": "bad", "text": "BLOCKED FG #1: Washington’s D. Azzopardi blocks Nico Radicic’s 46-yard field goal attempt — wiping out a 7-play, 48-yard opening drive."},
            {"when": "Q4 4:47 → 3:34", "spot": "IU 47 → IU 20", "kind": "bad", "also": ["Q4 9:06", "Q4 1:36"], "text": "Leading 24–17 after Josh Hoover enters and hits Nick Marsh for a 35-yard TD (9:06), Indiana gives up a 27-yard WR trick pass (D. Roebuck to C. Lawson) setting up Washington’s tying 20-yard TD (24–24). Marsh is shaken up on Indiana’s final Q4 drive at 1:36."},
            {"when": "Q5 0:00", "spot": "4th & 4 · WASH 19", "kind": "bad", "text": "BLOCKED FG #2 (WALK-OFF): After Byron Baldwin Jr.’s OT sack holds Washington to a 46-yard FG (24–27), Paddy McAteer lines up from 37 yards to force 2OT — and D. Azzopardi blocks his SECOND field goal of the day to end the game."},
        ],
    },
}

# Turning-point play sequences for Indiana's 3 wildest 1-score escapes
ESCAPE_DOSSIERS = {
    401858481: {
        "headline": "Down 6–17 with 12:01 left (Led 12% of game): Nick Marsh’s 75-yd & 4th-and-1 44-yd TDs flip Lincoln upside down",
        "verdict": "Indiana led just 12% of a brutal night in Lincoln and fell behind 6–17 early in Q4 — before Josh Hoover and Nick Marsh detonated two explosive TDs in under five minutes, and the defense shut down Nebraska on consecutive Q4 fourth downs.",
        "tags": ["Led only 12% of game", "75-yd TD + 44-yd 4th-down TD", "5 sacks · 2 Q4 4th-down stops"],
        "moments": [
            {"when": "Q3 4:58", "spot": "3rd & 16 · IU 36", "kind": "good", "also": ["Q3 5:21"], "text": "Trailing 6–10 with Nebraska threatening to pull away, J. Burnham sacks A. Colandrea (5:21) and Jamari Sharpe picks him off at the IU 2."},
            {"when": "Q4 11:51", "spot": "1st & 10 · IU 25", "kind": "good", "also": ["Q4 12:01"], "text": "Ten seconds after Nebraska scores a 39-yard rushing TD at 12:01 to go up (6–17), Josh Hoover hits Nick Marsh across the middle for a 75-yard 1-play touchdown (13–17)!"},
            {"when": "Q4 7:13", "spot": "4th & 1 · NEB 44", "kind": "good", "text": "Ultimate Curt Cignetti guts: facing 4th & 1 at the NEB 44, Hoover throws left to Nick Marsh — 44 yards to the house for the go-ahead TD (20–17)!"},
            {"when": "Q4 1:15", "spot": "4th & 10 · NEB 45", "kind": "good", "also": ["Q4 4:40", "Q4 0:04"], "text": "After forcing a 4th & 9 turnover on downs at 4:40, Tobi Osunsanmi sacks Colandrea for −6 yards on 4th & 10; Indiana then smothers a chaotic multi-lateral desperation play at 0:04."},
        ],
    },
    401858496: {
        "headline": "A 13–6 Big House rock fight: 4 sacks, 10 TFLs, a goal-line sack, and a 2-play OT knockout",
        "verdict": "Indiana’s worst offensive day of 2026 (−0.25 Off EPA, Hoover 8/18 for 81 yds) turned into a defensive masterpiece at Michigan Stadium (−0.25 Def EPA) — four sacks, two takeaways, two missed Michigan FGs, and an immediate two-play OT touchdown.",
        "tags": ["Def EPA −0.25", "4 sacks / 10 TFLs", "2-play OT TD + 4th-down stop"],
        "moments": [
            {"when": "Q1 6:32", "spot": "2nd & 9 · MICH 32", "kind": "good", "also": ["Q2 11:28", "Q2 9:31"], "text": "Isaiah Jones recovers a T. Carr fumble (−4 yards) and Amare Ferrell picks off Carr at 11:28 (19-yard return) to set up two field goals and a 6–0 lead (9:31)."},
            {"when": "Q3 7:46", "spot": "3rd & Goal · IU 1", "kind": "good", "also": ["Q3 6:58"], "text": "At the end of an 8:02 Michigan drive at the IU 1, Tobi Osunsanmi buries T. Carr for a −13 yard sack — forcing Michigan into a missed 32-yard FG (6:58)!"},
            {"when": "Q4 0:25", "spot": "3rd & Goal · IU 3", "kind": "good", "also": ["Q4 0:02"], "text": "Michigan bleeds 7:32 off the Q4 clock down to the IU 3 — Rolijah Hardy’s −5 yard sack forces a tying 26-yard FG at 0:00 (6–6) instead of a walk-off TD."},
            {"when": "Q5 0:00", "spot": "2 plays · 25 yds", "kind": "good", "text": "Hoover hits B. Schott for 21 yards on play #1 and scores on a 4-yard keeper on play #2 (13–6). Indiana’s defense stuffs Michigan on 4th & 9 at the IU 13 to leave Ann Arbor victorious."},
        ],
    },
    401858501: {
        "headline": "DUELING 60-YARD FIELD GOALS IN THE FINAL 19 SECONDS — plus 2 replay overturns, a blocked FG, and a 1-play OT bomb!",
        "verdict": "Arguably the single most unhinged regular-season game in 2026 college football. Indiana survived a blocked 52-yd FG, a missed 31-yd FG, a replay-overturned TD, a fumbled 4th-down snap, a replay-overturned INT, and a 60-yard Minnesota go-ahead kick with 0:19 left — only to answer with a 60-yard buzzer-beater of their own!",
        "tags": ["Dueling 60-yd FGs in 19 sec!", "2 replay overturns + blocked FG", "1-play OT TD + 4th-down sack"],
        "moments": [
            {"when": "Q2 13:24", "spot": "4th & 6 · MINN 34", "kind": "bad", "also": ["Q2 1:40"], "text": "Special-teams nightmares #1 and #2: Radicic has a 52-yard FG blocked by R. Sunram and then shanks a 31-yard chip shot wide at 1:40 (7–10 at halftime)."},
            {"when": "Q4 9:20 → 9:11", "spot": "3rd & 7 · MINN 9", "kind": "to", "text": "Backup Grant Wilson appears to throw a 9-yard go-ahead TD to S. Preston — OVERTURNED by replay to incomplete! On 4th & 7, Indiana fumbles the snap for −9 yards (turnover)."},
            {"when": "Q4 3:04 → 0:19", "spot": "INT overturned → 60-yd FG", "kind": "bad", "also": ["Q4 3:05"], "text": "After Radicic ties it 13–13 (3:05), Jacob Savage’s apparent INT is OVERTURNED by replay! Minnesota marches to the IU 42 and drills a 60-yard go-ahead FG with 0:19 left (13–16)!"},
            {"when": "Q4 0:13 → 0:00", "spot": "33-yd grab → 60-yd BOMB", "kind": "good", "text": "ICE IN THEIR VEINS: Grant Wilson fires 33 yards to Charlie Becker out of bounds at the MINN 42 (0:13) — and Paddy McAteer hammers an answering 60-yard field goal at 0:00 to force OT (16–16)!!"},
            {"when": "Q5 0:00", "spot": "1 play TD + 4th & 4 sack", "kind": "good", "text": "Very first snap of OT: Grant Wilson launches a 25-yard TD bomb to Charlie Becker (23–16). On Minnesota’s possession, J. Utzinger and Tobi Osunsanmi deliver back-to-back sacks on 3rd & 3 and 4th & 4 to seal an all-timer."},
        ],
    },
}

# Complete log of all 10 missed field goals + the 60-yard miracle in 2026
FG_HORROR_LEDGER = [
    {"week": 3, "opp": "Western Kentucky", "result": "W 38–0", "kicker": "Paddy McAteer", "dist": 54, "when": "Q1 7:59", "outcome": "Missed", "kind": "bad", "impact": "Harmless in a 38–0 rout, but early warning sign on 50+ yd kicks."},
    {"week": 5, "opp": "@ Rutgers", "result": "W 47–15", "kicker": "Nico Radicic", "dist": 22, "when": "Q2 1:11", "outcome": "Missed (22 yds!)", "kind": "bad", "impact": "Missed from extra-point range right before halftime."},
    {"week": 7, "opp": "Ohio State", "result": "L 15–19", "kicker": "Nico Radicic", "dist": 32, "when": "Q2 5:11", "outcome": "Missed (32 yds!)", "kind": "bad", "impact": "CRITICAL — 3 free points evaporated in a 4-point loss."},
    {"week": 7, "opp": "Ohio State", "result": "L 15–19", "kicker": "Nico Radicic", "dist": 55, "when": "Q3 1:56", "outcome": "Missed", "kind": "bad", "impact": "CRITICAL — 0-for-2 day left 6 points on the board in a 15–19 loss."},
    {"week": 8, "opp": "@ Michigan", "result": "W 13–6 OT", "kicker": "Paddy McAteer", "dist": 56, "when": "Q2 0:01", "outcome": "Missed", "kind": "bad", "impact": "Would have made it 9–0 at half; instead IU needed overtime."},
    {"week": 9, "opp": "Minnesota", "result": "W 23–16 OT", "kicker": "Nico Radicic", "dist": 52, "when": "Q2 13:24", "outcome": "BLOCKED", "kind": "to", "impact": "Blocked by R. Sunram — first sign of FG protection cracks."},
    {"week": 9, "opp": "Minnesota", "result": "W 23–16 OT", "kicker": "Nico Radicic", "dist": 31, "when": "Q2 1:40", "outcome": "Missed (31 yds!)", "kind": "bad", "impact": "Second sub-35-yard shank in three weeks; kept Minnesota alive."},
    {"week": 9, "opp": "Minnesota", "result": "W 23–16 OT", "kicker": "Paddy McAteer", "dist": 60, "when": "Q4 0:00", "outcome": "GOOD (60 yds!!)", "kind": "good", "impact": "The miracle counter-punch: answered Minnesota’s 60-yd FG with 0:00 left to force OT!"},
    {"week": 11, "opp": "USC", "result": "W 27–13", "kicker": "Nico Radicic", "dist": 44, "when": "Q2 6:27", "outcome": "Missed", "kind": "bad", "impact": "First game with new long snapper #47 J. Tolle; IU still pulled away."},
    {"week": 12, "opp": "@ Washington", "result": "L 24–27 OT", "kicker": "Nico Radicic", "dist": 46, "when": "Q3 12:36", "outcome": "BLOCKED", "kind": "to", "impact": "CRITICAL — blocked by #74 D. Azzopardi in a game that went to OT."},
    {"week": 12, "opp": "@ Washington", "result": "L 24–27 OT", "kicker": "Paddy McAteer", "dist": 37, "when": "Q5 0:00", "outcome": "BLOCKED (Walk-off)", "kind": "to", "impact": "SEASON KILLER — #74 D. Azzopardi blocks his 2nd kick of the day to end OT."},
]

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
    sig_iu = next(t for t in sig_all if int(t["team_id"]) == IU_ID)
    sig_uf = next(t for t in sig_all if int(t["team_id"]) == UF_ID)
    sig_lsu = next(t for t in sig_all if int(t["team_id"]) == LSU_ID)
    lsu_doc = json.loads((JSON_OUT / "lsu_postmortem.json").read_text())
    uf_doc = json.loads((JSON_OUT / "florida_postmortem.json").read_text())

    games_all = json.loads((JSON_OUT / "games.json").read_text())
    iu_games = sorted([g for g in games_all if int(g["team_id"]) == IU_ID], key=lambda g: g["date"])
    gids = {int(g["game_id"]) for g in iu_games}
    win_gids = {int(g["game_id"]) for g in iu_games if g["result"] == "W"}
    loss_gids = {int(g["game_id"]) for g in iu_games if g["result"] == "L"}

    downs = pd.read_csv(DERIVED / "downs_by_game.csv")
    downs = downs[downs.game_id.isin(gids)]
    passing = pd.read_csv(DERIVED / "passing_by_game.csv")
    passing = passing[passing.game_id.isin(gids)]
    rushing = pd.read_csv(DERIVED / "rushing_by_game.csv")
    rushing = rushing[rushing.game_id.isin(gids)]
    tend = pd.read_csv(DERIVED / "tendencies_by_game.csv")
    tend = tend[tend.game_id.isin(gids)]

    game_rows = []
    tot_fgm = tot_fga = 0
    qb_box, ru_box, rec_box, def_box, int_box, kick_tot = {}, {}, {}, {}, {}, {}

    for g in iu_games:
        gid = int(g["game_id"])
        wk = int(g["week"])
        b = json.loads((BOX / f"{gid % 2000}.json").read_text())[str(gid)]
        is_away = int(b["away"]["id"]) == IU_ID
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

        for row in b["players"].get("defensive", {}).get(sname, []):
            rec = def_box.setdefault(row[0], {"athlete_id": row[1], "sacks": 0.0, "tfl": 0.0, "pd": 0.0, "tot": 0.0, "td": 0.0})
            for ci, col in enumerate(dcols):
                k = col.lower()
                if k in rec:
                    try:
                        rec[k] += float(row[ci + 2])
                    except Exception:
                        pass

        for row in b["players"].get("interceptions", {}).get(sname, []):
            rec = int_box.setdefault(row[0], {"athlete_id": row[1], "ints": 0, "yds": 0, "td": 0})
            rec["ints"] += int(row[2])
            rec["yds"] += int(row[3])
            rec["td"] += int(row[4])

        for row in b["players"].get("rushing", {}).get(sname, []):
            rec = ru_box.setdefault(row[0], {"athlete_id": row[1], "car": 0, "yds": 0, "td": 0})
            rec["car"] += int(row[2])
            rec["yds"] += int(row[3])
            rec["td"] += int(row[5])

        for row in b["players"].get("receiving", {}).get(sname, []):
            rec = rec_box.setdefault(row[0], {"athlete_id": row[1], "rec": 0, "yds": 0, "td": 0})
            rec["rec"] += int(row[2])
            rec["yds"] += int(row[3])
            rec["td"] += int(row[5])

        qb_parts = []
        for row in b["players"].get("passing", {}).get(sname, []):
            name, aid = str(row[0]).strip(), row[1]
            if not name or name.lower() == "team":
                continue
            ca = str(row[2]).split("/")
            c, a = (int(ca[0]), int(ca[1])) if len(ca) == 2 else (0, 0)
            yds, td, it = int(row[3]), int(row[5]), int(row[6])
            if a >= 5:
                short = name.split()[-1]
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

        iu_to, opp_to = pi("Turnovers", si), pi("Turnovers", 1 - si)
        iu_fum, opp_fum = pi("Fumbles lost", si), pi("Fumbles lost", 1 - si)
        iu_int, opp_int = pi("Interceptions thrown", si), pi("Interceptions thrown", 1 - si)
        iu_pen = tstats.get("Penalties-yards", ("0-0", "0-0"))[si]
        pen_n, pen_y = [int(x) for x in iu_pen.split("-")] if "-" in iu_pen else (0, 0)

        fg_m = fg_a = 0
        for row in b["players"].get("kicking", {}).get(sname, []):
            try:
                m, a = str(row[2]).split("/")
                fg_m += int(m)
                fg_a += int(a)
                k = kick_tot.setdefault(row[0], [0, 0])
                k[0] += int(m)
                k[1] += int(a)
            except Exception:
                pass
        tot_fgm += fg_m
        tot_fga += fg_a

        do = downs[(downs.game_id == gid) & (downs.off_id == IU_ID)]
        dd = downs[(downs.game_id == gid) & (downs.def_id == IU_ID)]
        off_epa = float((do.epa.sum() + 4.2 * iu_fum + 2.5 * iu_int) / max(do.plays.sum(), 1))
        def_epa = float((dd.epa.sum() + 4.2 * opp_fum + 2.5 * opp_int) / max(dd.plays.sum(), 1))

        d4 = do[do.down == 4]
        iu_lines = [int(x) for x in b[sname]["lines"]]
        opp_lines = [int(x) for x in b[oname]["lines"]]
        q3_diff = sum(iu_lines[:3]) - sum(opp_lines[:3]) if len(iu_lines) >= 3 else 0
        q4_diff = iu_lines[3] - opp_lines[3] if len(iu_lines) >= 4 else 0

        opp_pm = pm_by_id.get(int(g["opp_id"]))
        row_out = {
            "game_id": gid,
            "week": wk,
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
            "iu_lines": iu_lines,
            "opp_lines": opp_lines,
            "q3_diff": q3_diff,
            "q4_diff": q4_diff,
            "off_epa": round(off_epa, 2),
            "def_epa": round(def_epa, 2),
            "sacks_allowed": int(round(sacks_allowed)),
            "tfl_allowed": int(round(tfl_allowed)),
            "sacks_made": int(round(sacks_made)),
            "tfl_made": int(round(tfl_made)),
            "iu_to": iu_to,
            "opp_to": opp_to,
            "fg_m": fg_m,
            "fg_a": fg_a,
            "pen_str": iu_pen,
            "pen_n": pen_n,
            "pen_y": pen_y,
            "d4_att": int(d4.plays.sum()),
            "d4_conv": int(d4.succ.sum()),
            "d4_epa": round(float(d4.epa.sum()), 2),
            "qb_line": " / ".join(qb_parts),
        }
        if gid in LOSS_DOSSIERS:
            row_out["loss_dossier"] = LOSS_DOSSIERS[gid]
        if gid in ESCAPE_DOSSIERS:
            row_out["escape_dossier"] = ESCAPE_DOSSIERS[gid]
        game_rows.append(row_out)

    # Check every typed dossier against ESPN's play-by-play before publishing
    dossier_check.check(SEASON, IU_ID, "IU", "Indiana", game_rows)
    dossier_check.publish(SEASON, IU_ID, game_rows)

    # Wins vs Losses split
    def split_block(id_set):
        gr = [r for r in game_rows if r["game_id"] in id_set]
        n = len(gr)
        do = downs[(downs.game_id.isin(id_set)) & (downs.off_id == IU_ID)]
        dd = downs[(downs.game_id.isin(id_set)) & (downs.def_id == IU_ID)]
        ro = rushing[(rushing.game_id.isin(id_set)) & (rushing.off_id == IU_ID)]
        po = passing[(passing.game_id.isin(id_set)) & (passing.off_id == IU_ID) & (passing.bin >= 0)]
        to_n = tend[(tend.game_id.isin(id_set)) & (tend.off_id == IU_ID) & (tend.neutral == 1)]
        run_d = do[do.is_pass == 0]
        pass_d = do[do.is_pass == 1]
        d3 = do[do.down == 3]
        d4 = do[do.down == 4]
        deep_p = po[po.bin.isin([6, 7])]
        los_p = po[po.bin.isin([0, 1])]
        fgm = sum(r["fg_m"] for r in gr)
        fga = sum(r["fg_a"] for r in gr)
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
            "los_epa": round(float(los_p.epa.sum() / max(los_p.att.sum(), 1)), 2),
            "sacks_allowed_pg": round(sum(r["sacks_allowed"] for r in gr) / n, 1),
            "sacks_made_pg": round(sum(r["sacks_made"] for r in gr) / n, 1),
            "d3_conv": round(float(d3.succ.sum() / d3.plays.sum()), 4),
            "d4_conv_str": f"{int(d4.succ.sum())}/{int(d4.plays.sum())}",
            "d4_epa": round(float(d4.epa.sum()), 2),
            "to_margin": sum(r["opp_to"] - r["iu_to"] for r in gr),
            "iu_to_tot": sum(r["iu_to"] for r in gr),
            "pen_y_pg": round(sum(r["pen_y"] for r in gr) / n, 1),
            "pen_n_pg": round(sum(r["pen_n"] for r in gr) / n, 1),
            "fg_str": f"{fgm}/{fga}",
            "fg_pct": round(fgm / max(fga, 1), 4),
            "off_epa": round(float(do.epa.sum() / do.plays.sum()), 3),
            "def_epa": round(float(dd.epa.sum() / dd.plays.sum()), 3),
            "neut_pass_pct": round(float(to_n.passes.sum() / to_n.plays.sum()), 4),
        }

    # QB comparison: Josh Hoover vs Grant Wilson
    usc_rk = pm_by_id[30]["power_rank"]
    qb_rows = []
    for name, role_note in [
        ("Josh Hoover", lambda q: f"Started 18 straight TDs with 0 INTs through Week 7, owned Nebraska & Purdue, threw 2 TDs on 13 passes in the Big Ten title win, and finished {q['td']} TD / {q['ints']} INT ({q['int_rate'] * 100:.1f}% INT%) with a {q['adot']:.1f} ADOT."),
        ("Grant Wilson", lambda q: f"Stepped in during Weeks 9–12 and went full Gunslinger: 305 yds vs #{usc_rk} USC, 74-yd bomb at Washington, and the 0:13 + OT heroics vs Minnesota ({q['deep_epa']:+.2f} EPA deep!)."),
    ]:
        sub = passing[(passing.off_id == IU_ID) & (passing.passer == name)]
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
        })
        qb_rows[-1]["note"] = role_note(qb_rows[-1])

    # Passing depth breakdown (wins vs losses)
    depth_rows = []
    tot_w = int(passing[(passing.game_id.isin(win_gids)) & (passing.off_id == IU_ID) & (passing.bin >= 0)].att.sum())
    tot_l = int(passing[(passing.game_id.isin(loss_gids)) & (passing.off_id == IU_ID) & (passing.bin >= 0)].att.sum())
    for key, label, bins in DEPTH_BINS:
        pw = passing[(passing.game_id.isin(win_gids)) & (passing.off_id == IU_ID) & (passing.bin.isin(bins))]
        pl = passing[(passing.game_id.isin(loss_gids)) & (passing.off_id == IU_ID) & (passing.bin.isin(bins))]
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

    # Coaching & Scheme Audit (Indiana vs FBS). The ranks quoted in the third-down note are computed like the row's
    # own rank: other teams' numbers move a rank without Indiana's changing.
    iu_rank = lambda col: int((sig_df[col] > float(sig_iu[col])).sum() + 1)
    sv = lambda col: float(sig_iu[col])
    loss_d3 = split_block(loss_gids)["d3_conv"]
    n_losses = len(loss_gids)
    audit_spec = [
        ("behind_share", "Behind-the-line / LOS throw share", "pct", lambda rk, med: f"{'DEAD LAST IN FBS' if rk == len(sig_df) else 'Near the bottom of FBS'} (#{rk} of {len(sig_df)}!) — almost no checkdowns, swings or behind-the-line throws; the exact anti-Florida passing diet."),
        ("pass_mix", "Pass depth mix value (EPA/att)", "epa", lambda rk, med: f"#{rk} in all of college football — Curt Cignetti’s passing tree attacks Intermediate & Deep windows relentlessly."),
        ("boom", "Offensive Boom (explosive fireworks)", "epa", lambda rk, med: f"#{rk} in FBS — explosive plays break open games in 10-second bursts (75-yd at Nebraska, 74-yd at Washington)."),
        ("first_down_leak", "1st-down play-calling leak", "pct", lambda rk, med: f"#{rk} worst leak in FBS: IU passed at {sv('d1_pass_succ') * 100:.1f}% success (#{iu_rank('d1_pass_succ')}) on 1st & 10 vs {sv('d1_run_succ') * 100:.1f}% rushing (#{iu_rank('d1_run_succ')}), yet still ran {(1 - sv('d1_pass_rate')) * 100:.1f}%."),
        ("third_down_luck", "3rd-down conversion vs expected", "pct", lambda rk, med: f"#{rk} in FBS ({sv('third_down_luck') * 100:+.1f}%): converted only {sv('d3_conv_pct') * 100:.1f}% despite yardage expecting {sv('d3_expected') * 100:.1f}% (#{iu_rank('d3_expected')}) — and {loss_d3 * 100:.1f}% in the {n_losses} losses.".replace("-", "−")),
        ("d4_short_go_pct", "4th & 1–2 Go rate", "pct", lambda rk, med: f"{'Below' if sv('d4_short_go_pct') < med else 'At or above'} FBS median (#{rk}), though the 4th & 1 at Nebraska won the game."),
    ]
    coaching_audit = []
    for col, label, fmt, note_of in audit_spec:
        val = float(sig_iu[col])
        med = float(sig_df[col].median())
        rk = int((sig_df[col] > val).sum() + 1)
        note = note_of(rk, med)
        coaching_audit.append({
            "key": col,
            "label": label,
            "fmt": fmt,
            "value": round(val, 4),
            "fbs_median": round(med, 4),
            "rank": rk,
            "note": note,
        })

    # Three-Way Post-Mortem Showdown: Indiana vs Florida (8-4) vs LSU (7-5)
    n_w = sum(r["result"] == "W" for r in game_rows)
    n_l = sum(r["result"] == "L" for r in game_rows)
    pm_iu, pm_uf, pm_lsu = pm_by_id[IU_ID], pm_by_id[UF_ID], pm_by_id[LSU_ID]
    eye_iu, eye_uf, eye_lsu = eye_by_id[IU_ID], eye_by_id[UF_ID], eye_by_id[LSU_ID]
    rk_col = lambda col, team: int((sig_df[col] > float(team[col])).sum() + 1)
    # LSU's flaw is counted from its own post-mortem: the sacks it allowed in its losses and the fourth-quarter
    # score of its three November losses. The data shows the sacks, not whose fault they were.
    lsu_lost = [g for g in lsu_doc["games"] if g["result"] == "L"]
    lsu_flaw = (f"{sum(g['sacks_allowed'] for g in lsu_lost)} sacks in {len(lsu_lost)} losses + "
                f"{lsu_doc['summary']['nov_q4_for']}–{lsu_doc['summary']['nov_q4_against']} Q4s in 3 Nov losses")
    tri_comparison = [
        {"metric": "Record (Power / Eye Rank)", "iu": f"{n_w}–{n_l} (#{pm_iu['power_rank']} / #{eye_iu['eye_rank']})", "uf": f"8–4 (#{pm_uf['power_rank']} / #{eye_uf['eye_rank']})", "lsu": f"7–5 (#{pm_lsu['power_rank']} / #{eye_lsu['eye_rank']})"},
        {"metric": "Played-Like Wins (Luck)", "iu": f"{sig_iu['played_like']:.2f} ({sig_iu['luck']:+.2f})", "uf": f"{sig_uf['played_like']:.2f} ({sig_uf['luck']:+.2f})", "lsu": f"{sig_lsu['played_like']:.2f} ({sig_lsu['luck']:+.2f})"},
        {"metric": "1-Score W-L (OT W-L)", "iu": f"{eye_iu['os_w']}–{eye_iu['os_l']} (2–1 OT)", "uf": f"{eye_uf['os_w']}–{eye_uf['os_l']} (0–0 OT)", "lsu": f"{eye_lsu['os_w']}–{eye_lsu['os_l']} (0–1 OT)"},
        {"metric": "Avg Loss Margin (Closest)", "iu": "−3.5 (−3 OT)", "uf": f"{uf_doc['summary']['avg_loss_margin']:+.1f} (−16)", "lsu": f"{lsu_doc['summary']['avg_loss_margin']:+.1f} (−1)"},
        {"metric": "Behind-LOS Throw Share", "iu": f"{sig_iu['behind_share']*100:.1f}% (#{rk_col('behind_share', sig_iu)}!)", "uf": f"{sig_uf['behind_share']*100:.1f}% (#{rk_col('behind_share', sig_uf)}!)", "lsu": f"{sig_lsu['behind_share']*100:.1f}% (#{rk_col('behind_share', sig_lsu)})"},
        {"metric": "Deep 20+ Share / Pass Mix", "iu": f"{sig_iu['deep_share']*100:.1f}% (#{rk_col('pass_mix', sig_iu)} mix!)", "uf": f"{sig_uf['deep_share']*100:.1f}% (#{rk_col('pass_mix', sig_uf)} mix)", "lsu": f"{sig_lsu['deep_share']*100:.1f}% (#{rk_col('pass_mix', sig_lsu)} mix)"},
        {"metric": "Field Goal Kicking", "iu": f"{tot_fgm}/{tot_fga} ({tot_fgm/tot_fga*100:.1f}%)", "uf": f"{uf_doc['summary']['fg_str']} ({uf_doc['summary']['fg_pct']*100:.1f}%)", "lsu": f"{lsu_doc['summary']['fg_str']} ({lsu_doc['summary']['fg_pct']*100:.1f}%)"},
        {"metric": "The One Fatal Flaw", "iu": "10 missed/blocked FGs & 3rd-down shortfall", "uf": "QB whiplash + 1st-down/behind-LOS handcuffs", "lsu": lsu_flaw},
    ]

    # Key Indiana stars across offense & defense
    osu_rk = pm_by_id[194]["power_rank"]
    cb, nm = rec_box["Charlie Becker"], rec_box["Nick Marsh"]
    lb, tr = ru_box["Lee Beebe Jr."], ru_box["Turbo Richard"]
    to_d, sd_d = def_box["Tobi Osunsanmi"], def_box["Stephen Daley"]
    pz, af = int_box["Preston Zachman"], int_box["Amare Ferrell"]
    # Season EPA per play allowed, all games: the same number as Indiana's row on /cfb/downs (defense)
    dd_all = downs[downs.def_id == IU_ID]
    def_epa_all = f"{float(dd_all.epa.sum() / dd_all.plays.sum()):+.3f}".replace("-", "−")
    ro_all = rushing[rushing.off_id == IU_ID]
    expl_all = float(ro_all.expl.sum() / ro_all.att.sum())
    stars = [
        {"name": "Charlie Becker", "athlete_id": cb["athlete_id"], "role": "WR1 · Deep Threat God", "stat": f"{cb['rec']} rec · {cb['yds']} yds ({cb['yds']/cb['rec']:.1f} YPR) · {cb['td']} TD", "note": "74-yd 1-play bomb at Washington; 33-yd grab at 0:13 + 25-yd OT game-winning TD vs Minnesota."},
        {"name": "Nick Marsh", "athlete_id": nm["athlete_id"], "role": "WR2 · Big-Game Detonator", "stat": f"{nm['rec']} rec · {nm['yds']} yds ({nm['yds']/nm['rec']:.1f} YPR) · {nm['td']} TD", "note": "Single-handedly flipped Nebraska (75-yd TD + 4th-and-1 44-yd TD in 4:38); 35-yd go-ahead TD at Washington."},
        {"name": "Turbo Richard & Lee Beebe Jr.", "athlete_id": tr["athlete_id"], "role": "RB · Thunder & Lightning", "stat": f"Beebe {lb['yds']}y ({lb['car']} car) · Turbo {tr['yds']}y ({tr['yds']/tr['car']:.1f} YPC, {tr['td']} TD)", "note": f"Powered a {expl_all * 100:.1f}% explosive rush rate and {float(sig_iu['hilite_ypo']):.2f} highlight yards/opportunity; 182 rushing yards between them in the Big Ten title game."},
        {"name": "Tobi Osunsanmi", "athlete_id": to_d["athlete_id"], "role": "EDGE · 4th-Down Closer", "stat": f"{to_d['sacks']:.1f} sacks · {to_d['tfl']:.1f} TFL · {int(to_d['tot'])} tackles", "note": "4th & 10 sack at Nebraska, −13 yd goal-line sack at Michigan, and 4th & 4 OT walk-off sack vs Minnesota!"},
        {"name": "Stephen Daley & Byron Baldwin Jr.", "athlete_id": sd_d["athlete_id"], "role": "DL/DB · Backfield Wreckers", "stat": f"Daley {sd_d['sacks']:.1f} sck / {sd_d['tfl']:.1f} TFL · Baldwin {def_box['Byron Baldwin Jr.']['sacks']:.1f} sck / {int(def_box['Byron Baldwin Jr.']['tot'])} tot", "note": f"Helped anchor the #{pm_iu['def_rank']} defense in FBS ({int(round(eye_iu['sacks']))} sacks, {int(round(eye_iu['tfl']))} TFLs, {def_epa_all} Def EPA/play)."},
        {"name": "Preston Zachman & Amare Ferrell", "athlete_id": pz["athlete_id"], "role": "DB · Ballhawks", "stat": f"Zachman {pz['ints']} INT · Ferrell {af['ints']} INT (2 vs #{osu_rk} OSU, 1 @ Mich, 1 vs UCLA)", "note": f"Engineered {int(eye_iu['ints_forced'])} interceptions to offset an absurdly unlucky {int(eye_iu['fums_rec'])} fumble recoveries all season."},
    ]

    # Big Ten Championship result vs UCLA (Dec 5, Lucas Oil Stadium), set against this site's pregame projection.
    # Every number below comes from the game's box score.
    ucla_pm = pm_by_id[UCLA_ID]
    ucla_eye = eye_by_id[UCLA_ID]
    tg = next(r for r in game_rows if r["game_id"] == BIG_TEN_TITLE_GID)
    tb = json.loads((BOX / f"{BIG_TEN_TITLE_GID % 2000}.json").read_text())[str(BIG_TEN_TITLE_GID)]
    t_side = "away" if int(tb["away"]["id"]) == IU_ID else "home"
    o_side = "home" if t_side == "away" else "away"
    t_si = 0 if t_side == "away" else 1
    t_stats = {r[0]: (r[1], r[2]) for r in tb.get("team_stats", [])}
    ts = lambda k, mine=True: t_stats[k][t_si if mine else 1 - t_si]
    tp = lambda cat, side: tb["players"].get(cat, {}).get(side, [])
    hoover = next(r for r in tp("passing", t_side) if r[0] == "Josh Hoover")
    opp_qb = tp("passing", o_side)[0]
    iu_rush = sorted(tp("rushing", t_side), key=lambda r: -int(r[3]))[:2]
    def_td = [r[0] for r in tp("defensive", t_side) if int(r[-1] or 0) > 0]
    picks = [r[0] for r in tp("interceptions", t_side) if int(r[2]) > 0]
    fg_row = next(r for r in tp("kicking", t_side) if str(r[2]) != "0/0")
    b1g_title = {
        "game_id": BIG_TEN_TITLE_GID,
        "date": tg["date"],
        "venue": tb.get("venue") or "Lucas Oil Stadium",
        "opp_id": UCLA_ID,
        "opp": "UCLA",
        "opp_record": f"{ucla_pm['wins']}-{ucla_pm['losses']}",
        "opp_power_rank": ucla_pm["power_rank"],
        "opp_off_rank": ucla_pm["off_rank"],
        "opp_def_rank": ucla_pm["def_rank"],
        "opp_eye_rank": ucla_eye["eye_rank"],
        "opp_archetype": ucla_eye["archetype"],
        "opp_qb": opp_qb[0],
        "result": tg["result"],
        "pf": tg["pf"],
        "pa": tg["pa"],
        "margin": tg["margin"],
        "iu_lines": tg["iu_lines"],
        "opp_lines": tg["opp_lines"],
        "pregame_spread": B1G_PREGAME["spread"],
        "pregame_margin": B1G_PREGAME["margin"],
        "pregame_win_prob": B1G_PREGAME["win_prob"],
        "facts": [
            f"Ground and pound: Indiana ran {ts('Rushing attempts')} times for {ts('Rushing yards')} yards "
            f"({iu_rush[0][0]} {iu_rush[0][3]}, {iu_rush[1][0]} {iu_rush[1][3]}) and held the ball "
            f"{ts('Time of possession')} to {ts('Time of possession', False)}. Josh Hoover threw just {hoover[2].split('/')[1]} "
            f"passes ({hoover[2]}, {hoover[3]} yds, {hoover[5]} TD, {hoover[6]} INT).",
            f"The kicking game behaved: {fg_row[0]} made his only field goal ({fg_row[4]} yds) and all {fg_row[5].split('/')[1]} extra points.",
            f"Takeaways and discipline: {picks[0]} picked off {opp_qb[0]} ({opp_qb[2]}, {opp_qb[3]} yds), {def_td[0]} scored a defensive "
            f"touchdown, and UCLA was flagged {ts('Penalties-yards', False).split('-')[0]} times for {ts('Penalties-yards', False).split('-')[1]} "
            f"yards to Indiana's {ts('Penalties-yards').split('-')[0]} for {ts('Penalties-yards').split('-')[1]}.",
            f"Third down stayed a problem: Indiana converted {ts('3rd down').replace('-', ' of ')} (UCLA {ts('3rd down', False).replace('-', ' of ')}), "
            f"and total yards finished Indiana {ts('Total yards')}, UCLA {ts('Total yards', False)}.",
        ],
    }

    losses_list = [r for r in game_rows if r["result"] == "L"]
    loss_fgm = sum(r["fg_m"] for r in losses_list)
    loss_fga = sum(r["fg_a"] for r in losses_list)
    tot_td = sum(v["td"] for v in qb_box.values())
    tot_int = sum(v["int"] for v in qb_box.values())

    payload = {
        "season": SEASON,
        "games_through": meta["games_through"],
        "built_at_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "team_id": IU_ID,
        "summary": {
            "record": f"{n_w}-{n_l}",
            "wins": n_w,
            "losses": n_l,
            "power_rank": pm_iu["power_rank"],
            "power_rating": pm_iu["power_rating"],
            "off_rank": pm_iu["off_rank"],
            "def_rank": pm_iu["def_rank"],
            "eye_rank": eye_iu["eye_rank"],
            "eye_grade": eye_iu["eye_grade"],
            "archetype": eye_iu["archetype"],
            "avalanche_rank": eye_iu["avalanche_rank"],
            "fun_rank": eye_iu["fun_rank"],
            "havoc_rank": eye_iu["havoc_rank"],
            "clutch_rank": eye_iu["clutch_rank"],
            "ap_rank": eye_iu["ap_rank"],
            "cfp_rank": eye_iu["cfp_rank"],
            "fpi_rank": pm_iu["fpi_rank"],
            "sor_rank": sig_iu["sor_rank"],
            "played_like": round(float(sig_iu["played_like"]), 2),
            "luck": round(float(sig_iu["luck"]), 2),
            "active_qb": pm_iu["active_qb"],
            "one_score": f"{eye_iu['os_w']}-{eye_iu['os_l']}",
            "ot_record": "2-1",
            "close_q4": f"{eye_iu['cq4_w']}-{eye_iu['cq4_l']}",
            "close_q4_margin": eye_iu["cq4_m"],
            "fg_str": f"{tot_fgm}/{tot_fga}",
            "fg_pct": round(tot_fgm / max(tot_fga, 1), 4),
            "loss_fg_str": f"{loss_fgm}/{loss_fga}",
            "loss_fg_pct": round(loss_fgm / max(loss_fga, 1), 4),
            "combined_loss_margin": sum(r["margin"] for r in losses_list),
            "avg_win_margin": round(sum(r["margin"] for r in game_rows if r["result"] == "W") / n_w, 1),
            "avg_loss_margin": round(sum(r["margin"] for r in losses_list) / n_l, 1),
            "st_sc": eye_iu["st_sc"],
            "radicic_fg": "{}/{}".format(*kick_tot.get("Nico Radicic", (0, 0))),
            "mcateer_fg": "{}/{}".format(*kick_tot.get("Paddy McAteer", (0, 0))),
            "deep_att": int(passing[(passing.off_id == IU_ID) & passing.bin.isin([6, 7])].att.sum()),
            "deep_ints": int(passing[(passing.off_id == IU_ID) & passing.bin.isin([6, 7])].ints.sum()),
            "qb_td_int": f"{tot_td}-{tot_int}",
            "sacks_tot": int(round(eye_iu["sacks"])),
            "tfl_tot": int(round(eye_iu["tfl"])),
            "ints_forced": int(eye_iu["ints_forced"]),
            "fums_rec": int(eye_iu["fums_rec"]),
            "game_sd": eye_iu["game_sd"],
            "osu_power_rank": osu_rk,
            "wash_power_rank": pm_by_id[264]["power_rank"],
            "neb_power_rank": pm_by_id[158]["power_rank"],
            "usc_power_rank": usc_rk,
        },
        "tri_comparison": tri_comparison,
        "fg_ledger": FG_HORROR_LEDGER,
        "qbs": qb_rows,
        "stars": stars,
        "splits": {
            "wins": split_block(win_gids),
            "losses": split_block(loss_gids),
        },
        "depth": depth_rows,
        "coaching_audit": coaching_audit,
        "b1g_title": b1g_title,
        "games": game_rows,
    }
    (JSON_OUT / "indiana_postmortem.json").write_text(json.dumps(payload, separators=(",", ":"), allow_nan=False))
    print(
        f"indiana_postmortem.json written & dossier-checked ({len(game_rows)} games, "
        f"FG {tot_fgm}/{tot_fga} ({tot_fgm/tot_fga*100:.1f}%), "
        f"loss FG {loss_fgm}/{loss_fga}, combined loss margin {payload['summary']['combined_loss_margin']}, "
        f"QB TD-INT {tot_td}-{tot_int})."
    )


if __name__ == "__main__":
    main()
