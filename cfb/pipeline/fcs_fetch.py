#!/usr/bin/env python3
"""Download ESPN's public game data for a featured FCS team into data/raw/fcs/<team_id>/ (git-ignored).

    python pipeline/fcs_fetch.py            # fetch what is missing
    python pipeline/fcs_fetch.py --refresh  # also re-download the schedules, the polls and any game not yet final

The cfbfastR feeds the rest of the site is built from cover FBS games only: of Lamar's 2026 games they have one, the
loss at Louisiana. ESPN's own data has every game, with the same box scores and the same stat-crew play-by-play
text. pipeline/fcs_team.py turns these downloads into the team's page.

Teams and seasons come from data/manual/fcs_teams.json. For each team this saves:
- schedule_<season>_<type>.json   the team's schedule (type 2 regular season, 3 postseason) for every listed season
- summary_<event>.json            box score and play-by-play of every completed game of the current season
- rankings_<type>_<week>.json     that week's polls for the current season (for the FCS Coaches Poll)
"""
import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANUAL = ROOT / "data" / "manual" / "fcs_teams.json"
RAW = ROOT / "data" / "raw" / "fcs"
API = "https://site.api.espn.com/apis/site/v2/sports/football/college-football"
SEASON = 2026


def download(url, path, refresh=False):
    """The JSON at url, from the saved copy at path when there is one (unless refresh)."""
    if path.exists() and not refresh:
        return json.loads(path.read_text(encoding="utf-8"))
    req = urllib.request.Request(url, headers={"User-Agent": "cfb-metrics-pipeline/1.0"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            break
        except (urllib.error.URLError, TimeoutError) as err:
            if attempt == 2:
                raise
            print(f"  retrying {url}: {err}", file=sys.stderr)
            time.sleep(2 * (attempt + 1))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data), encoding="utf-8")
    time.sleep(0.3)          # a public endpoint: keep the pace gentle
    return data


def events_of(schedule):
    """[(event id, completed?)] in a team schedule answer."""
    return [(int(e["id"]), bool(e["competitions"][0]["status"]["type"].get("completed"))) for e in schedule.get("events", [])]


def fetch_team(team, refresh=False):
    tid = team["team_id"]
    folder = RAW / str(tid)
    download(f"{API}/teams/{tid}", folder / "team.json", refresh)
    games = {}
    for season in team["seasons"]:
        for kind in (2, 3):
            sched = download(f"{API}/teams/{tid}/schedule?season={season}&seasontype={kind}", folder / f"schedule_{season}_{kind}.json",
                             refresh and season == SEASON)
            if season == SEASON:
                games.update(events_of(sched))
    for event, done in sorted(games.items()):
        path = folder / f"summary_{event}.json"
        if done:
            # a game saved before it was final is downloaded again
            stale = path.exists() and not json.loads(path.read_text(encoding="utf-8"))["header"]["competitions"][0]["status"]["type"].get("completed")
            download(f"{API}/summary?event={event}", path, refresh=stale)
    # polls: the preseason one (season type 1, week 1) and every regular-season week so far
    current = download(f"{API}/rankings", folder / "rankings_current.json", refresh=True)
    last_week = int(current.get("latestWeek", {}).get("value") or 0)
    download(f"{API}/rankings?{urllib.parse.urlencode({'seasons': SEASON, 'types': 1, 'weeks': 1})}", folder / "rankings_1_1.json")
    for week in range(1, last_week + 1):
        download(f"{API}/rankings?{urllib.parse.urlencode({'seasons': SEASON, 'types': 2, 'weeks': week})}", folder / f"rankings_2_{week}.json",
                 refresh and week == last_week)
    print(f"{team['team']}: {sum(done for done in games.values())} completed games of {len(games)} in {SEASON}, polls through week {last_week}")


def main():
    parser = argparse.ArgumentParser(description="Download ESPN's game data for the featured FCS teams.")
    parser.add_argument("--refresh", action="store_true", help="Re-download the current season's schedules, polls and unfinished games.")
    args = parser.parse_args()
    for team in json.loads(MANUAL.read_text(encoding="utf-8"))["teams"]:
        fetch_team(team, args.refresh)


if __name__ == "__main__":
    main()
