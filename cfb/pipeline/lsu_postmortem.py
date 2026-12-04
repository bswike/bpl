#!/usr/bin/env python3
"""2026 LSU 7-5 Post-Mortem data generator (/cfb/lsu/postmortum).

    python3 cfb/pipeline/lsu_postmortem.py

Aggregates LSU's 2026 game-by-game box scores, quarter-by-quarter scoring,
derived play-by-play splits (7 wins vs 5 losses), passing-depth breakdown,
coaching/play-calling signals, and hand-typed turning-point notes from each of
LSU's 5 losses into cfb/data/json/lsu_postmortem.json. The typed notes are
checked against the play-by-play (dossier_check.py) and the build stops if
they disagree with it.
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

LSU_ID = 99
SEASON = 2026

# Turning-point plays of LSU's 5 losses (401856688, 401856715, 401856740, 401856885, 401856754), typed by hand from
# the play-by-play. Nothing here is computed, so dossier_check.check() compares every score, spot, name, yardage
# and clock with the feed before the JSON is written, and stops the build on a mismatch. A moment's `when` is the
# feed's clock for its play; `also` lists the other plays its text cites (dropped from the JSON).
LOSS_DOSSIERS = {
    401856688: {
        "headline": "Two offsides on a 2-point try, a false start at the 5, and a final-minute end-zone pick",
        "verdict": "LSU never led on the road at #11 Ole Miss, yet fought back to 2nd & 5 at the Ole Miss 5 with 1:49 left and a chance to tie. Self-inflicted flags on both sides of the ball closed the door.",
        "tags": ["Red-zone INT", "Critical flags", "Zero pass rush (2 sacks / 3 TFL)"],
        "moments": [
            {"when": "Q4 6:20", "spot": "2-pt try", "kind": "flag", "text": "After Ole Miss scores the go-ahead touchdown, LSU jumps offside twice in a row (M. Blocton, then S. Washington), moving the 2-point conversion from the 3 to the 1; Ole Miss punches it in for a full 8-point lead (24–32)."},
            {"when": "Q4 4:49", "spot": "4th & 4 · LSU 31", "kind": "good", "also": ["Q4 1:59"], "text": "Sam Leavitt scrambles 13 yards up the middle to keep the 14-play, 69-yard would-be game-tying drive alive; an Ole Miss DPI at 1:59 puts LSU at the Ole Miss 10."},
            {"when": "Q4 1:49", "spot": "2nd & Goal · OM 5", "kind": "flag", "text": "False start on LSU (#44 Z. Grace) wipes out prime goal-line position, backing LSU up to the Ole Miss 10."},
            {"when": "Q4 0:58", "spot": "4th & Goal · OM 6", "kind": "to", "text": "Sam Leavitt’s game-tying pass into the end zone is broken up by K. Franklin and intercepted by J. Braxton for a touchback."},
        ],
    },
    401856715: {
        "headline": "A strip-sack up 3, a conservative 4th-and-1 punt with 1:37 left, and an OT walk-off 2-pointer",
        "verdict": "LSU’s offense averaged +0.32 EPA/play (Sam Leavitt 25/34) and led 27–24 inside the final five minutes — surviving a strip-sack when Kentucky missed its second straight field goal — before a punt on 4th & 1 and a 67-yard Kentucky drive sent it to overtime.",
        "tags": ["Strip-sack in final 5 min", "4th & 1 punt @ 1:37", "0 takeaways forced"],
        "moments": [
            {"when": "Q3 13:11", "spot": "1st & 10 · LSU 38", "kind": "to", "text": "First play of the second-half drive: Leavitt is intercepted by T. Bryant at the LSU 45 (returned to the LSU 36)."},
            {"when": "Q4 4:11", "spot": "2nd & 6 · LSU 28", "kind": "to", "also": ["Q4 4:57"], "text": "Leading 27–24 right after Kentucky misses a 42-yard FG, Leavitt is strip-sacked for −15 yards (J. Harkless); Kentucky recovers at the LSU 13."},
            {"when": "Q4 3:11", "spot": "4th & 5 · LSU 8", "kind": "good", "text": "LSU’s defense holds and Kentucky misses a 26-yard FG — LSU gets the ball back up 3 with 3:11 left."},
            {"when": "Q4 1:37", "spot": "4th & 1 · LSU 43", "kind": "coach", "text": "One yard practically ices the game. Instead of going for it (LSU went for it on 75% of its 4th & 1-or-2 chances all year), LSU punts 44 yards to the UK 13."},
            {"when": "Q4 0:12", "spot": "4th & 1 · LSU 14", "kind": "bad", "also": ["Q5 0:00"], "text": "Kentucky marches 67 yards in 1:25 and drills a 33-yard game-tying FG. In OT, LSU scores in 2 plays and kicks the XP; Kentucky answers and converts a walk-off 2-point run by K. Minchey (34–35)."},
        ],
    },
    401856740: {
        "headline": "0-for-4 on 4th down (−17.24 EPA), a delay-of-game punt disaster, and a 0–14 Q4 collapse",
        "verdict": "LSU trailed #5 Alabama only 13–17 entering the 4th quarter despite missing a 56-yard FG and turning it over on downs at the Alabama 9 in Q2. Then 4th-down failures, sacks, and special-teams chaos turned a 4-point game into an 18-point loss.",
        "tags": ["0-for-4 on 4th down (−17.24 EPA)", "4 sacks allowed", "0–14 Q4"],
        "moments": [
            {"when": "Q2 3:31", "spot": "4th & 4 · ALA 9", "kind": "coach", "text": "End of an 11-play, 66-yard drive: Leavitt’s pass into the end zone for T. Green is broken up — turnover on downs #1 (0 points)."},
            {"when": "Q4 12:48", "spot": "4th & 3 · ALA 36", "kind": "coach", "text": "Still down just 13–17: Leavitt throws incomplete short right to J. Harris — turnover on downs #2."},
            {"when": "Q4 10:05", "spot": "4th & 1 · LSU 16", "kind": "flag", "also": ["Q4 9:49", "Q4 9:44"], "text": "Punter G. Chadwick takes a delay of game, backing LSU to its own 11. The ensuing punt is returned 32 yards by R. Coleman-Williams to the LSU 25; Alabama scores on the very next play (5 seconds, 13–24)."},
            {"when": "Q4 8:00", "spot": "4th & 10 · LSU 25", "kind": "to", "also": ["Q4 6:27"], "text": "Down 11 with 8 minutes left, LSU goes for 4th & 10 from its own 25 — Leavitt is sacked for −7 yards at the LSU 18 (turnover on downs #3). Alabama scores 3 plays later (13–31)."},
            {"when": "Q4 3:48", "spot": "4th & 2 · ALA 7", "kind": "coach", "also": ["Q4 2:41"], "text": "After marching 68 yards, Leavitt completes a 0-yard pass short of the sticks (turnover on downs #4). LSU also muffs a punt at 2:41."},
        ],
    },
    401856885: {
        "headline": "Three empty trips inside the Texas 20, two Q4 holding flags erasing the clincher, and a TD with 0:03 left",
        "verdict": "The single most painful loss on the ledger. LSU led #4 Texas for 65% of the game, led 21–13 entering Q4, picked off Arch Manning three times, and beat Texas in turnover-regressed EPA/play (+0.15 vs −0.04) — yet lost by 1.",
        "tags": ["2 end-zone INTs + missed 38-yd FG", "11 penalties (93 yds)", "0–9 Q4 · TD at 0:03"],
        "moments": [
            {"when": "Q2 11:11", "spot": "2nd & 9 · UT 12", "kind": "to", "text": "End of an 11-play, 72-yard march: Leavitt is hurried and picked off in the end zone by J. McDonald (touchback) — empty red-zone trip #1."},
            {"when": "Q2 0:02", "spot": "4th & 6 · UT 20", "kind": "bad", "text": "After converting 4th & 1 to set up halftime points, S. Starzyk misses a 38-yard field goal as time expires — empty trip #2."},
            {"when": "Q3 12:09", "spot": "1st & 5 · UT 16", "kind": "to", "text": "LSU drives 59 yards in 5 plays to open the 2nd half — and Leavitt throws a second end-zone interception to J. McDonald (touchback). Empty trip #3."},
            {"when": "Q4 5:44", "spot": "1st & 10 · LSU 38", "kind": "flag", "also": ["Q4 10:34"], "text": "Still leading 21–16 after picking off Arch Manning a 3rd time and forcing a punt: holding on J. Seaton (−10 yds) puts LSU behind the chains."},
            {"when": "Q4 3:44", "spot": "3rd & 11 · LSU 37", "kind": "flag", "also": ["Q4 2:19"], "text": "Leavitt scrambles 12 yards to the LSU 49 for what would nearly ice the clock — WIPED OUT by a holding penalty on W. Davis (−10 yds). LSU punts 32 yards out of bounds on 4th & 22."},
            {"when": "Q4 0:03", "spot": "2nd & Goal · LSU 4", "kind": "bad", "also": ["Q4 1:05"], "text": "Texas drives 58 yards in 2:16 (surviving a 6-yard LSU sack at 1:05) and Arch Manning hits Raleek Brown for the game-winning 4-yard TD with 3 seconds left (21–22)."},
        ],
    },
    401856754: {
        "headline": "8 sacks, 13 TFLs, 16 penalties, 3 lost fumbles — and an illegal-snap strip-sack with 4:46 left",
        "verdict": "LSU’s defense held #6 Tennessee to −0.12 EPA/play, and LSU entered the 4th quarter tied 13–13 despite two early fumbles, a failed 4th down and six sacks allowed. Then the #1 Havoc defense in FBS added two more, the last a strip-sack with 4:46 left, in a 0–14 fourth quarter.",
        "tags": ["8 sacks / 13 TFLs allowed", "16 penalties (98 yds)", "3 lost fumbles · 0–14 Q4"],
        "moments": [
            {"when": "Q1 12:55", "spot": "1st & 10 · TENN 38", "kind": "to", "text": "Opening drive in Tennessee territory ends immediately on lost fumble #1 (recovered at TENN 41)."},
            {"when": "Q2 3:47", "spot": "1st & 10 · LSU 10", "kind": "to", "also": ["Q2 1:54"], "text": "D. Jones fumbles on 1st down (forced by J. Finch, recovered by A. Carter at the LSU 7) — LSU’s defense miraculously holds on 4th & Goal from the 2!"},
            {"when": "Q3 12:18", "spot": "4th & 2 · TENN 33", "kind": "coach", "text": "LSU goes for it in Tennessee territory and calls a short pass to D. Jones that loses 2 yards — turnover on downs #1."},
            {"when": "Q4 5:12", "spot": "1st & 10 · TENN 32", "kind": "flag", "text": "Down 13–20 and driving to tie the game: illegal snap on center B. Moore backs LSU up to 1st & 15 at the TENN 37 (one of 16 LSU penalties on the day)."},
            {"when": "Q4 4:46", "spot": "1st & 15 · TENN 37", "kind": "to", "also": ["Q4 4:04"], "text": "Very next snap: Leavitt takes a 10-yard strip-sack (E. Spillman, LSU’s 8th sack allowed and 3rd lost fumble). Forty-two seconds later, Tennessee rips off a 55-yard rushing TD (13–27)."},
            {"when": "Q4 2:38", "spot": "4th & 4 · TENN 24", "kind": "coach", "text": "Leavitt hurried into an incomplete pass on 4th down (0-for-2 on 4th down, −5.94 EPA), sealing a 0–14 Q4."},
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
    sig_lsu = next(t for t in sig_all if int(t["team_id"]) == LSU_ID)
    games_all = json.loads((JSON_OUT / "games.json").read_text())
    lsu_games = sorted([g for g in games_all if int(g["team_id"]) == LSU_ID], key=lambda g: g["date"])
    gids = {int(g["game_id"]) for g in lsu_games}
    win_gids = {int(g["game_id"]) for g in lsu_games if g["result"] == "W"}
    loss_gids = {int(g["game_id"]) for g in lsu_games if g["result"] == "L"}

    downs = pd.read_csv(DERIVED / "downs_by_game.csv")
    downs = downs[downs.game_id.isin(gids)]
    passing = pd.read_csv(DERIVED / "passing_by_game.csv")
    passing = passing[passing.game_id.isin(gids)]
    rushing = pd.read_csv(DERIVED / "rushing_by_game.csv")
    rushing = rushing[rushing.game_id.isin(gids)]
    tend = pd.read_csv(DERIVED / "tendencies_by_game.csv")
    tend = tend[tend.game_id.isin(gids)]

    # Build per-game forensic ledger
    game_rows = []
    tot_fgm = tot_fga = 0
    for g in lsu_games:
        gid = int(g["game_id"])
        b = json.loads((BOX / f"{gid % 2000}.json").read_text())[str(gid)]
        is_away = int(b["away"]["id"]) == LSU_ID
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

        sacks_allowed = sum_def(oname, ix_s)
        tfl_allowed = sum_def(oname, ix_t)
        sacks_made = sum_def(sname, ix_s)
        tfl_made = sum_def(sname, ix_t)

        lsu_to, opp_to = pi("Turnovers", si), pi("Turnovers", 1 - si)
        lsu_fum, opp_fum = pi("Fumbles lost", si), pi("Fumbles lost", 1 - si)
        lsu_int, opp_int = pi("Interceptions thrown", si), pi("Interceptions thrown", 1 - si)
        lsu_pen = tstats.get("Penalties-yards", ("0-0", "0-0"))[si]
        opp_pen = tstats.get("Penalties-yards", ("0-0", "0-0"))[1 - si]
        pen_n, pen_y = [int(x) for x in lsu_pen.split("-")] if "-" in lsu_pen else (0, 0)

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
        do = downs[(downs.game_id == gid) & (downs.off_id == LSU_ID)]
        dd = downs[(downs.game_id == gid) & (downs.def_id == LSU_ID)]
        off_epa = float((do.epa.sum() + 4.2 * lsu_fum + 2.5 * lsu_int) / max(do.plays.sum(), 1))
        def_epa = float((dd.epa.sum() + 4.2 * opp_fum + 2.5 * opp_int) / max(dd.plays.sum(), 1))

        # 4th down stats in this game
        d4 = do[do.down == 4]
        d4_att = int(d4.plays.sum())
        d4_conv = int(d4.succ.sum())
        d4_epa = round(float(d4.epa.sum()), 2)

        lsu_lines = [int(x) for x in b[sname]["lines"]]
        opp_lines = [int(x) for x in b[oname]["lines"]]
        q3_diff = sum(lsu_lines[:3]) - sum(opp_lines[:3]) if len(lsu_lines) >= 3 else 0
        q4_diff = lsu_lines[3] - opp_lines[3] if len(lsu_lines) >= 4 else 0

        opp_pm = pm_by_id.get(int(g["opp_id"]))
        row_out = {
            "game_id": gid,
            "week": int(g["week"]),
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
            "lsu_lines": lsu_lines,
            "opp_lines": opp_lines,
            "q3_diff": q3_diff,
            "q4_diff": q4_diff,
            "off_epa": round(off_epa, 2),
            "def_epa": round(def_epa, 2),
            "sacks_allowed": int(round(sacks_allowed)),
            "tfl_allowed": int(round(tfl_allowed)),
            "sacks_made": int(round(sacks_made)),
            "tfl_made": int(round(tfl_made)),
            "lsu_to": lsu_to,
            "opp_to": opp_to,
            "lsu_fum": lsu_fum,
            "opp_fum": opp_fum,
            "lsu_int": lsu_int,
            "opp_int": opp_int,
            "fg_m": fg_m,
            "fg_a": fg_a,
            "pen_str": lsu_pen,
            "opp_pen_str": opp_pen,
            "pen_n": pen_n,
            "pen_y": pen_y,
            "d4_att": d4_att,
            "d4_conv": d4_conv,
            "d4_epa": d4_epa,
        }
        if gid in LOSS_DOSSIERS:
            row_out["dossier"] = LOSS_DOSSIERS[gid]
        game_rows.append(row_out)

    # The typed dossiers must agree with the play-by-play, or nothing is written (see dossier_check.py).
    dossier_check.check(SEASON, LSU_ID, "LSU", "LSU", game_rows)
    dossier_check.publish(SEASON, LSU_ID, game_rows)

    # Wins vs Losses split summary
    def split_block(id_set):
        gr = [r for r in game_rows if r["game_id"] in id_set]
        n = len(gr)
        do = downs[(downs.game_id.isin(id_set)) & (downs.off_id == LSU_ID)]
        dd = downs[(downs.game_id.isin(id_set)) & (downs.def_id == LSU_ID)]
        ro = rushing[(rushing.game_id.isin(id_set)) & (rushing.off_id == LSU_ID)]
        po = passing[(passing.game_id.isin(id_set)) & (passing.off_id == LSU_ID) & (passing.bin >= 0)]
        to_n = tend[(tend.game_id.isin(id_set)) & (tend.off_id == LSU_ID) & (tend.neutral == 1)]
        run_d = do[do.is_pass == 0]
        pass_d = do[do.is_pass == 1]
        d3 = do[do.down == 3]
        d4 = do[do.down == 4]
        return {
            "games": n,
            "avg_margin": round(sum(r["margin"] for r in gr) / n, 1),
            "avg_q4_diff": round(sum(r["q4_diff"] for r in gr) / n, 1),
            "run_succ": round(float(run_d.succ.sum() / run_d.plays.sum()), 4),
            "run_epa": round(float(run_d.epa.sum() / run_d.plays.sum()), 3),
            "stuff_pct": round(float(ro.stuff.sum() / ro.att.sum()), 4),
            "line_ypc": round(float(ro.line_yds.sum() / ro.att.sum()), 2),
            "expl_run_pct": round(float(ro.expl.sum() / ro.att.sum()), 4),
            "pass_succ": round(float(pass_d.succ.sum() / pass_d.plays.sum()), 4),
            "pass_epa": round(float(pass_d.epa.sum() / pass_d.plays.sum()), 3),
            "deep_share": round(float(po[po.bin.isin([6, 7])].att.sum() / po.att.sum()), 4),
            "deep_att": int(po[po.bin.isin([6, 7])].att.sum()),
            "los_att": int(po[po.bin.isin([0, 1])].att.sum()),
            "los_epa": round(float(po[po.bin.isin([0, 1])].epa.sum() / max(po[po.bin.isin([0, 1])].att.sum(), 1)), 2),
            "sacks_allowed_pg": round(sum(r["sacks_allowed"] for r in gr) / n, 1),
            "tfl_allowed_pg": round(sum(r["tfl_allowed"] for r in gr) / n, 1),
            "sacks_made_pg": round(sum(r["sacks_made"] for r in gr) / n, 1),
            "tfl_made_pg": round(sum(r["tfl_made"] for r in gr) / n, 1),
            "d3_conv": round(float(d3.succ.sum() / d3.plays.sum()), 4),
            "d4_conv_str": f"{int(d4.succ.sum())}/{int(d4.plays.sum())}",
            "d4_epa": round(float(d4.epa.sum()), 2),
            "to_margin": sum(r["opp_to"] - r["lsu_to"] for r in gr),
            "lsu_to_tot": sum(r["lsu_to"] for r in gr),
            "pen_y_pg": round(sum(r["pen_y"] for r in gr) / n, 1),
            "pen_n_pg": round(sum(r["pen_n"] for r in gr) / n, 1),
            "fg_str": f"{sum(r['fg_m'] for r in gr)}/{sum(r['fg_a'] for r in gr)}",
            "def_epa": round(float(dd.epa.sum() / dd.plays.sum()), 3),
            "neut_pass_pct": round(float(to_n.passes.sum() / to_n.plays.sum()), 4),
        }

    # Passing depth breakdown (wins vs losses)
    depth_rows = []
    for key, label, bins in DEPTH_BINS:
        pw = passing[(passing.game_id.isin(win_gids)) & (passing.off_id == LSU_ID) & (passing.bin.isin(bins))]
        pl = passing[(passing.game_id.isin(loss_gids)) & (passing.off_id == LSU_ID) & (passing.bin.isin(bins))]
        aw, cw, ew, iw = int(pw.att.sum()), int(pw.cmp.sum()), float(pw.epa.sum()), int(pw.ints.sum())
        al, cl, el, il = int(pl.att.sum()), int(pl.cmp.sum()), float(pl.epa.sum()), int(pl.ints.sum())
        tot_w = int(passing[(passing.game_id.isin(win_gids)) & (passing.off_id == LSU_ID) & (passing.bin >= 0)].att.sum())
        tot_l = int(passing[(passing.game_id.isin(loss_gids)) & (passing.off_id == LSU_ID) & (passing.bin >= 0)].att.sum())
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

    # Coaching & play-calling audit vs FBS
    audit_spec = [
        ("d1_pass_rate", "1st & 10 neutral pass rate", "pct", "Aggressive early-down passing (#18 in FBS) — NOT a stubborn run-run-pass staff."),
        ("first_down_leak", "1st-down play-calling leak", "pct", "Better than FBS median — play selection on 1st down was mostly sound."),
        ("short_pass_tax", "3rd/4th & 1–2 pass tax", "pct", "Slightly better than FBS median — didn’t over-throw on short yardage."),
        ("d4_short_go_pct", "4th & 1–2 Go rate", "pct", "Above FBS median overall — yet punted on 4th & 1 at Kentucky with 1:37 left and went 0-for-6 on 4th down vs Bama/Tennessee."),
        ("deep_share", "Deep throw share (20+ air yds)", "pct", "Glaring scheme flaw (#127 of 138): almost zero vertical threat when SEC fronts loaded up on the run & screens."),
        ("d3_conv_pct", "3rd-down conversion rate", "pct", "Top-15 nationally (#13) — moving the chains wasn’t the issue; finishing red-zone & 4th-down drives was."),
    ]
    coaching_audit = []
    for col, label, fmt, note in audit_spec:
        val = float(sig_lsu[col])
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

    pm_lsu = pm_by_id[LSU_ID]
    eye_lsu = eye_by_id[LSU_ID]
    nov_losses = [r for r in game_rows if r["game_id"] in {401856740, 401856885, 401856754}]

    payload = {
        "season": SEASON,
        "games_through": meta["games_through"],
        "built_at_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "team_id": LSU_ID,
        "summary": {
            "record": "7-5",
            "wins": 7,
            "losses": 5,
            "power_rank": pm_lsu["power_rank"],
            "power_rating": pm_lsu["power_rating"],
            "off_rank": pm_lsu["off_rank"],
            "def_rank": pm_lsu["def_rank"],
            "eye_rank": eye_lsu["eye_rank"],
            "eye_grade": eye_lsu["eye_grade"],
            "havoc_rank": eye_lsu["havoc_rank"],
            "clutch_rank": eye_lsu["clutch_rank"],
            "fpi_rank": pm_lsu["fpi_rank"],
            "sor_rank": sig_lsu["sor_rank"],
            "played_like": round(float(sig_lsu["played_like"]), 2),
            "luck": round(float(sig_lsu["luck"]), 2),
            "active_qb": pm_lsu["active_qb"],
            "one_score": f"{eye_lsu['os_w']}-{eye_lsu['os_l']}",
            "close_q4": f"{eye_lsu['cq4_w']}-{eye_lsu['cq4_l']}",
            "close_q4_margin": eye_lsu["cq4_m"],
            "fg_str": f"{tot_fgm}/{tot_fga}",
            "fg_pct": round(tot_fgm / max(tot_fga, 1), 4),
            "nov_q1_q3_for": sum(sum(r["lsu_lines"][:3]) for r in nov_losses),
            "nov_q1_q3_against": sum(sum(r["opp_lines"][:3]) for r in nov_losses),
            "nov_q4_for": sum(r["lsu_lines"][3] for r in nov_losses),
            "nov_q4_against": sum(r["opp_lines"][3] for r in nov_losses),
            "avg_win_margin": round(sum(r["margin"] for r in game_rows if r["result"] == "W") / 7, 1),
            "avg_loss_margin": round(sum(r["margin"] for r in game_rows if r["result"] == "L") / 5, 1),
        },
        "splits": {
            "wins": split_block(win_gids),
            "losses": split_block(loss_gids),
        },
        "depth": depth_rows,
        "coaching_audit": coaching_audit,
        "games": game_rows,
    }
    (JSON_OUT / "lsu_postmortem.json").write_text(json.dumps(payload, separators=(",", ":"), allow_nan=False))
    print(f"lsu_postmortem.json written ({len(game_rows)} games, Nov Q1-Q3 {payload['summary']['nov_q1_q3_for']}-{payload['summary']['nov_q1_q3_against']}, Nov Q4 {payload['summary']['nov_q4_for']}-{payload['summary']['nov_q4_against']}).")


if __name__ == "__main__":
    main()
