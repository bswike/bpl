#!/usr/bin/env python3
"""Fetch the latest AP poll, AP receiving-votes list and CFP ranking from ESPN's rankings data.

    python pipeline/fetch_polls.py          # show what would change in data/manual/
    python pipeline/fetch_polls.py --write  # update data/manual/published.json and ap_receiving_votes.csv

Team names come from data/json/team_summary.json by ESPN team id, so they match this site's names ("USC", not
"Southern California"). Run it before pipeline/build.py.

What it fills in, and what it leaves to you:
- A poll is replaced only when its week or its list changed. An unchanged poll keeps its hand-written entry,
  source note included.
- ESPN's default answer covers one week, and the CFP ranking is missing from it between Sunday's AP poll and
  Tuesday's ranking. So each poll is asked for by its own latest week.
- The release date is the poll's nominal date in the feed. Its lastUpdated stamp is UTC and falls on the next
  day for a Tuesday-night ranking (the Nov 24 ranking is stamped Nov 25 04:22Z).
- games_through_cutoff_utc is noon UTC on the Monday on or before a ranking, or on the day itself for a Sunday
  ranking (the final one, the morning after the title games).
- next_release is not in the feed. It is kept while it is still ahead of the new ranking and cleared otherwise:
  set it by hand from the CFP's release article, or leave it empty after the final ranking.
- After the bowls ESPN numbers the final AP poll as week 1 of the postseason. That is skipped, because the week
  would go backwards: enter the final poll by hand.
"""
import argparse
import csv
import datetime as dt
import difflib
import io
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
MANUAL = ROOT / "data" / "manual"
PUBLISHED = MANUAL / "published.json"
RECEIVING = MANUAL / "ap_receiving_votes.csv"
TEAM_SUMMARY = ROOT / "data" / "json" / "team_summary.json"
ESPN_URL = "https://site.api.espn.com/apis/site/v2/sports/football/college-football/rankings"
SOURCE = f"ESPN rankings data ({ESPN_URL})"
EASTERN = ZoneInfo("America/New_York")
# the feed's poll types, with the id and name each goes by in its list of available rankings
POLLS = {"ap": {"id": "1", "name": "ap top 25"}, "cfp": {"id": "21", "name": "playoff"}}


def fetch_rankings(week=None, season_type=None):
    """One answer from the rankings feed: the current week, or the given week of the given season type."""
    query = {k: v for k, v in (("types", season_type), ("weeks", week)) if v is not None}
    url = ESPN_URL + ("?" + urllib.parse.urlencode(query) if query else "")
    req = urllib.request.Request(url, headers={"User-Agent": "cfb-metrics-pipeline/1.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def load_team_names():
    """ESPN team id -> this site's team name, for the FBS teams."""
    return {int(r["team_id"]): r["team"] for r in json.loads(TEAM_SUMMARY.read_text(encoding="utf-8"))}


def week_of(poll):
    return int(poll.get("occurrence", {}).get("value") or 0)


def poll_of(payload, kind):
    """The poll of one type ('ap' or 'cfp') in an answer, or None."""
    return next((p for p in payload.get("rankings", []) if (p.get("type") or "").lower() == kind), None)


def latest_poll(payload, kind, fetch=fetch_rankings):
    """The newest poll of one type. It is in the default answer unless its latest week trails the current one."""
    here = poll_of(payload, kind)
    want = POLLS[kind]
    listed = next((a for a in payload.get("availableRankings", [])
                   if str(a.get("id")) == want["id"] or want["name"] in (a.get("name") or "").lower()), None)
    if listed is None or (here is not None and week_of(here) == int(listed["week"])):
        return here
    return poll_of(fetch(week=listed["week"], season_type=listed.get("seasonType")), kind) or here


def release_date(poll):
    """The day a poll came out (YYYY-MM-DD): its nominal date, else its last update read in US Eastern time."""
    if poll.get("date"):
        return poll["date"][:10]
    stamp = poll.get("lastUpdated")
    for fmt in ("%Y-%m-%dT%H:%MZ", "%Y-%m-%dT%H:%M:%SZ"):
        try:
            return dt.datetime.strptime(stamp or "", fmt).replace(tzinfo=dt.timezone.utc).astimezone(EASTERN).date().isoformat()
        except ValueError:
            continue
    return None


def games_cutoff_utc(released):
    """Noon UTC on the Monday on or before a ranking, or on the day itself for a Sunday ranking."""
    day = dt.date.fromisoformat(released)
    back = 0 if day.weekday() == 6 else day.weekday()          # Monday is 0, Sunday is 6
    return f"{(day - dt.timedelta(days=back)).isoformat()}T12:00Z"


def extract_poll(poll, by_id, want_points=False):
    """{week, released, top25[, points, first_place_votes]} from a feed poll, with this site's team names."""
    ranks = sorted(poll.get("ranks", []), key=lambda r: (r.get("current") or 999, -(r.get("points") or 0)))
    top25, points, first, missing = [], [], [], []
    for entry in ranks[:25]:
        team = entry.get("team", {})
        tid = int(team["id"])
        if tid not in by_id:
            missing.append((tid, team.get("location") or team.get("nickname")))
            continue
        top25.append(by_id[tid])
        if want_points:
            pts, fpv = entry.get("points"), entry.get("firstPlaceVotes")
            points.append(int(round(pts)) if pts is not None else None)
            first.append(int(fpv) if fpv is not None else 0)
    if missing:
        raise ValueError(f"{poll.get('name')} ranks teams this site does not have (FCS?): {missing}")
    if len(top25) != 25 or len(set(top25)) != 25:
        raise ValueError(f"Expected 25 different teams in {poll.get('name')}, got {len(top25)}")
    out = {"week": week_of(poll), "released": release_date(poll), "top25": top25}
    if want_points:
        out["points"], out["first_place_votes"] = points, first
    return out


def extract_others(poll, by_id, week):
    """(rows for ap_receiving_votes.csv, names of vote-getters this site does not have)."""
    rows, skipped = [], []
    for entry in poll.get("others", []):
        team = entry.get("team", {})
        tid, pts = int(team["id"]), entry.get("points")
        if pts is None:
            continue
        if tid not in by_id:
            skipped.append(team.get("location") or team.get("nickname") or str(tid))
            continue
        rows.append({"poll_week": week, "team": by_id[tid], "team_id": tid, "points": int(round(pts))})
    rows.sort(key=lambda r: (-r["points"], r["team"]))
    return rows, skipped


def format_csv(rows):
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=["poll_week", "team", "team_id", "points"], lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return buf.getvalue()


def update(published, receiving_csv, by_id, fetch=fetch_rankings):
    """(published.json contents, ap_receiving_votes.csv text, notes) after reading the feed. Changes nothing on disk."""
    published = json.loads(json.dumps(published))          # work on a copy
    notes = []
    payload = fetch()

    ap_poll = latest_poll(payload, "ap", fetch)
    if ap_poll is None:
        notes.append("WARNING: no AP Top 25 in the feed")
    else:
        ap = extract_poll(ap_poll, by_id, want_points=True)
        prev = published.get("ap_latest", {})
        if ap["week"] < prev.get("week", 0):
            notes.append(f"AP skipped: the feed's week {ap['week']} is before published.json's week {prev.get('week')} "
                         "(the final poll is week 1 of the postseason there; enter it by hand)")
        else:
            if any(prev.get(k) != ap[k] for k in ("week", "top25", "points", "first_place_votes")):
                published["ap_latest"] = {
                    "week": ap["week"],
                    "released": ap["released"] if ap["week"] != prev.get("week") or not prev.get("released") else prev["released"],
                    "source": SOURCE,
                    "top25": ap["top25"], "points": ap["points"], "first_place_votes": ap["first_place_votes"],
                }
            others, skipped = extract_others(ap_poll, by_id, ap["week"])
            if skipped:
                notes.append(f"AP votes for teams this site does not have, left out: {', '.join(skipped)}")
            if others:
                receiving_csv = format_csv(others)

    cfp_poll = latest_poll(payload, "cfp", fetch)
    if cfp_poll is None:
        notes.append("No CFP ranking in the feed (none has been released yet this season?)")
    else:
        cfp = extract_poll(cfp_poll, by_id)
        prev = published.get("cfp_latest", {})
        if cfp["week"] < prev.get("week", 0):
            notes.append(f"CFP skipped: the feed's week {cfp['week']} is before published.json's week {prev.get('week')}")
        elif any(prev.get(k) != cfp[k] for k in ("week", "top25")):
            new_release = cfp["week"] != prev.get("week") or not prev.get("released")
            released = cfp["released"] if new_release else prev["released"]
            ahead = prev.get("next_release") if (prev.get("next_release") or "") > (released or "") else None
            if ahead is None:
                notes.append("cfp_latest.next_release is cleared, because the feed does not carry it: set it by hand from "
                             "the CFP's release article, or leave it empty after the final ranking")
            published["cfp_latest"] = {
                "week": cfp["week"], "released": released, "next_release": ahead,
                "games_through_cutoff_utc": games_cutoff_utc(released) if released else prev.get("games_through_cutoff_utc"),
                "source": SOURCE, "top25": cfp["top25"],
            }
    return published, receiving_csv, notes


def show_diff(path, old_text, new_text):
    if old_text == new_text:
        print(f"No changes: {path.relative_to(ROOT)}")
        return False
    sys.stdout.writelines(difflib.unified_diff(
        old_text.splitlines(keepends=True), new_text.splitlines(keepends=True),
        fromfile=f"a/{path.relative_to(ROOT)}", tofile=f"b/{path.relative_to(ROOT)}",
    ))
    return True


def main():
    parser = argparse.ArgumentParser(description="Refresh the hand-entered AP and CFP poll files from ESPN's rankings data.")
    parser.add_argument("--write", action="store_true", help="Write the changes to data/manual/ (default: only show them).")
    args = parser.parse_args()

    old_pub_text = PUBLISHED.read_text(encoding="utf-8")
    old_csv_text = RECEIVING.read_text(encoding="utf-8") if RECEIVING.exists() else ""
    published, new_csv_text, notes = update(json.loads(old_pub_text), old_csv_text, load_team_names())
    new_pub_text = json.dumps(published, indent=2, ensure_ascii=False) + "\n"

    changed_pub = show_diff(PUBLISHED, old_pub_text, new_pub_text)
    changed_csv = show_diff(RECEIVING, old_csv_text, new_csv_text)
    for note in notes:
        print(note, file=sys.stderr)

    if args.write:
        if changed_pub:
            PUBLISHED.write_text(new_pub_text, encoding="utf-8")
        if changed_csv:
            RECEIVING.write_text(new_csv_text, encoding="utf-8")
        print("Wrote the updated poll files." if (changed_pub or changed_csv) else "Already up to date.")
    elif changed_pub or changed_csv:
        print("\nNothing written. Run again with --write to save these changes.")


if __name__ == "__main__":
    main()
