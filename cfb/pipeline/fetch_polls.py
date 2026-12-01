#!/usr/bin/env python3
"""Fetch the latest AP poll, AP receiving-votes list, and CFP ranking from ESPN's rankings API.

    python pipeline/fetch_polls.py          # preview diff against data/manual/
    python pipeline/fetch_polls.py --write  # update data/manual/published.json and ap_receiving_votes.csv

Maps ESPN team ids through data/json/team_summary.json so team names always match this site's names
(e.g. "USC", not "Southern California"). Safe to run before pipeline/build.py.
"""
import argparse
import csv
import datetime as dt
import difflib
import io
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANUAL = ROOT / "data" / "manual"
PUBLISHED = MANUAL / "published.json"
RECEIVING = MANUAL / "ap_receiving_votes.csv"
TEAM_SUMMARY = ROOT / "data" / "json" / "team_summary.json"
ESPN_URL = "https://site.api.espn.com/apis/site/v2/sports/football/college-football/rankings"


def fetch_rankings(url=ESPN_URL):
    req = urllib.request.Request(url, headers={"User-Agent": "cfb-metrics-pipeline/1.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def load_team_names():
    """Map ESPN team_id -> site team name from team_summary.json."""
    rows = json.loads(TEAM_SUMMARY.read_text())
    return {int(r["team_id"]): r["team"] for r in rows}


def find_poll(payload, match_fn):
    for poll in payload.get("rankings", []):
        if match_fn(poll):
            return poll
    return None


def parse_date(iso_str):
    if not iso_str:
        return None
    return iso_str[:10]


def monday_cutoff_utc(release_date_str):
    """Monday 12:00 UTC immediately on or before a CFP release date."""
    d = dt.date.fromisoformat(release_date_str)
    delta = (d.weekday() - 0) % 7  # Monday == 0
    monday = d - dt.timedelta(days=delta)
    return f"{monday.isoformat()}T12:00Z"


def extract_poll(poll, by_id, want_points=False):
    ranks = sorted(poll.get("ranks", []), key=lambda r: (r.get("current") or 999, -(r.get("points") or 0)))
    top25, points, first = [], [], []
    missing = []
    for entry in ranks[:25]:
        team = entry.get("team", {})
        tid = int(team["id"])
        if tid not in by_id:
            missing.append((tid, team.get("location") or team.get("nickname")))
            continue
        top25.append(by_id[tid])
        if want_points:
            pts = entry.get("points")
            fpv = entry.get("firstPlaceVotes")
            points.append(int(round(pts)) if pts is not None else None)
            first.append(int(fpv) if fpv is not None else 0)
    if missing:
        raise ValueError(f"Unknown ESPN team ids in poll {poll.get('name')}: {missing}")
    if len(top25) != 25 or len(set(top25)) != 25:
        raise ValueError(f"Expected 25 unique teams in {poll.get('name')}, got {len(top25)}")
    occ = poll.get("occurrence", {})
    week = int(occ.get("value") or poll.get("week") or 0)
    released = parse_date(poll.get("lastUpdated") or poll.get("date"))
    out = {"week": week, "released": released, "top25": top25}
    if want_points:
        out["points"] = points
        out["first_place_votes"] = first
    return out


def extract_others(poll, by_id, week):
    rows = []
    for entry in poll.get("others", []):
        team = entry.get("team", {})
        tid = int(team["id"])
        pts = entry.get("points")
        if tid not in by_id or pts is None:
            continue
        rows.append({"poll_week": week, "team": by_id[tid], "team_id": tid, "points": int(round(pts))})
    rows.sort(key=lambda r: (-r["points"], r["team"]))
    return rows


def format_csv(rows):
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=["poll_week", "team", "team_id", "points"], lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return buf.getvalue()


def show_diff(path, old_text, new_text):
    if old_text == new_text:
        print(f"No changes: {path.relative_to(ROOT)}")
        return False
    diff = difflib.unified_diff(
        old_text.splitlines(keepends=True),
        new_text.splitlines(keepends=True),
        fromfile=f"a/{path.relative_to(ROOT)}",
        tofile=f"b/{path.relative_to(ROOT)}",
    )
    sys.stdout.writelines(diff)
    return True


def main():
    parser = argparse.ArgumentParser(description="Refresh AP/CFP manual poll files from ESPN rankings API.")
    parser.add_argument("--write", action="store_true", help="Write changes to data/manual/ (default: dry-run diff).")
    args = parser.parse_args()

    by_id = load_team_names()
    payload = fetch_rankings()

    ap_poll = find_poll(payload, lambda p: "ap" in (p.get("type") or "").lower() or "ap top 25" in (p.get("name") or "").lower())
    cfp_poll = find_poll(payload, lambda p: "cfp" in (p.get("type") or "").lower() or "playoff" in (p.get("name") or "").lower())

    old_pub_text = PUBLISHED.read_text()
    published = json.loads(old_pub_text)
    old_csv_text = RECEIVING.read_text() if RECEIVING.exists() else ""
    new_csv_text = old_csv_text

    if ap_poll:
        ap = extract_poll(ap_poll, by_id, want_points=True)
        prev = published.get("ap_latest", {})
        if ap["week"] >= prev.get("week", 0):
            published["ap_latest"] = {
                "week": ap["week"],
                "released": ap["released"] or prev.get("released"),
                "source": f"ESPN rankings API ({ESPN_URL})",
                "top25": ap["top25"],
                "points": ap["points"],
                "first_place_votes": ap["first_place_votes"],
            }
            others = extract_others(ap_poll, by_id, ap["week"])
            if others:
                new_csv_text = format_csv(others)
        else:
            print(f"Skipping AP: API week {ap['week']} < published.json week {prev.get('week')}", file=sys.stderr)
    else:
        print("WARNING: AP Top 25 poll not found in ESPN rankings response", file=sys.stderr)

    if cfp_poll:
        cfp = extract_poll(cfp_poll, by_id, want_points=False)
        prev = published.get("cfp_latest", {})
        if cfp["week"] >= prev.get("week", 0):
            released = cfp["released"] or prev.get("released")
            next_rel = prev.get("next_release")
            if released and released != prev.get("released"):
                next_rel = (dt.date.fromisoformat(released) + dt.timedelta(days=7)).isoformat()
            published["cfp_latest"] = {
                "week": cfp["week"],
                "released": released,
                "next_release": next_rel,
                "games_through_cutoff_utc": monday_cutoff_utc(released) if released else prev.get("games_through_cutoff_utc"),
                "source": f"ESPN rankings API ({ESPN_URL})",
                "top25": cfp["top25"],
            }
        else:
            print(f"Skipping CFP: API week {cfp['week']} < published.json week {prev.get('week')}", file=sys.stderr)
    else:
        print("Note: CFP rankings not present in ESPN rankings response", file=sys.stderr)

    new_pub_text = json.dumps(published, indent=2) + "\n"
    changed_pub = show_diff(PUBLISHED, old_pub_text, new_pub_text)
    changed_csv = show_diff(RECEIVING, old_csv_text, new_csv_text)

    if args.write:
        if changed_pub:
            PUBLISHED.write_text(new_pub_text)
        if changed_csv:
            RECEIVING.write_text(new_csv_text)
        print("Wrote updated manual poll files." if (changed_pub or changed_csv) else "Already up to date.")
    elif changed_pub or changed_csv:
        print("\nDry run only. Re-run with --write to save these updates.")


if __name__ == "__main__":
    main()
