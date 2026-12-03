#!/usr/bin/env python3
"""Pages for the featured FCS teams, built from ESPN's game data.

    python pipeline/fcs_fetch.py    # first: download the games (data/raw/fcs/, git-ignored)
    python pipeline/fcs_team.py     # after build.py: writes data/json/fcs_<team_id>.json and data/json/fcs_index.json

The site covers the FBS, and the feeds it is built from hold only FBS games. data/manual/fcs_teams.json names the FCS
teams that get a page anyway and carries the hand-entered facts about them (coach, program, why they are here).

What is computed, for the current season, from ESPN's box scores and play-by-play of every game the team played:
- Record, results, and per-game box numbers for the team and its opponents.
- Player totals, summed from the box scores.
- Run/pass tendencies and success by down and distance, with the same definitions and the same code as the FBS
  tables (tendencies._row and downs._row). The plays are classified here from ESPN's play type and the stat crew's
  text, because the FBS feed's ready-made flags do not exist for these games. There is no EPA: cfbfastR computes
  it only for the games in its feed.
- Its rank in each week's FCS Coaches Poll, the only FCS poll in ESPN's data.

Checks, kept in the output under "checks": the team's one game against an FBS opponent is also in the FBS feed, so
the play counts made here are compared with the site's own caches for that game; pass attempts, rushing attempts
and third downs are compared with every game's box score; season records are compared with the hand-entered ones.
"""
import json
import re
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from downs import _row as downs_row  # noqa: E402
from tendencies import GROUPS, NEUTRAL_HALF_END_SECONDS, NEUTRAL_MAX_MARGIN  # noqa: E402
from tendencies import _row as tendency_row  # noqa: E402
from tendencies import dist_bin  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
MANUAL = ROOT / "data" / "manual" / "fcs_teams.json"
RAW = ROOT / "data" / "raw" / "fcs"
JSON = ROOT / "data" / "json"
DERIVED = ROOT / "data" / "derived"
SEASON = 2026
POLL = "fcs"                       # the feed's type for the FCS Coaches Poll

# the first thing the stat crew's text says happened (as in tendencies.py)
FIRST_ACTION = re.compile(r"#\d+ ?\S[^#]{0,30}? (rush|pass|sacked|punt) ")
RUN_TYPES = {"Rush", "Rushing Touchdown"}
PASS_TYPES = {"Pass Reception", "Pass Completion", "Pass Incompletion", "Passing Touchdown", "Sack", "Interception",
              "Pass Interception Return", "Interception Return Touchdown", "Pass"}
COMPLETED_TYPES = {"Pass Reception", "Pass Completion", "Passing Touchdown"}
SAID = {"rush": "run", "pass": "pass", "sacked": "pass", "punt": "punt"}


def load(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def seconds(clock):
    m, _, s = (clock or "0:00").partition(":")
    return int(m or 0) * 60 + int(s or 0)


# ---------------------------------------------------------------------------------------------- schedule

def schedule(folder, team_id, season):
    """The team's games of one season, in date order, from both season types."""
    events = {}
    for kind in (2, 3):
        path = folder / f"schedule_{season}_{kind}.json"
        if path.exists():
            events.update({e["id"]: e for e in load(path).get("events", [])})
    rows = []
    for e in sorted(events.values(), key=lambda e: e["date"]):
        comp = e["competitions"][0]
        me = next(c for c in comp["competitors"] if int(c["team"]["id"]) == team_id)
        opp = next(c for c in comp["competitors"] if int(c["team"]["id"]) != team_id)
        done = bool(comp["status"]["type"].get("completed"))
        site = "Neutral" if comp.get("neutralSite") else ("Home" if me["homeAway"] == "home" else "Away")
        pf, pa = (int(float(me["score"]["value"])), int(float(opp["score"]["value"]))) if done else (None, None)
        rows.append({
            "game_id": int(e["id"]), "date": e["date"][:10], "kickoff_utc": e["date"], "opp_id": int(opp["team"]["id"]),
            "opp": opp["team"]["location"], "site": site, "done": done, "pf": pf, "pa": pa,
            "result": None if not done else ("W" if pf > pa else "L"),
            "note": (comp.get("notes") or [{}])[0].get("headline"), "venue": (comp.get("venue") or {}).get("fullName"),
        })
    return rows


# ---------------------------------------------------------------------------------------------- box scores

def _pair(text, sep):
    a, _, b = text.partition(sep)
    return int(a or 0), int(b or 0)


def team_box(summary):
    """{team id: box numbers} for the two teams of a game."""
    out = {}
    players = {int(p["team"]["id"]): {c["name"]: c for c in p.get("statistics", [])} for p in summary["boxscore"].get("players", [])}
    for t in summary["boxscore"]["teams"]:
        s = {x["name"]: x.get("displayValue") for x in t.get("statistics", [])}
        cmp_, att = _pair(s["completionAttempts"], "/")
        d3c, d3a = _pair(s["thirdDownEff"], "-")
        d4c, d4a = _pair(s["fourthDownEff"], "-")
        pen, pen_yds = _pair(s["totalPenaltiesYards"], "-")
        out[int(t["team"]["id"])] = {
            "first_downs": int(s["firstDowns"]), "yards": int(s["totalYards"]),
            "rush_att": int(s["rushingAttempts"]), "rush_yds": int(s["rushingYards"]),
            "pass_cmp": cmp_, "pass_att": att, "pass_yds": int(s["netPassingYards"]),
            "d3_conv": d3c, "d3_att": d3a, "d4_conv": d4c, "d4_att": d4a,
            "turnovers": int(s["turnovers"]), "fumbles_lost": int(s["fumblesLost"]), "ints_thrown": int(s["interceptions"]),
            "penalties": pen, "penalty_yds": pen_yds, "top_seconds": seconds(s["possessionTime"]),
        }
    for tid, cats in players.items():
        d = cats.get("defensive")
        made = 0.0
        if d:
            i = d["labels"].index("SACKS")
            made = sum(float(a["stats"][i] or 0) for a in d.get("athletes", []))
        out[tid]["sacks_made"] = made
    return out


def player_lines(summary, team_id):
    """[(category, athlete id, name, {label: text})] for one team in one game."""
    rows = []
    for p in summary["boxscore"].get("players", []):
        if int(p["team"]["id"]) != team_id:
            continue
        for cat in p.get("statistics", []):
            for a in cat.get("athletes", []):
                rows.append((cat["name"], int(a["athlete"]["id"]), a["athlete"]["displayName"], dict(zip(cat["labels"], a["stats"]))))
    return rows


def _num(text):
    try:
        return float(text)
    except (TypeError, ValueError):
        return 0.0


def player_totals(lines_by_game):
    """Season totals by category from the per-game box lines."""
    total = {}
    for lines in lines_by_game:
        seen = set()
        for cat, pid, name, st in lines:
            row = total.setdefault((cat, pid), {"id": pid, "name": name, "g": 0})
            if (cat, pid) not in seen:
                row["g"] += 1
                seen.add((cat, pid))
            for label, text in st.items():
                if "/" in str(text):                        # "12/22" completions/attempts, "2/3" field goals
                    a, b = _pair(str(text), "/")
                    row[f"{label}_made"] = row.get(f"{label}_made", 0) + a
                    row[f"{label}_att"] = row.get(f"{label}_att", 0) + b
                elif label == "LONG":
                    row[label] = max(row.get(label, 0), _num(text))
                elif label not in ("AVG", "PCT"):
                    row[label] = row.get(label, 0) + _num(text)
    by_cat = {}
    for (cat, _), row in total.items():
        by_cat.setdefault(cat, []).append(row)
    r1 = lambda x: round(float(x), 1)  # noqa: E731
    i = int
    out = {}
    out["passing"] = [
        {"id": r["id"], "name": r["name"], "g": r["g"], "cmp": i(r.get("C/ATT_made", 0)), "att": i(r.get("C/ATT_att", 0)), "yds": i(r.get("YDS", 0)),
         "td": i(r.get("TD", 0)), "int": i(r.get("INT", 0))}
        for r in sorted(by_cat.get("passing", []), key=lambda r: -r.get("C/ATT_att", 0)) if r.get("C/ATT_att", 0) >= 5]
    out["rushing"] = [
        {"id": r["id"], "name": r["name"], "g": r["g"], "car": i(r.get("CAR", 0)), "yds": i(r.get("YDS", 0)), "td": i(r.get("TD", 0)), "long": i(r.get("LONG", 0))}
        for r in sorted(by_cat.get("rushing", []), key=lambda r: -r.get("YDS", 0))[:7]]
    out["receiving"] = [
        {"id": r["id"], "name": r["name"], "g": r["g"], "rec": i(r.get("REC", 0)), "yds": i(r.get("YDS", 0)), "td": i(r.get("TD", 0)), "long": i(r.get("LONG", 0))}
        for r in sorted(by_cat.get("receiving", []), key=lambda r: -r.get("YDS", 0))[:8]]
    picks = {r["id"]: i(r.get("INT", 0)) for r in by_cat.get("interceptions", [])}
    out["defense"] = [
        {"id": r["id"], "name": r["name"], "g": r["g"], "tackles": i(r.get("TOT", 0)), "solo": i(r.get("SOLO", 0)), "tfl": r1(r.get("TFL", 0)), "sacks": r1(r.get("SACKS", 0)),
         "pd": i(r.get("PD", 0)), "int": picks.get(r["id"], 0)}
        for r in sorted(by_cat.get("defensive", []), key=lambda r: -r.get("TOT", 0))[:10]]
    out["kicking"] = [
        {"id": r["id"], "name": r["name"], "g": r["g"], "fg": i(r.get("FG_made", 0)), "fga": i(r.get("FG_att", 0)), "long": i(r.get("LONG", 0)),
         "xp": i(r.get("XP_made", 0)), "xpa": i(r.get("XP_att", 0)), "pts": i(r.get("PTS", 0))}
        for r in sorted(by_cat.get("kicking", []), key=lambda r: -r.get("PTS", 0)) if r.get("FG_att", 0) + r.get("XP_att", 0) > 0]
    return out


# ---------------------------------------------------------------------------------------------- plays

ACTOR = re.compile(r"#\d+ ?\S+")


def replaced_plays(plays):
    """Ids of entries ESPN later corrected and left in place.

    When a stat crew fixes a play, ESPN's data keeps the old entry beside the new one. The old one starts "0 yards
    from the end zone", which no snap can, and the new one sits within two places of it: same quarter, offense, down
    and distance, same player doing the same thing. Without this the Louisiana game counts four passes twice. An
    entry with the impossible start but no such twin is kept: it is a real play with a bad yard line.
    """
    def key(pl):
        st = pl.get("start") or {}
        part = (pl.get("text") or "").split("PENALTY")[0]
        actor, action = ACTOR.search(part), FIRST_ACTION.search(part)
        return ((pl.get("period") or {}).get("number"), (st.get("team") or {}).get("id"), st.get("down"), st.get("distance"),
                actor.group(0) if actor else None, action.group(1) if action else None)

    out = set()
    for i, pl in enumerate(plays):
        st = pl.get("start") or {}
        if not (1 <= (st.get("down") or 0) <= 4) or (st.get("yardsToEndzone") or 0) != 0 or key(pl)[4] is None:
            continue
        seq = int(pl.get("sequenceNumber") or 0)
        for other in plays:
            if other is not pl and ((other.get("start") or {}).get("yardsToEndzone") or 0) > 0 and key(other) == key(pl) \
                    and abs(int(other.get("sequenceNumber") or 0) - seq) <= 2:
                out.add(pl.get("id"))
                break
    return out


def plays_of(summary):
    """Every snap on downs 1-4 that was a run, a pass play, a punt or a field goal try, one dict each.

    kind: 'run', 'pass', 'punt' or 'fg'. wiped: the play was wiped out by a penalty (it still shows what was called).
    Kneel-downs, spikes and snaps charged to the team are left out, as in the FBS tables. margin is the offense's
    lead at the snap.
    """
    comp = summary["header"]["competitions"][0]
    game_id = int(summary["header"]["id"])
    home_id = int(next(c for c in comp["competitors"] if c["homeAway"] == "home")["team"]["id"])
    away_id = int(next(c for c in comp["competitors"] if c["homeAway"] == "away")["team"]["id"])
    rows, skipped = [], []
    home_pts = away_pts = 0
    everything = [pl for drive in summary.get("drives", {}).get("previous", []) for pl in drive.get("plays", [])]
    replaced = replaced_plays(everything)
    for drive in summary.get("drives", {}).get("previous", []):
        for pl in drive.get("plays", []):
            before = (home_pts, away_pts)
            home_pts, away_pts = pl.get("homeScore", home_pts), pl.get("awayScore", away_pts)
            if pl.get("id") in replaced:
                continue
            start = pl.get("start") or {}
            down, dist = start.get("down") or 0, start.get("distance") or 0
            kind_text = (pl.get("type") or {}).get("text") or ""
            text = pl.get("text") or ""
            if not (1 <= down <= 4) or dist <= 0 or not start.get("team"):
                continue
            part = text.split("PENALTY")[0]
            m = FIRST_ACTION.search(part)
            said = m.group(1) if m else None
            low = part.lower()
            wiped = kind_text == "Penalty"
            if wiped:
                kind = SAID.get(said) or ("fg" if "field goal attempt" in low else None)
            elif "Punt" in kind_text:
                kind = "punt"
            elif "Field Goal" in kind_text:
                kind = "fg"
            elif kind_text in RUN_TYPES:
                kind = "run"
            elif kind_text in PASS_TYPES:
                kind = "pass"
            elif kind_text.startswith("Fumble") or "Safety" in kind_text:
                kind = SAID.get(said)
                if kind is None and said is None and ("rush" in low or "pass" in low or "sack" in low):
                    skipped.append(text[:80])
            else:
                kind = None
            if kind == "punt" and said not in (None, "punt"):       # a fake: the text says what was run
                kind = SAID[said]
            if kind == "run" and ("kneel" in low or (said is None and "#" not in part and kind_text == "Rush")):
                continue                                             # a kneel-down, or a snap charged to the team
            if kind == "pass" and "spike" in low:
                continue
            if kind is None:
                continue
            off = int(start["team"]["id"])
            sack = kind == "pass" and (kind_text == "Sack" or said == "sacked")
            completed = kind == "pass" and not sack and (kind_text in COMPLETED_TYPES or "pass complete" in low)
            gain = float(pl.get("statYardage") or 0) if (kind == "run" or sack or completed) else 0.0
            td = kind_text in ("Rushing Touchdown", "Passing Touchdown")
            needed = 0.5 * dist if down == 1 else 0.7 * dist if down == 2 else dist
            quarter = (pl.get("period") or {}).get("number") or 0
            clock = seconds((pl.get("clock") or {}).get("displayValue"))
            margin = (before[0] - before[1]) * (1 if off == home_id else -1)
            called = kind in ("run", "pass")
            rows.append({
                "game_id": game_id, "off_id": off, "def_id": away_id if off == home_id else home_id, "home": int(off == home_id),
                "quarter": quarter, "margin": margin,
                "neutral": int(quarter <= 3 and abs(margin) <= NEUTRAL_MAX_MARGIN and not (quarter == 2 and clock <= NEUTRAL_HALF_END_SECONDS)),
                "down": int(down), "to_go": int(dist), "kind": kind, "wiped": int(wiped), "sack": int(sack), "completed": int(completed),
                "gain": gain, "td": int(td and not wiped), "succ": int(called and not wiped and (gain >= needed or td)),
                "gun": (int("Shotgun" in part) if called and "#" in part else -1),
            })
    return rows, skipped


def tendency_sums(p):
    """The plays as tendencies.py caches them: called plays, passes, punts and field goal tries per situation."""
    d = p.assign(dist=dist_bin(p.to_go), plays=p.kind.isin(["run", "pass"]).astype(int), passes=(p.kind == "pass").astype(int),
                 punts=((p.down == 4) & (p.kind == "punt")).astype(int), fgs=((p.down == 4) & (p.kind == "fg")).astype(int))
    d = d[(d.plays == 1) | (d.punts == 1) | (d.fgs == 1)]
    return d.groupby(["game_id", "off_id", "def_id", "home", "neutral", "down", "dist", "gun"], as_index=False)[["plays", "passes", "punts", "fgs"]].sum()


def downs_sums(p):
    """The plays as downs.py caches them: runs and pass plays that stood, with their successes (no EPA here)."""
    d = p[p.kind.isin(["run", "pass"]) & (p.wiped == 0)]
    d = d.assign(dist=dist_bin(d.to_go), is_pass=(d.kind == "pass").astype(int), plays=1, epa=0.0)
    return d.groupby(["game_id", "off_id", "def_id", "down", "dist", "is_pass"], as_index=False)[["plays", "succ", "epa"]].sum()


def league_rates():
    """FBS pass rate by (down, distance bin), in neutral situations and on all snaps, from the site's own cache."""
    fbs = {t["team_id"] for t in load(JSON / "team_summary.json")}
    c = pd.read_csv(DERIVED / "tendencies_by_game.csv")
    c = c[c.off_id.isin(fbs)]
    out = {}
    for key, rows in (("neutral", c[c.neutral == 1]), ("all", c)):
        g = rows.groupby(["down", "dist"])[["plays", "passes"]].sum()
        out[key] = (g.passes / g.plays.where(g.plays > 0)).to_dict()
    return out


def extras(p):
    """Rates the box score does not give, from the plays that stood."""
    d = p[p.kind.isin(["run", "pass"]) & (p.wiped == 0)]
    runs, passes = d[d.kind == "run"], d[d.kind == "pass"]
    att = passes[passes.sack == 0]
    share = lambda n, of: round(float(n) / float(of), 4) if of else None  # noqa: E731
    return {
        "runs": int(len(runs)), "run_10_pct": share((runs.gain >= 10).sum(), len(runs)), "run_stuff_pct": share((runs.gain <= 0).sum(), len(runs)),
        "pass_plays": int(len(passes)), "sack_pct": share(passes.sack.sum(), len(passes)),
        "pass_20_pct": share(((att.completed == 1) & (att.gain >= 20)).sum(), len(att)),
        "plays_20": int((d.gain >= 20).sum()), "plays_20_pct": share((d.gain >= 20).sum(), len(d)),
    }


ENDED_BY_THE_CLOCK = {"END OF HALF", "END OF GAME"}
GIVEAWAYS = {"INT", "FUMBLE", "INT TD", "FUMBLE RETURN TD"}


def drive_summary(drives):
    """How one side's drives ended. drives: ESPN's drive entries. Drives the clock ended are left out."""
    d = [x for x in drives if (x.get("result") or "").upper() not in ENDED_BY_THE_CLOCK]
    n = len(d)
    count = lambda results: sum((x.get("result") or "").upper() in results for x in d)  # noqa: E731
    share = lambda k: round(k / n, 4) if n else None  # noqa: E731
    td, fg = count({"TD"}), count({"FG"})
    quick = sum((x.get("result") or "").upper() == "PUNT" and (x.get("offensivePlays") or 0) <= 3 for x in d)
    return {"drives": n, "td": td, "fg": fg, "td_pct": share(td), "score_pct": share(td + fg), "punt_pct": share(count({"PUNT"})),
            "giveaway_pct": share(count(GIVEAWAYS)), "downs": count({"DOWNS"}), "missed_fg": count({"MISSED FG"}),
            "three_and_out_pct": share(quick), "yards_per_drive": round(sum(x.get("yards") or 0 for x in d) / n, 1) if n else None}


def clean(row):
    """A stat row without its EPA columns, which are empty here."""
    return {k: v for k, v in row.items() if "epa" not in k and k != "pass_oe"} | ({"pass_oe": row["pass_oe"]} if "pass_oe" in row else {})


# ---------------------------------------------------------------------------------------------- one team

def poll_trail(folder, team_id):
    """[{week, label, released, rank}] for every FCS Coaches Poll of the season so far (rank None when unranked)."""
    seen, out = set(), []
    for path in sorted(folder.glob("rankings_2_*.json"), key=lambda p: int(p.stem.split("_")[-1])):
        poll = next((r for r in load(path).get("rankings", []) if (r.get("type") or "").lower() == POLL), None)
        if poll is None or poll.get("date") in seen:
            continue
        seen.add(poll.get("date"))
        rank = next((int(x["current"]) for x in poll.get("ranks", []) if int(x["team"]["id"]) == team_id), None)
        week = int(poll["occurrence"]["value"])
        out.append({"week": week, "label": "Preseason" if week == 1 else f"Week {week}", "released": (poll.get("date") or "")[:10], "rank": rank})
    return out


def build_team(team, fbs_names, rates):
    tid = team["team_id"]
    folder = RAW / str(tid)
    assert folder.exists(), f"no downloads for {team['team']}: run pipeline/fcs_fetch.py first"
    info = load(folder / "team.json")["team"]

    # ---- seasons under the listed years, checked against the hand-entered records
    seasons = []
    for season in team["seasons"]:
        games = [g for g in schedule(folder, tid, season) if g["done"]]
        w, l = sum(g["result"] == "W" for g in games), sum(g["result"] == "L" for g in games)
        note = team.get("season_notes", {}).get(str(season), {})
        if "w" in note:
            assert (note["w"], note["l"]) == (w, l), f"{team['team']} {season}: {w}-{l} in ESPN's results, {note['w']}-{note['l']} entered by hand"
        close = [g for g in games if abs(g["pf"] - g["pa"]) <= 8]
        rec = lambda rows: f"{sum(g['result'] == 'W' for g in rows)}-{sum(g['result'] == 'L' for g in rows)}"  # noqa: E731
        seasons.append({"season": season, "w": w, "l": l, "games": len(games), "pf": sum(g["pf"] for g in games), "pa": sum(g["pa"] for g in games),
                        "one_score": rec(close), "home": rec([g for g in games if g["site"] == "Home"]), "away": rec([g for g in games if g["site"] != "Home"]),
                        "conf": note.get("conf"), "finish": note.get("finish"), "note": note.get("note"),
                        "vs_fbs": [f"{g['result']} {g['pf']}-{g['pa']} {'at' if g['site'] == 'Away' else 'vs'} {g['opp']}" for g in games if g["opp_id"] in fbs_names]})

    # ---- this season's games
    sched = schedule(folder, tid, SEASON)
    games, lines_by_game, play_rows, skipped = [], [], [], []
    my_drives, their_drives = [], []
    quarters = {"for": [0] * 5, "against": [0] * 5}          # points in quarters 1-4 and overtime
    conf_w = conf_l = 0
    for g in sched:
        row = {k: g[k] for k in ("game_id", "date", "opp_id", "opp", "site", "result", "pf", "pa", "note")}
        row["opp_is_fbs"] = g["opp_id"] in fbs_names
        row["espn"] = f"https://www.espn.com/college-football/game/_/gameId/{g['game_id']}"
        if g["done"]:
            summary = load(folder / f"summary_{g['game_id']}.json")
            comp = summary["header"]["competitions"][0]
            row["conf_game"] = bool(comp.get("conferenceCompetition"))
            conf_w += row["conf_game"] and g["result"] == "W"
            conf_l += row["conf_game"] and g["result"] == "L"
            box = team_box(summary)
            row["box"], row["opp_box"] = box[tid], box[g["opp_id"]]
            lines_by_game.append(player_lines(summary, tid))
            rows, skip = plays_of(summary)
            play_rows += rows
            skipped += skip
            for drive in summary.get("drives", {}).get("previous", []):
                (my_drives if int(drive["team"]["id"]) == tid else their_drives).append(drive)
            for c in comp["competitors"]:
                key = "for" if int(c["team"]["id"]) == tid else "against"
                for i, q in enumerate(c.get("linescores", [])):
                    quarters[key][min(i, 4)] += int(float(q.get("displayValue") or 0))
        else:
            row["venue"] = g["venue"]
            row["kickoff_utc"] = g["kickoff_utc"]
        games.append(row)
    done = [g for g in games if g["result"]]
    plays = pd.DataFrame(play_rows)

    # ---- box totals, for the team and for its opponents
    def side(key):
        t = pd.DataFrame([g[key] for g in done]).sum()
        n = len(done)
        plays_n = t.rush_att + t.pass_att
        return {
            "games": n, "points": int(sum(g["pf" if key == "box" else "pa"] for g in done)),
            **{k: (float(v) if k == "sacks_made" else int(v)) for k, v in t.items()},
            "plays": int(plays_n), "yards_per_play": round(float(t.yards / plays_n), 2),
            "rush_ypc": round(float(t.rush_yds / t.rush_att), 2), "pass_ypa": round(float(t.pass_yds / t.pass_att), 2),
            "pass_cmp_pct": round(float(t.pass_cmp / t.pass_att), 4), "d3_pct": round(float(t.d3_conv / t.d3_att), 4),
            "d4_pct": round(float(t.d4_conv / t.d4_att), 4) if t.d4_att else None,
            "rush_share": round(float(t.rush_att / plays_n), 4),
        }
    offense, defense = side("box"), side("opp_box")
    offense["sacks_allowed"], defense["sacks_allowed"] = defense.pop("sacks_made"), offense.pop("sacks_made")

    # ---- tendencies and success, with the FBS tables' own code
    tend, downs = tendency_sums(plays), downs_sums(plays)
    mine_t, theirs_t = tend[tend.off_id == tid], tend[tend.def_id == tid]
    tendencies = {
        key: {"offense": clean(tendency_row(mine_t if key == "all" else mine_t[mine_t.neutral == 1], rates[key])),
              "opponents": clean(tendency_row(theirs_t if key == "all" else theirs_t[theirs_t.neutral == 1], rates[key]))}
        for key in ("neutral", "all")}
    success = {"offense": clean(downs_row(downs[downs.off_id == tid])), "opponents": clean(downs_row(downs[downs.def_id == tid]))}
    more = {"offense": extras(plays[plays.off_id == tid]), "opponents": extras(plays[plays.def_id == tid])}
    drives = {"offense": drive_summary(my_drives), "opponents": drive_summary(their_drives)}
    assert sum(quarters["for"]) == offense["points"] and sum(quarters["against"]) == defense["points"], "quarter scores do not add up to the finals"

    # ---- checks
    checks = {"games_with_plays": int(plays.game_id.nunique()), "plays_read": int(len(plays)), "plays_not_classified": skipped}
    stood = plays[(plays.wiped == 0)]
    diffs = []
    for g in done:
        for who, box in ((tid, g["box"]), (g["opp_id"], g["opp_box"])):
            x = stood[(stood.game_id == g["game_id"]) & (stood.off_id == who)]
            att = int(((x.kind == "pass") & (x.sack == 0)).sum())
            third = x[(x.down == 3) & x.kind.isin(["run", "pass"])]
            diffs.append({"game_id": g["game_id"], "team_id": who, "pass_att": att - box["pass_att"],
                          "third_downs": int(len(third)) - box["d3_att"], "third_conv": int(third.succ.sum()) - box["d3_conv"],
                          # the box's rushing attempts include sacks, kneel-downs and team snaps
                          "runs_and_sacks_vs_box_rushes": int((x.kind == "run").sum() + x.sack.sum()) - box["rush_att"]})
    d = pd.DataFrame(diffs)
    checks["against_box_scores"] = {
        "team_games": int(len(d)),
        "pass_attempts_exact": int((d.pass_att == 0).sum()), "pass_attempts_largest_gap": int(d.pass_att.abs().max()),
        "third_down_attempts_within_one": int((d.third_downs.abs() <= 1).sum()), "third_down_conversions_within_one": int((d.third_conv.abs() <= 1).sum()),
        "rushes_short_of_box_by_at_most": int((-d.runs_and_sacks_vs_box_rushes).max()), "rushes_over_box_by_at_most": int(d.runs_and_sacks_vs_box_rushes.max()),
    }
    fbs_games = [g["game_id"] for g in done if g["opp_is_fbs"]]
    if fbs_games:
        own_t, own_d = pd.read_csv(DERIVED / "tendencies_by_game.csv"), pd.read_csv(DERIVED / "downs_by_game.csv")
        a = tend[tend.game_id.isin(fbs_games)][["plays", "passes", "punts", "fgs"]].sum()
        b = own_t[own_t.game_id.isin(fbs_games)][["plays", "passes", "punts", "fgs"]].sum()
        c, e = downs[downs.game_id.isin(fbs_games)][["plays", "succ"]].sum(), own_d[own_d.game_id.isin(fbs_games)][["plays", "succ"]].sum()
        checks["against_the_fbs_feed"] = {
            "games": fbs_games,
            "called_plays": [int(a.plays), int(b.plays)], "pass_plays": [int(a.passes), int(b.passes)], "punts": [int(a.punts), int(b.punts)],
            "field_goal_tries": [int(a.fgs), int(b.fgs)], "plays_that_stood": [int(c.plays), int(e.plays)], "successes": [int(c.succ), int(e.succ)],
            "note": "each pair is [counted here from ESPN's plays, in the site's own cache from the FBS feed] for the same games; "
                    "the feed keeps a few entries ESPN later corrected, which are dropped here",
        }

    polls = poll_trail(folder, tid)
    out = {
        "team": {"team_id": tid, "team": team["team"], "display_name": team["display_name"], "conference": team["conference"], "level": "FCS",
                 "color": info.get("color"), "standing": info.get("standingSummary"),
                 "wins": len([g for g in done if g["result"] == "W"]), "losses": len([g for g in done if g["result"] == "L"]),
                 "conf_w": int(conf_w), "conf_l": int(conf_l)},
        "season": SEASON, "games_through": max(g["date"] for g in done), "why": team.get("why"), "linked_fbs": team.get("linked_fbs", []),
        "coach": team.get("coach"), "program": team.get("program"), "sources": team.get("sources", []),
        "seasons": seasons, "games": games, "offense": offense, "defense": defense,
        "tendencies": tendencies, "success": success, "more": more, "drives": drives, "by_quarter": quarters,
        "players": player_totals(lines_by_game),
        "poll": {"name": "FCS Coaches Poll", "weeks": polls}, "checks": checks,
    }
    return out


def main():
    fbs_names = {t["team_id"]: t["team"] for t in load(JSON / "team_summary.json")}
    rates = league_rates()
    index = []
    for team in load(MANUAL)["teams"]:
        out = build_team(team, fbs_names, rates)
        (JSON / f"fcs_{team['team_id']}.json").write_text(json.dumps(out, indent=1, allow_nan=False), encoding="utf-8")
        t = out["team"]
        index.append({"team_id": t["team_id"], "team": t["team"], "display_name": t["display_name"], "conference": t["conference"], "level": "FCS",
                      "wins": t["wins"], "losses": t["losses"], "color": t["color"], "why": out["why"], "linked_fbs": out["linked_fbs"]})
        c = out["checks"]
        print(f"fcs_{t['team_id']}.json: {t['team']} {t['wins']}-{t['losses']} ({t['conf_w']}-{t['conf_l']} {t['conference']}), "
              f"{c['plays_read']} plays from {c['games_with_plays']} games; box check {c['against_box_scores']}")
        if c.get("against_the_fbs_feed"):
            print("  against the FBS feed:", {k: v for k, v in c["against_the_fbs_feed"].items() if k != "note"})
        if c["plays_not_classified"]:
            print("  not classified:", c["plays_not_classified"])
    (JSON / "fcs_index.json").write_text(json.dumps(index, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
