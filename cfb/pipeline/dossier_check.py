#!/usr/bin/env python3
"""Checks the hand-typed post-mortem dossiers against the play-by-play.

A dossier is prose typed into a post-mortem script: a headline, a verdict, tags and a few "moments", each naming
a play by quarter and clock. Nothing computed that prose, so a wrong score or name could sit on the page unseen
(2026 Florida: South Carolina's running score, among others). Each post-mortem script calls `check()` before it
writes its JSON, and the build stops with the list of problems if any of this fails:

  when     a play exists at that quarter and clock (the feed's clock for the play)
  spot     "<down> & <distance> · <side> <yard line>" is that play's down, distance and yard line;
           "<side> <yard line> → <side> <yard line>", with a `when` range, is where the first and the last play
           of the range were snapped. A spot in any other form is read as prose (clocks, yardages, play counts)
  scores   in a moment, every "a–b" is the score (this team first) before or after a play the moment cites; in a
           headline, verdict or tag it is a score the game was at. "a–b Q4", "a–b third quarter" and "a–b second
           half" are that period's points, "a–b turnovers" the giveaways
  names    every "J. Smith", every full name from the box score and every passer's surname is in a cited play
  numbers  every yardage, yard line and clock is in a cited play; every "N plays", drive yardage and drive time
           is that of a drive a cited play belongs to
  stats    a signed two-decimal number is the game's offensive, defensive or 4th-down EPA; "led ... N%" is the
           share of the game led; "N-for-M" and "N/M" are a passer's line, the kicker's or the 4th-down line

A moment cites the plays at its `when` (every play between the two clocks of a range) and the plays at the
clocks in its optional `also` (["Q4 2:53", ...]). `publish()` drops `also` and adds the game's scoring plays
(`scoring`: quarter, clock, this team's score, the opponent's), which the site's tests check the prose against.

What it cannot check: words ("five plays later", "benched"), and counts in units it does not know.
"""
import json
import re
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
BOX = ROOT / "data" / "box"
KEYS = ("dossier", "loss_dossier", "escape_dossier")
COLS = ["game_id", "game_play_number", "period.number", "clock.displayValue", "homeTeamId", "start.pos_team.id",
        "start.homeScore", "start.awayScore", "end.homeScore", "end.awayScore", "start.shortDownDistanceText",
        "start.possessionText", "text", "drive.id", "drive.description", "drive.team.abbreviation"]

WHEN = re.compile(r"^Q(\d) (\d{1,2}:\d\d)(?: → (?:Q(\d) )?(\d{1,2}:\d\d))?$")
ALSO = re.compile(r"^Q(\d) (\d{1,2}:\d\d)$")
SPOT = re.compile(r"^(1st|2nd|3rd|4th) & (\d+|Goal) · (?:([A-Z]{2,5}) )?(\d{1,2})$")
ARROW = re.compile(r"^([A-Z]{2,5}) (\d{1,2}) → ([A-Z]{2,5}) (\d{1,2})$")
CLOCK = re.compile(r"(?<![\d:])(\d{1,2}:\d\d)(?![\d:])")
PAIR = re.compile(r"(?<![\d:.])(\d{1,3})[–-](\d{1,3})(?![\d:])")
PERIOD = re.compile(r"\s*(Q[1-4]|(?:first|second|third|fourth)[ -]quarter|(?:first|second) half)", re.I)
INITIAL = re.compile(r"\b([A-Z])\. ([A-Z][A-Za-z'\-]+(?: (?:Jr\.|Sr\.|III|II|IV|V)(?![A-Za-z]))?)")
YARDS = re.compile(r"(?<![\d:])(\d{1,3})[- ](?:yards?|yds?|yd)\b")
PLAYS = re.compile(r"(?<![\d:])(\d{1,2})[- ]plays?\b")
EPA = re.compile(r"([+−-])(\d+\.\d\d)(?!\d)")
LED = re.compile(r"\b[Ll]ed\b[^.;:!?()]{0,40}?(\d{1,3})%")
MADE = re.compile(r"(?<![\d/])(\d{1,2})(?:-for-|/)(\d{1,2})(?![\d/])")
FEED_YARDS = re.compile(r"(\d+) (?:yards?|yds?)\b", re.I)           # "for 53 yards", "1 yard loss", "50 Yd Field Goal"
FEED_LINE = re.compile(r"(?:[A-Za-z]{2,}|[A-Z]{2,} )(\d{1,2})\b")    # "FLA26", "SC 15", "Gators34", "OM05"
HALVES = {"first half": (0, 2), "second half": (2, 4)}
QUARTERS = {"first": 0, "second": 1, "third": 2, "fourth": 3}

_pbp = {}


def _clock(c):
    m, s = c.split(":")
    return f"{int(m)}:{s}"


def _plain(s):
    return str(s).replace("’", "'")


def _game(season, gid, team_id):
    """The game's plays in order, scores as (this team, opponent)."""
    if season not in _pbp:
        path = RAW / f"play_by_play_{season}.parquet"
        if not path.exists():
            raise SystemExit(f"dossier check: {path} is missing, so the typed dossiers cannot be verified.")
        _pbp[season] = pd.read_parquet(path, columns=COLS)
    t = _pbp[season]
    t = t[t.game_id == gid].sort_values("game_play_number")
    if t.empty:
        raise SystemExit(f"dossier check: game {gid} is not in the {season} play-by-play.")
    home = int(t.homeTeamId.iloc[0]) == team_id
    us, th = ("homeScore", "awayScore") if home else ("awayScore", "homeScore")
    plays = []
    for i, r in enumerate(t.to_dict("records")):
        desc = r["drive.description"]
        plays.append({
            "i": i, "q": int(r["period.number"]), "clk": _clock(str(r["clock.displayValue"])),
            "before": (int(r[f"start.{us}"]), int(r[f"start.{th}"])), "after": (int(r[f"end.{us}"]), int(r[f"end.{th}"])),
            "ours": pd.notna(r["start.pos_team.id"]) and int(r["start.pos_team.id"]) == team_id,
            "dd": str(r["start.shortDownDistanceText"]).strip(), "at": str(r["start.possessionText"]).strip(),
            "text": _plain(r["text"]), "drive": r["drive.id"], "desc": desc if isinstance(desc, str) else "",
            "abbr": r["drive.team.abbreviation"],
        })
    mine = [p["abbr"] for p in plays if p["ours"] and isinstance(p["abbr"], str)]
    return plays, max(set(mine), key=mine.count)


def _box(gid, team_id):
    b = json.loads((BOX / f"{gid % 2000}.json").read_text())[str(gid)]
    us, th = ("away", "home") if int(b["away"]["id"]) == team_id else ("home", "away")
    i = 1 if us == "away" else 2
    stats = {r[0]: (r[i], r[3 - i]) for r in b.get("team_stats", [])}
    names, passers = set(), []
    for grp, sides in b.get("players", {}).items():
        for side in (us, th):
            for row in sides.get(side, []):
                name = _plain(row[0]).strip()
                if " " not in name:
                    continue
                names.add(name)
                if grp == "passing" and "/" in str(row[2]):
                    c, a = (int(x) for x in str(row[2]).split("/"))
                    passers.append((name, side == us, c, a))
    return {
        "lines": ([int(x) for x in b[us]["lines"]], [int(x) for x in b[th]["lines"]]),
        "turnovers": tuple(int(x) for x in stats.get("Turnovers", ("0", "0"))),
        "names": names, "passers": passers,
    }


def scoring(season, gid, team_id):
    """[quarter, clock, this team's score, the opponent's] after each play that changed the score."""
    plays, _ = _game(season, gid, team_id)
    return [[p["q"], p["clk"], *p["after"]] for p in plays if p["after"] != p["before"]]


def _period(word, lines):
    """Points (this team, opponent) in the quarter or half a phrase names."""
    w = word.lower().replace("-", " ")
    if w in HALVES:
        lo, hi = HALVES[w]
    else:
        lo = int(w[1]) - 1 if w[0] == "q" else QUARTERS[w.split()[0]]
        hi = lo + 1
    return tuple(sum(side[lo:hi]) for side in lines)


def _pairs(text, states, box, either_order):
    """Problems with the "a–b" pairs of one piece of prose."""
    out = []
    for m in PAIR.finditer(text):
        pair, tail = (int(m.group(1)), int(m.group(2))), text[m.end():]
        period = PERIOD.match(tail)
        if period:
            want = _period(period.group(1), box["lines"])
            if pair != want:
                out.append(f'"{m.group(0)} {period.group(1)}": that period was {want[0]}–{want[1]}')
        elif re.match(r"\s*turnover", tail):
            if pair != box["turnovers"]:
                out.append(f'"{m.group(0)} turnovers": the box score has {box["turnovers"][0]}–{box["turnovers"][1]}')
        elif pair not in states and not (either_order and pair[::-1] in states):
            out.append(f'"{m.group(0)}" is not the score {"the game was ever at" if either_order else "at any play this moment cites"}')
    return out


def _stats(text, row, box):
    """Problems with the EPA figures, the share led and the made-of-attempted lines in one piece of prose."""
    out = []
    for sign, num in EPA.findall(text):
        v = float(num) * (-1 if sign in "−-" else 1)
        if not any(abs(v - row[k]) < 0.005 for k in ("off_epa", "def_epa", "d4_epa")):
            out.append(f'"{sign}{num}" is not this game\'s off ({row["off_epa"]:+.2f}), def ({row["def_epa"]:+.2f}) or 4th-down ({row["d4_epa"]:+.2f}) EPA')
    for pct in LED.findall(text):
        if abs(int(pct) - row["led_pct"] * 100) > 0.5 + 1e-9:
            out.append(f'"led {pct}%": the game log has {row["led_pct"] * 100:.1f}%')
    made = {(c, a) for _, ours, c, a in box["passers"] if ours} | {(row["fg_m"], row["fg_a"]), (row["d4_conv"], row["d4_att"])}
    for m in MADE.finditer(text):
        if (int(m.group(1)), int(m.group(2))) not in made:
            out.append(f'"{m.group(0)}" is not a passer\'s, the kicker\'s or the 4th-down line ({sorted(made)})')
    return out


def _moment(m, plays, mine, box, us_abbr, sides):
    """Problems with one moment: its clock, its spot, and everything its text says happened."""
    w = WHEN.match(m["when"])
    if not w:
        return [f'when "{m["when"]}" is not "Q<n> <m:ss>" or "Q<n> <m:ss> → [Q<n> ]<m:ss>"']
    at = lambda q, c: [p for p in plays if p["q"] == int(q) and p["clk"] == _clock(c)]
    first = at(w.group(1), w.group(2))
    if not first:
        return [f"no play at Q{w.group(1)} {w.group(2)}"]
    cited = list(first)
    if w.group(4):
        last = at(w.group(3) or w.group(1), w.group(4))
        if not last:
            return [f"no play at the end of the range, {w.group(4)}"]
        cited = plays[first[0]["i"]:last[-1]["i"] + 1]
    out = []
    for ref in m.get("also", []):
        a = ALSO.match(ref)
        more = at(a.group(1), a.group(2)) if a else []
        if not more:
            out.append(f'also "{ref}": no play at that quarter and clock')
        cited = cited + more

    def snapped(p, side, yard):
        a = p["at"].split()
        if not a or not a[-1].isdigit() or int(a[-1]) != yard:
            return False
        return yard == 50 or len(a) < 2 or (a[0] == mine) == (side == us_abbr)

    s, arrow = SPOT.match(m["spot"]), ARROW.match(m["spot"])
    if s:
        down, yard = f"{s.group(1)} & {s.group(2)}", int(s.group(4))
        if not any(p["dd"] == down and snapped(p, s.group(3), yard) for p in first):
            out.append(f'spot "{m["spot"]}": the feed has ' + " / ".join(f'{p["dd"]} at {p["at"]}' for p in first if p["dd"] != "nan"))
    elif arrow and not w.group(4):
        out.append(f'spot "{m["spot"]}" needs a "when" range: it says where the first and the last play were snapped')
    elif arrow:
        for ps, side, yard in ((first, arrow.group(1), int(arrow.group(2))), (last, arrow.group(3), int(arrow.group(4)))):
            if not any(snapped(p, side, yard) for p in ps):
                out.append(f'spot "{m["spot"]}": the play at {ps[0]["clk"]} was snapped at ' + " / ".join(sorted({p["at"] for p in ps if p["at"] != "nan"})))

    text, hay = _plain(m["text"]), " ".join(p["text"] for p in cited)
    descs = {p["desc"] for p in cited}
    clocks = {p["clk"] for p in cited} | {_clock(c) for c in CLOCK.findall(hay)}
    times = {_clock(d.rsplit(", ", 1)[1]) for d in descs if CLOCK.fullmatch(d.rsplit(", ", 1)[-1])}
    yards = {int(n) for n in FEED_YARDS.findall(hay)} | {abs(int(n)) for d in descs for n in re.findall(r"(-?\d+) yards?", d)}
    lines = {int(n) for n in FEED_LINE.findall(hay)} | {int(p["at"].split()[-1]) for p in cited if p["at"].split()[-1].isdigit()}
    counts = {int(n) for d in descs for n in re.findall(r"(\d+) plays?", d)}
    typed = text if s or arrow else f'{text} {m["spot"]}'

    out += _pairs(text, {p["before"] for p in cited} | {p["after"] for p in cited}, box, either_order=False)
    for c in CLOCK.findall(typed):
        if _clock(c) not in clocks | times:
            out.append(f'"{c}" is not the clock of a cited play or the length of a cited drive')
    for n in YARDS.findall(typed):
        if int(n) not in yards:
            out.append(f'"{n} yards" is not in a cited play or drive')
    for n in PLAYS.findall(typed):
        if int(n) not in counts:
            out.append(f'"{n} plays" is not the length of a cited drive ({sorted(counts)})')
    for n in re.findall(rf"\b(?:{'|'.join(map(re.escape, sides))}|own) (\d{{1,2}})\b(?![–-]\d)", text):
        if int(n) not in lines:
            out.append(f'yard line "{n}" is not in a cited play')
    for ini, sur in INITIAL.findall(text):
        if f"{ini}.{sur}" not in hay:
            out.append(f'"{ini}. {sur}" is not in a cited play')
    for name in box["names"]:
        if name in text and name not in hay and f'{name[0]}.{name.split(" ", 1)[1]}' not in hay:
            out.append(f'"{name}" is not in a cited play')
    for name, _, _, a in box["passers"]:
        sur = name.split(" ", 1)[1].split()[0]
        if a and name not in text and re.search(rf"\b{re.escape(sur)}\b", text) and sur not in hay:
            out.append(f'"{sur}" is not in a cited play')
    return out


def check(season, team_id, us_abbr, us_name, rows):
    """Stop the build if any dossier attached to `rows` says something the play-by-play does not."""
    problems = []
    for row in rows:
        dossiers = [row[k] for k in KEYS if row.get(k)]
        if not dossiers:
            continue
        gid = row["game_id"]
        plays, mine = _game(season, gid, team_id)
        box = _box(gid, team_id)
        states = {(0, 0)} | {p["before"] for p in plays} | {p["after"] for p in plays}
        clocks = {p["clk"] for p in plays} | {_clock(p["desc"].rsplit(", ", 1)[1]) for p in plays if CLOCK.fullmatch(p["desc"].rsplit(", ", 1)[-1])}
        for dos in dossiers:
            sides = {us_abbr, us_name, row["opp"]} | {s.group(3) for s in (SPOT.match(m["spot"]) for m in dos["moments"]) if s and s.group(3)}
            sides |= {side for a in (ARROW.match(m["spot"]) for m in dos["moments"]) if a for side in (a.group(1), a.group(3))}
            for label, text in [("headline", dos["headline"]), ("verdict", dos["verdict"]), *[("tag", t) for t in dos["tags"]]]:
                text = _plain(text)
                found = _pairs(text, states, box, either_order=True) + _stats(text, row, box)
                found += [f'"{c}" is not the clock of a play or the length of a drive' for c in CLOCK.findall(text) if _clock(c) not in clocks]
                problems += [f"{gid} {row['opp']} · {label}: {p}" for p in found]
            for m in dos["moments"]:
                found = _moment(m, plays, mine, box, us_abbr, sides) + _stats(_plain(m["text"]), row, box)
                problems += [f"{gid} {row['opp']} · {m['when']}: {p}" for p in found]
    if problems:
        raise SystemExit("dossier check failed: the typed text disagrees with the play-by-play\n  " + "\n  ".join(problems))


def publish(season, team_id, rows):
    """The dossiers as the site gets them: without `also`, with the game's scoring plays beside them."""
    for row in rows:
        keys = [k for k in KEYS if row.get(k)]
        for k in keys:
            row[k] = {**row[k], "moments": [{f: v for f, v in m.items() if f != "also"} for m in row[k]["moments"]]}
        if keys:
            row["scoring"] = scoring(season, row["game_id"], team_id)
