#!/usr/bin/env python3
"""Fit the Power Model's weights and run its forward test. Once a year, after a season is in the history files.

    python3 cfb/pipeline/power_fit.py                  fit, test, write data/model/power_fit.json
    python3 cfb/pipeline/power_fit.py history          rebuild data/model/games_history.parquet from the raw feeds
    python3 cfb/pipeline/power_fit.py history 2026     add or replace single seasons in it

The fit reads only tracked files: the history table (one row per game since 2009, built by the `history` command
from pipeline/fetch_history.sh's feeds), data/history/team_seasons.csv for talent ranks and data/players for
returning production. Nothing from the current season goes in, so the weights are set before its first game.

power_fit.json holds
    weights        one least-squares fit of the final margin on the rating gaps, every finished season from FIT_FROM
    forward_test   each season from TEST_FROM predicted with weights fitted on the seasons before it, scored against
                   the closing line. Kept as sums per part of the season so the site can pool them with the
                   current season's games.
"""
import json
import sys

import numpy as np
import pandas as pd

import power_engine as E


def rebuild_history(seasons):
    path = E.MODEL / "games_history.parquet"
    if seasons:
        old = pd.read_parquet(path)
        table = pd.concat([old[~old.season.isin(seasons)], E.history_table(seasons)], ignore_index=True)
        table = table.sort_values(["season", "gid"]).reset_index(drop=True)
    else:
        table = E.history_table(range(E.SCALE_SEASONS[0], E.SEASON))
    E.MODEL.mkdir(parents=True, exist_ok=True)
    table.to_parquet(path, index=False)
    by = table.groupby("season").agg(games=("gid", "size"), with_plays=("h_n", lambda s: round(float(s.notna().mean()), 3)), with_line=("line", lambda s: round(float(s.notna().mean()), 3)))
    print(by.T.to_string())
    print(f"{path.name}: {len(table)} games, {int(table.season.min())}-{int(table.season.max())}")


def fit():
    g = E.load_games(with_current=False)
    last = int(g.season.max())
    assert last == E.SEASON - 1, f"the history table ends in {last}; add {E.SEASON - 1} with `power_fit.py history {E.SEASON - 1}` first"
    P, scale = E.to_points(g, E.measures(g))
    prior = E.Prior(g, P, E.player_logs(), E.talent_ranks())
    F = E.features(g, P, prior, range(E.FIT_FROM, last + 1))
    meta = g.loc[F.index, ["season", "wk", "y", "line"]]
    y, season = meta.y.to_numpy(), meta.season.to_numpy()

    weights = E.fit_weights(F, y, season <= last)
    test = {}
    for s in range(E.TEST_FROM, last + 1):
        k = season == s
        pred = F.loc[k, E.COLS].to_numpy() @ np.array([E.fit_weights(F, y, season < s)[c] for c in E.COLS])
        test[str(s)] = E.tally_by_phase(pred, y[k], meta.line.to_numpy()[k], meta.wk.to_numpy()[k])

    out = {
        "for_season": E.SEASON,
        "fitted_on": [E.FIT_FROM, last],
        "games_fitted": int((season <= last).sum()),
        "settings": {"lam": E.LAM, "tau": E.TAU, "w_fcs": E.W_FCS, "sd": E.SD, "scale_seasons": [E.SCALE_SEASONS[0], E.SCALE_SEASONS[-1]]},
        "points_per_unit": {c: scale[c] for c in E.MEASURES},
        "weights": weights,
        "forward_test": test,
    }
    (E.MODEL / "power_fit.json").write_text(json.dumps(out, indent=1) + "\n")

    print(f"weights, fitted on {E.FIT_FROM}-{last} ({out['games_fitted']} games):")
    print("   ", {k.replace("D_", "").replace("Q_", "prior:"): round(v, 3) for k, v in weights.items()})
    print(f"\nforward test, each season on weights from the seasons before it (games with a closing line):\n{'':8s}{'games':>6s}{'model':>8s}{'line':>8s}{'gap':>8s}{'winners':>9s}{'vs spread':>12s}")
    total = {}
    for s, phases in test.items():
        t = {k: sum(p[k] for p in phases.values()) for k in next(iter(phases.values()))}
        total = {k: total.get(k, 0) + v for k, v in t.items()}
        print(f"{s:8s}{t['games']:6d}{t['model_abs'] / t['games']:8.3f}{t['line_abs'] / t['games']:8.3f}{(t['model_abs'] - t['line_abs']) / t['games']:+8.3f}{t['model_right'] / t['games']:9.3f}{t['ats_w']:7d}-{t['ats_l']}")
    t = total
    print(f"{'all':8s}{t['games']:6d}{t['model_abs'] / t['games']:8.3f}{t['line_abs'] / t['games']:8.3f}{(t['model_abs'] - t['line_abs']) / t['games']:+8.3f}{t['model_right'] / t['games']:9.3f}{t['ats_w']:7d}-{t['ats_l']}")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "history":
        rebuild_history([int(x) for x in sys.argv[2:]])
    else:
        fit()
