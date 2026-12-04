# Methodology and checks

How each number is defined, where the data comes from, what was verified, and where the weak spots are.

Counts and examples below are as of games through 2026-11-21 unless a section says otherwise. Current as-of dates
and totals are in `data/json/meta.json`.

## Sources

| Data | Source | Notes |
|---|---|---|
| Game results, quarter scores, sites, team names, colors, logos | ESPN, via `sportsdataverse/cfbfastR-cfb-raw` (`cfb/schedules/csv`) | 822 completed regular-season games involving FBS teams, FBS-vs-FCS games included. |
| Standings | ESPN, same repository (`cfb/standings/json/fbs`) | Used to define the 138 FBS teams and to check overall records. |
| AP and CFP polls | ESPN, via `sportsdataverse/cfbfastR-cfb-data` (`cfb/poll_analytics/parquet`) | AP weeks 2-13 and CFP weeks 10-12. |
| Play-by-play | ESPN, same repository (`cfb/pbp/parquet`) | 142,832 plays covering all 822 games. |
| Talent composite | 247sports.com, 2026 College Football Team Talent Composite | Read from the site on 2026-11-22; page says last updated 2026-08-28. Hand-entered in `data/manual/`. |
| AP "others receiving votes" | Published AP results for the Nov 22 poll | Not in any feed. Hand-entered in `data/manual/`. |

## AP poll and "ranked at least once"

- The poll feed starts with the first in-season poll (week 2). The **preseason poll** is recovered from the
  rank shown beside each team in week-1 games. All 25 preseason teams played in week 1, so the list is
  complete. The feed showed BYU and USC both at 14; the published order was BYU 14, USC 15, and that fix is
  in `data/manual/published.json`.
- Game-time ranks are only usable for this in weeks 1-9. **From week 10 the game feed shows CFP ranks, not
  AP ranks.** For weeks 2-9 the game-time ranks matched the poll feed exactly, team for team.
- A team is "AP ranked" for the whole season if it appears in any of the 13 polls. 41 teams qualify. Teams
  that only appeared once: Pittsburgh (week 6), Wisconsin (week 9), Memphis (week 12).
- Checked against published polls during the chat: preseason, Sept 8, Sept 13, Oct 18, Oct 25, Nov 1,
  Nov 16 and Nov 22 in full or in the parts quoted by news reports; Nov 8 in part.

## Records

- A game counts for both teams. Winner by final score; there are no ties.
- Overall records for all 138 FBS teams equal ESPN's standings feed. The build fails if they ever differ.
- During the chat, the 76 power-set records were also checked against Sportradar standings, and the game
  logs for Notre Dame and Oklahoma were checked game by game against Sportradar.
- Dates are converted to US Eastern time, so a late Saturday kickoff stays on Saturday.

## Talent tiers

- Tiers are opponent rank 1-25, 26-50, 51-75 and 76+ (FCS opponents in 76+). The chat used 1-25, 26-50 and 51+; the
  last tier was split on 2026-11-23.

- The 247Sports **Composite** version is used, not 247's own new Team Talent Rating, which orders teams
  differently (for example Oregon second instead of Texas).
- All 138 listed teams map one to one onto the 138 FBS teams in the standings feed.
- The top 50 was read from 247's page and cross-checked against a second listing made at release. The two
  agree on the membership of both tiers. Louisville was 37th at release and is 41st on the current page,
  which does not change its tier.
- The cut is tight at the top-25 line: UCLA is 25th (774.45 points) and Penn State 26th (774.04).
- It is a preseason snapshot of how players were rated as recruits. It does not move during the season.

## Top 50 and the model

- Ranks 1-25: AP Top 25 of Nov 22. Ranks 26-37: the 12 other teams that received AP votes, by points.
  Ranks 38-50: every remaining FBS team ordered by the model.
- **Model:** `0.7 x z(Colley) + 0.3 x z(SRS)`.
  - Colley: wins and losses only, adjusted for opponent strength.
  - SRS: per-game margin capped at 24 points, adjusted for opponent strength, with a fitted home edge
    (about 2.5 points). All FCS opponents are pooled as one team.
- **Calibration:** run on the games the committee had seen (through Nov 15), the model's own top 25 contains
  24 of the committee's 25. It leaves out South Carolina and includes LSU instead. Weights from 0.6 to 0.8
  on Colley gave nearly the same lists; 0.7 was chosen because it kept that 24-of-25 fit and also placed
  all 13 AP-voted teams outside the committee's list inside ranks 26-50.
- **Weak spot:** the model rewards scoring margin and schedule more than voters do. LSU (6-5, nine games
  against top-25 rosters) is its most debatable call: 23rd in the model, with no AP votes on Nov 22.
- The model was tuned on one week's committee ranking. Treat `model_rank` as a rough guide.

## Projected spreads (upcoming games)

- Projected margin = SRS(team) - SRS(opponent) + the fitted home edge (about 2.5 points), or no edge at a neutral
  site. Shown as a spread rounded to the half point, negative = favored. FCS opponents use the pooled FCS rating.
- SRS caps each game's margin at 24 points when it is fitted, so projections for mismatches run smaller than a
  betting line would. These are the model's estimates, not lines, and are not checked against results yet.
- Games whose opponent is not yet known (most conference championships and all bowls) are listed without a spread.

## Game control

- **Time shares:** for each game the score is tracked across the 3,600 seconds of regulation. `lead_pct`,
  `tied_pct` and `trail_pct` are a team's share of that time over all its games.
- **Average lead:** scoring margin averaged over every second of regulation, then averaged over games.
- **Garbage-time-free margin:** points count only if scored when the game was not in garbage time, defined
  as a lead of 38+ in the second quarter, 28+ in the third or 22+ in the fourth. Overtime points count.
- **Never trailed, comebacks, blown leads:** from the largest lead and largest deficit in each game,
  including the final score. Comebacks and blown leads use a 10-point threshold.
- Overtime has no clock, so it changes margins but not time shares.

### Rebuilding the score timeline

ESPN play feeds are not clean. In this file, 147 games had plays out of order, 42 had a score that went
down, and in 9 the last play's score was not the final score. So the timeline is rebuilt per quarter and
anchored to the official quarter-by-quarter scores (which do add up to every final score):

1. Sort plays by game clock within the quarter.
2. Clip each play's posted score to the official range for that quarter.
3. Fit a non-decreasing sequence that minimises absolute error, which discards stray values.
4. Credit any points the plays never showed at the end of the quarter.

- The repair changed time-leading by more than 30 seconds in 16 of 822 games; the other 806 were already
  consistent.
- In 17 games a total of 82 points could not be timed within their quarter and sit at the quarter's end.
- Spot checks against game reports: Texas led Ohio State for 25 seconds and trailed by 20 before winning
  24-23; Notre Dame never trailed Miami; Rutgers beat Penn State without leading until the end.
- The play-by-play file also carries win probability per play. It was not used, because it is computed from
  the same unreliable play ordering and score fields.

## Plays wiped out by a penalty

Every play-by-play table drops a play that a penalty wiped out (the run/pass tendencies tables keep the call, as
their section says). `pipeline/wiped.py` decides which plays those are, for all of them.

- **The feed's flag** (`penalty_no_play`) is set when a play's text says "NO PLAY". For an ordinary snap that is
  right. A touchdown's entry also holds the try that followed it, so a flag on the extra point or the two-point try
  marks the touchdown itself as wiped out: "... rush middle for 2 yards gain to the UGA00 TOUCHDOWN ... PENALTY VAN
  False Start ... NO PLAY #88 B.Taylor kick attempt good". That touchdown stood; the "NO PLAY" is the first kick.
- **The rule:** a play the feed marks wiped out stood when the feed types it as a touchdown and its text does not
  say the touchdown was nullified. A touchdown called back by a foul on the play itself reads "TOUCHDOWN nullified
  by penalty" (239 in the 2026 file) and stays out.
- **How many:** 39 plays in the 2026 file: 18 touchdown passes, 18 touchdown runs, 2 sacks whose fumble the defense
  ran back for a touchdown, and 1 kickoff return. 37 of the 38 passes, runs and sacks are in the 891 completed games
  the tables use. The 2025 file has 12 (10 passes, 2 runs), all from 25 October 2025 on, the week ESPN's play text
  became the stat crew's wording, and every one of the 51 is in that wording. The files from 2004 to 2024 have no
  pass, run or sack the rule changes. (They have one play it reads wrongly, a 2014 punt return typed as a touchdown
  and flagged, whose points came off; no table counts punt returns.)
- **Checked against the scoreboard** every time the tables are built (`wiped_by_penalty` in `meta.json`): each of
  the 39 put 6 to 8 points on the board that never came off, and the one play typed as a touchdown whose text says
  "nullified" shows its points coming straight off. The running score alone picks out the same 39 plays, and every
  per-game count changed by exactly those plays when the rule went in (2026-12-04).
- **Against the box scores** the correction closed gaps and opened none: touchdowns of the 461 listed receivers equal
  the box score for 457 (444 before, with 13 one short), and Clemson's and Missouri State's sack totals in the two
  strip-sack games now match.
- **EPA** on these plays is the feed's. Its value for any touchdown includes the try (the play ends worth 6, 7 or 8
  points); on 4 of the 36 touchdown passes and runs it read the try that was wiped out and not the one that
  counted, so those four are off by 1 or 2 points.
- **Power Model.** Its play counts come from the same rule in every season. The 2025 rows of its history table were
  rebuilt and the weights refitted when the rule went in (12 plays in 11 games): no weight moved by as much as
  0.001 and no record against the closing line changed. That is a recomputation on corrected counts; nothing was
  tuned or chosen from it. The restored plays of both seasons moved 2026 ratings by at most 0.10 points and eight
  teams' rank by one place, and the restored 2026 plays moved this season's record against the closing line from
  377-375 to 379-373.

## Passing by throw depth

Built by `pipeline/passing.py` from the play-by-play (`passing_offense`, `passing_defense`, `passing_players`).

- **What the feed has and lacks.** Since late October 2025 ESPN's play text is the official stat-crew wording, which
  says where a pass was caught or aimed. In 2026 that puts a depth on 96% of pass attempts straight from the feed.
  It has no label for screens, shovel passes, scrambles, play action, RPOs or routes, and none can be read from the
  text. Depth is the detail there is. "At or behind the line" holds screens, swing passes and checkdowns together
  (21% of throws, about double a charted screen rate), so it must never be labelled "screens".
- **Pass attempts:** plays the feed flags as attempts, minus intentional grounding (typed as a sack, as in official
  scoring) and plays wiped out by a penalty (a touchdown pass stays when the flag came on the try; see the section
  above). Against the box scores: within one attempt in 98.7% of team-games,
  FBS season total 45,451 against 45,541 (0.2% low), largest team gap 2.5% (Navy, 3 attempts). The gaps are
  penalties that leave a play standing, which the feed types as "Penalty".
- **Repeated plays:** a stat correction sometimes enters a play twice (same sequence number, down, distance and
  spot). The last entry is kept; 20 pass plays were dropped for 2026.
- **Depth** is air yards: the spot caught or thrown to minus the line of scrimmage. Buckets are 0 or less, 1-9,
  10-19 and 20+ (the feed's own short/deep word flips at exactly 20).
- **Interceptions** carry no target spot, only where the ball was picked off, so that spot is used: 1,114 of 1,157
  placed (the rest are returns for touchdowns that keep ESPN's scoring sentence). Leaving them out flatters deep
  throws: EPA per attempt on 20+ throws is +0.66 without interceptions and +0.48 with them. The interception rate
  climbs with depth: 0.8%, 1.5%, 3.5%, 5.3% across the four buckets.
- **No depth** for 698 of 48,988 attempts (1.4%): about 1 touchdown pass in 9 (ESPN's scoring sentence replaces the
  play text), spikes, and two games still in ESPN's older wording, which leaves SMU (86%), Alabama (89%), Florida
  State (92%) and East Carolina (94%) short of the rest. Those attempts count in `att`, `cmp_pct`, `ypa` and `epa`
  but in none of the depth columns. Missing touchdown passes pull the depth buckets' EPA down a little.
- **Cmp+/- (`cmp_oe`):** completions minus the completions an average passer would have on the same throws, per
  attempt. The expectation is the FBS-wide completion rate in eight depth bands (5 air yards wide up to 20, then
  20-29 and 30+), interceptions counted as incompletions. cfbfastR's own `cpoe` is not used because it cannot score
  interceptions (no air yards) and so leaves out the worst outcomes.
- **Air% (`air_share`):** air yards on completions divided by yards on completions. A 60-yard gain on a pass caught
  behind the line adds 60 yards and no air yards.
- **EPA** is cfbfastR's expected points added, per pass attempt. Sacks and scrambles are not pass attempts, so this
  is not EPA per dropback.
- **Passers** need 12 attempts per game their team has played (144 qualify).
- **Weak spots:** nothing is adjusted for opponent. Stat crews differ in how they mark catch spots (the share of
  completions marked with no yards after the catch runs from 14% to 50% by home crew in 2026, median 24%), so
  `air_share` and `yac` carry some scorer habit. Past seasons are not built: ESPN's feed has depth only from late October 2025.
- **Checked:** an independent recount from the play-by-play for Georgia, Auburn and Air Force matches the tables
  (attempts, completion rate, yards per attempt, EPA, bucket counts, air share, YAC, and the defensive side).

## Receivers

Built by `pipeline/receiving.py` from the play-by-play (`receiving_players`; the Receivers view of /cfb/passing).
Counts marked "in the file" cover all 899 games in the play-by-play file; the rest are for the 891 completed games
through 2026-11-28 that the tables use, FCS opponents' plays included, unless they say FBS.

- **What a target is:** a pass attempt (the Passing section's) whose play text names the player thrown to, "pass
  complete short left to #28 J.Dye" or "pass incomplete deep right to #1 D.Alexander"; the feed resolves the name to
  a player. In the file 51,274 of 53,572 attempts (95.7%) name one: 99.9% of completions and 94.9% of
  incompletions.
- **What a target leaves out.** No interception names the receiver it was meant for (0 of 1,286 in the file): the
  text names the defender. About 1 incompletion in 20 names nobody (980 of 19,170 in the file). The text never says
  a ball was thrown away, so do not call these throwaways: 116 are spikes, 143 name a defender who broke the pass
  up, 481 more carry the stat crew's QB-hurry note and 240 say no more than where the ball went. So a receiver is
  never charged an interception, and EPA per target (+0.29 over all targets) runs well above EPA per pass attempt
  (+0.17). Do not set the two side by side.
- **Stat crews** differ a little in how often they name the target of an incompletion: 84% to 100% by home stadium
  in the file, median 95.5%, and a team's own home and away shares barely correlate (0.11), so this is the crew and
  not the offense. It is worth a target or two in a season, far milder than the left/middle/right mark on runs.
- **Tgt% (`tgt_share`)** is the receiver's share of his team's named targets in the games he was targeted in, so a
  player who missed games is not marked down for them.
- **Depth** is the Passing section's: air yards, the same eight bands and four buckets. 98.9% of targets have one.
  Named targets split 21% at or behind the line, 43% at 1-9 yards, 21% at 10-19 and 14% at 20 or more, caught 84%,
  68%, 54% and 38% of the time.
- **Catch+/- (`catch_oe`):** receptions minus the receptions an average target of the same depth produces, per
  target. The expectation is the catch rate of every named target in those games in the eight depth bands, so it
  nets out to zero over all targets. Its baseline is higher than the Passing section's Cmp+/-, whose attempts
  include the interceptions and the incompletions that name nobody.
- **Position** is the feed's roster label, the one it carries most often for the player. Wide receivers take 68.5%
  of targets, tight ends 16.5%, running backs 14.4%.
- **Receivers** need 3 targets per game their team has played: 461 qualify (378 wide receivers, 60 tight ends, 23
  running backs).
- **Checked:** receptions are within one catch of the box score in 99.98% of 12,243 FBS player-games; season
  receptions 30,882 against 30,983 (0.3% low) and yards 368,374 against 369,467. For the 461 listed receivers the
  season's receptions equal the box score for 80% and are within one for 98.7%; touchdowns are equal for 457 and one
  over the box score for the other 4. An independent recount from the play-by-play, taking the touchdowns that
  stood from the scoreboard, matches the table for all 461 (targets, receptions, yards, touchdowns, EPA).
- **Weak spots:** nothing is adjusted for opponent or for who was throwing. Yards on a
  catch followed by a lateral, or by a foul marked from the spot, are the play's and can differ from the box
  score's (in under 1% of player-games where the catches agree). A handful of catches carry a different player id
  from the box score's.

## Rushing

Built by `pipeline/rushing.py` from the play-by-play (`rushing_offense`, `rushing_defense`, `rushing_players`).

- **What counts as a run:** a play the feed flags as a rush with a ball carrier: 54,307 in 2026. Left out: sacks (the
  feed types them separately; college box scores fold them into rushing), 948 kneel-downs, 163 snaps that got away
  and were charged to the team, plays wiped out by a penalty (a touchdown run stays when the flag came on the try),
  and 15 plays a stat correction entered twice. Team
  attempts are therefore lower than the box score's.
- **What the feed lacks:** the kind of run. Nothing marks zone, power, counter, draw, option or sweep, and a
  quarterback scramble is written exactly like a designed quarterback run.
- **Direction is not used.** The text says left, middle or right, but that follows the home stat crew more than the
  offense. The share of runs marked "middle" runs from 35% to 90% by stadium (median 58%). A team's own home and
  away shares correlate only 0.43, while visitors' shares in a stadium track the home team's there (0.61). A team's
  direction split would mostly describe its scorer.
- **Success:** the run gained 50% of the yards to go on first down, 70% on second, all of them on third or fourth,
  or scored (43.9% of all runs).
- **Stuff, 4+, 10+:** share of runs for no gain or a loss (16.4%), of 4 or more yards (49.0%, the "opportunity
  rate") and of 10 or more (13.9%).
- **Line yards (`line_ypc`):** the part of a run credited to the blocking. Losses count 120%, yards 0-4 in full,
  yards 5-10 at half, nothing past 10 (so at most 7 a run). The feed's own `line_yards` column uses the same formula
  and matches on every run. **Highlight yards (`hilite_ypo`)** are the rest of a run that gained 4 or more, divided
  by the number of such runs: what the runner added once the blocking did its job.
- **Short yardage:** runs on third or fourth down with 2 or fewer to go, or on first or second down with goal to go
  from the 2 or closer; converted if the run gained the yards to go or scored (5,509 runs, 69.5% converted). The same
  plays as the feed's "power" flag.
- **Quarterback runs:** runs by a player with at least 10 pass attempts this season. That is 21% of runs, at 5.63
  yards and +0.19 EPA a carry against 5.00 and +0.01 for everyone else; scrambles are in there and sacks are not,
  which is much of the gap.
- **Rushers** need 8 carries per game their team has played (199 qualify, 27 of them quarterbacks).
- **Checked:** non-quarterbacks' carries (their box-score lines hold no sacks or kneel-downs) are within one carry of
  the box score in 99.7% of 6,204 player-games; season carries 39,713 against 39,865 and yards 202,873 against
  202,282; the largest season gap for a back with 80+ carries is 4%. An independent recount from the play-by-play
  for Georgia, Army and Stanford matches the tables on every column, offense and defense.
- **Weak spots:** nothing is adjusted for opponent. About 0.2% of runs are typed "Penalty" by the feed although the
  play stood, and are missed.

## Sacks

Built by `pipeline/sacks.py` from the play-by-play (`sacks_offense`, `sacks_defense`, `sacks_passers`,
`sacks_players`; the /cfb/sacks page). Counts marked "in the file" cover all 899 games in the play-by-play file; the
rest are for the 891 completed games through 2026-11-28 that the tables use, FCS opponents' plays included, unless
they say FBS.

- **What the feed has and lacks.** It flags sacks and names who made them. It charts no pressures, blitzes, time to
  throw, or who was blocking whom. A sack rate says how often a pass play ended in a sack, never why, and it cannot
  be split between the line and the quarterback.
- **QB hurries are not used.** The stat crews' text notes "QB hurried by" (the feed's `qb_hurry` columns) on 8.7% of
  pass attempts in the file, almost only on throws that fall incomplete: 21% of incompletions and interceptions, 1%
  of completions. How often a crew notes one runs from 0% to 25% of attempts by home stadium (median 8.6%). A
  defense's rate at home and its rate away do not correlate (0.00), while the home and visiting defenses' rates in
  the same stadium do (0.44), so a hurry count would describe the scorer, like the left/middle/right mark on runs.
- **Pass plays** are the Success-by-down section's: a pass attempt or a sack on a play that stood, spikes left out
  (57,026 in the file), plus the 9 sacks described below. A scramble is written exactly like a designed run, so it
  is not a pass play, and the rate is sacks per (attempt + sack): a little above sacks per true dropback, more so
  for a quarterback who scrambles often.
- **A sack** is a play the feed flags as one: 3,573 in the file. That includes intentional grounding (98), which
  official scoring also charges as a sack, crediting the defender who forced it. Counting only plays whose text says
  "sacked" matches the box score less often.
- **Sacks the feed does not flag:** 9 in the file. The play stood but a foul was declined or tacked on, so the feed
  types it "Penalty", or the ball came out and was run back, so it is typed as the return; either way it carries no
  sack flag and no play type, and the other play-by-play tables do not have it. Its text says "sacked" as the play
  itself, before any foul, and the box score has the sack in every one of those team-games, so it is counted here as
  a pass play and a sack: 3,582 sacks in the file, 6.3% of pass plays. A pass the feed typed as incomplete after a
  replay reversal quotes the original "sacked" call in brackets; that is not a sack and is not counted.
- **Sack+/- (`sack_oe`):** sacks minus the sacks an average team has on the same pass plays, per pass play. Sacks
  come on 4.9% of first-down pass plays and 9.1% of third-down ones, 10.8% on third or fourth and 7 or more, so an
  offense that lives in third and long is sacked more for that alone. The expectation is the rate of every pass play
  in those games on the same down, with the yards to go in four bands (1-3, 4-6, 7-10, 11 or more). It runs from
  2.9% on first and 1-3 to 11.0% on third and 11 or more (the fourth-down cells, with few plays, reach 14.8%), and
  nets out to zero over all pass plays. It adjusts for down and distance only, not for opponent or score.
- **Yards per sack** uses the feed's sack yardage (6.4 a sack). Intentional grounding and the 9 unflagged sacks
  carry none and are left out.
- **EPA** is cfbfastR's expected points added on the sack plays, fumbles on them included: about -1.7 a sack, -3.8
  when the ball is lost. The ball is fumbled on 386 sacks (11%) and lost on 228. The feed does not say who forced a
  fumble.
- **Situations:** first and second down, third and fourth down, third or fourth with 7 or more to go, and the fourth
  quarter with overtime. A team has as few as 25 pass plays on third or fourth and long, so a cell under 50 pass
  plays is greyed.
- **Defenders:** the text names one or two; a shared sack (593 in the file, 17%) counts half for each, as in the box
  score. 38 sacks in the file (1%) name a defender the feed could not match, or nobody; they count for the team and
  for no player. Position is the feed's roster label, and it does not use one word for an edge rusher (DE, DL, EDGE
  and LB all appear).
- **Quarterbacks** need 12 pass plays per game their team has played (152 qualify); **defenders** need 3 sacks (386).
- **Checked:** against the box scores' defensive lines (the team box score has no sack column, so a defense's total
  is the sum of its players'): FBS defenses match exactly in 97.0% of 1,655 team-games and within one in 99.8%,
  season total 3,434 against 3,436.5. A team's season total is within one for 95% of offenses and 97% of defenses,
  largest gap 3 (USC's defense, 21 against 24). All 137 defenders with 5 or more box-score sacks are within one; of
  the 386 listed, 89% match exactly. An independent recount from the play-by-play, taking the plays that stood
  from the scoreboard, matches every column of all 138 offense and 138 defense rows, pass plays, sacks and games for all 152 quarterbacks, and every count for all 386
  defenders.
- **Weak spots:** nothing is adjusted for opponent. Scrambles are missing from the denominator, as above. EPA on the
  unflagged sacks is the feed's for a play it typed as a penalty, and is positive when the foul gave the offense a
  first down. The Success-by-down notes in `meta.json` count 3,474 "sacks among pass plays": those are the flagged
  sacks with a yardage, so intentional grounding is not in that figure.

## Run/pass tendencies

Built by `pipeline/tendencies.py` from the play-by-play (`tendencies_neutral`, `tendencies_all`; the /cfb/tendencies
page). Figures below are for FBS offenses in the 891 games through 2026-11-28 unless they say "in the file".

- **What counts as a play:** a snap on which the offense ran or dropped back to pass. A pass is a pass attempt
  (interceptions included) or a sack; a run is the Rushing section's run. Left out (counts for the whole file): 117
  spikes, 1,030 kneel-downs, 176 snaps charged to the team and 147 plays a stat correction entered twice. FBS
  offenses ran 112,085 such plays and passed on 49.5% of them.
- **Scrambles count as runs.** The feed writes a scramble exactly like a designed quarterback run, so a called pass
  that ended in a scramble is a run here. The split is what happened, not what was called. Quarterbacks carry on
  about 22% of runs overall but 57% of the runs on third and 7-10, where the recorded pass rate (79%) would be 91%
  if every one of those runs had been a scramble.
- **Plays wiped out by a penalty count** when the text still describes the play ("... rush left for 7 yards ...
  PENALTY ... Holding ... NO PLAY"): 4,414 in the file. The offense made the call, and leaving them out would drop
  every pass that drew an interference flag; counting them moves the FBS pass rate from 48.7% to 49.5%. The other
  3,654 wiped snaps are pre-snap fouls with no play to count. A touchdown the feed marks wiped out for a flag on the
  try is not one of these: it stood (see "Plays wiped out by a penalty"). Play counts here are therefore higher than the Passing
  page's attempts plus sacks plus the Rushing page's runs.
- **Neutral situations** are quarters 1-3 with the margin within 14 at the snap, outside the last two minutes of
  the second quarter. The score and the clock move the mix far more than preference does: on first and 10 in the
  fourth quarter, teams ahead by 1-8 pass 24% of the time and teams behind by 1-8 pass 55%, and in the last two
  minutes of a half the rate is 62% against 42% otherwise. In the first three quarters within 14 it barely moves
  with the score (40% to 43% across score bands in the first quarter, 36% to 43% in the third). 56% of plays are
  neutral: a typical team has 455 of its 809, and UTEP, the fewest, 287. A win-probability band was tried and
  dropped: 10-90% kept only 78 of Georgia's first-and-10s against a median of 162.
- **Groups shown:** 1st and 10; 2nd and 1-3, 4-6 and 7 or more; 3rd and 1-2, 3-6 and 7 or more. FBS pass rates in
  neutral situations: 42.1%; 30.8%, 42.2%, 54.5%; 19.6%, 67.1%, 79.7%. A typical team has 182 neutral first-and-10s
  but 17 third-and-1-2s.
- **Pass+/- (`pass_oe`):** passes minus the passes FBS offenses as a whole would have thrown on the same downs and
  distances in the same kind of situation, per play. Distance is taken yard by yard from 1 to 10, then 11-15 and 16
  or more. In neutral situations it runs from -35.7 points (Air Force) to +15.1 (Hawai'i), with 90% of teams between
  -9.6 and +9.0. Neutral and all-snaps values correlate 0.94; the largest moves are about 5 points (Texas +7.6
  neutral and +2.4 over all snaps; California +6.5 and +12.2).
- **Fourth downs:** the offense went for it when it ran a play instead of punting or trying a field goal. A fake
  counts as going for it, and a kick wiped out by a penalty still counts as a decision to kick. FBS offenses went
  for 26.5% of 12,399 fourth downs (20.3% in neutral situations) and 68.1% of the 2,557 with 1-2 to go. Go rates are
  not adjusted for field position.
- **Shotgun:** the stat crew's text starts a play with "Shotgun" when the quarterback was in the gun. Unlike run
  direction, the tag follows the offense: a team's home and away shares correlate 0.91, and the share visitors show
  in a stadium correlates only 0.16 with the host's (run direction: 0.43 and 0.61). The build recomputes both and
  warns if they slip. 94.3% of plays carry the tag; the lowest shares are Air Force (43%), Navy (55%), Boise State
  (59%), Iowa (63%) and Army (64%). FBS offenses pass on 50.9% of tagged plays and 25.7% of the rest. Not checked
  against charting: whether pistol snaps get the tag is unknown, and 40 teams sit at 99% or more, so a crew that
  tags everything cannot be ruled out. Plays in ESPN's own wording (817 in the file: some touchdowns and two whole
  games) have no reading and are left out of these columns. The "No Huddle" tag is not used: visitors' shares track
  the host's (0.59).
- **Small samples and shading on the site:** a cell with fewer than 10 plays is greyed (11% of pass-rate cells in
  neutral situations, 5% over all snaps, all but one of them in the fourth-and-1-2 and not-shotgun columns). A
  pass-rate cell is tinted when it sits at least 5 points from the FBS average in the pinned row and further than
  twice the sampling error of a rate over that many plays (`lean` in the site's `data.js`): 21% of cells in neutral
  situations, 26% over all snaps. The sampling error treats plays as independent, which they are not, so a tint
  marks a lean worth a look, not a proven one. The two tints (amber for pass, blue for run) keep small black text at
  APCA 75 or better on both row colours and stay apart under simulated colour blindness (OKLab distance 15.6
  protan/deutan, 16.0 unsimulated).
- **Checked:** a play-by-play recount in plain Python for Georgia, Air Force, Hawai'i, Notre Dame, Alabama, Auburn,
  Army and TCU matches both tables on plays, the pass rate overall and in all seven groups, the fourth-down go
  rate, fourth-and-1-2 tries and their pass rate, and the shotgun columns. Runs that stood number 59,426 in the file
  against the rushing tables' 59,429 (two snaps with no distance to go and one garbled row the feed types as a
  punt). Passes that stood reconcile with the
  Passing page: 53,570 of its 53,572 attempts (one snap has no distance to go, and one touchdown pass the feed does
  not flag as a pass play), minus 116 spikes and one garbled row the feed types as a punt, plus the 3,573 flagged
  sacks, is 57,026. Pass+/- nets to zero across FBS (asserted in the build and in the site's tests).
  The build gives identical tables from the cached counts in `data/derived/tendencies_by_game.csv` without the
  play-by-play file.
- **Weak spots:** nothing is adjusted for opponent or field position. Neutral situations keep a little over half
  the plays. Past seasons are not built.

## Success by down and distance

Built by `pipeline/downs.py` from the play-by-play (`downs_offense`, `downs_defense`; the /cfb/downs page and the
success rows in the team stat profile). It answers how good an offense is, and how good a defense is, running and
passing in each down-and-distance spot.

- **Plays:** the ones the tendencies tables count (`read_plays` in `tendencies.py`, shared so the two cannot drift),
  minus the plays wiped out by a penalty, which have no result: 116,452 in the file, 59,426 runs and 57,026 pass
  plays. A pass play is a pass attempt or a sack (3,474 sacks), so these numbers are per pass play, not per attempt
  as in the passing tables. A quarterback scramble is written like a designed run and is a run here too.
- **Success:** the play gained 50% of the yards to go on first down, 70% on second, all of them on third or fourth,
  or scored a touchdown for the offense. Yards are rushing yards on a run, receiving yards on a completion, the loss
  on a sack and nothing on an incompletion or an interception. A first down handed over by a penalty is not a
  success. FBS offenses succeed on 43.4% of plays (44.7% of runs, 42.0% of pass plays); FBS defenses allow 41.7%,
  lower because they also face FCS offenses.
- **By down and distance** (FBS offenses, run / pass play): 1st and 10, 41.8% / 48.2%; 2nd and 1-3, 68.0% / 55.4%;
  2nd and 4-6, 50.2% / 51.8%; 2nd and 7 or more, 30.4% / 37.1%; 3rd and 1-2, 72.5% / 57.4%; 3rd and 3-6, 49.1% /
  43.4%; 3rd and 7 or more, 22.5% / 25.8%.
- **Conversions:** on third and fourth down success is a conversion. FBS offenses convert 40.7% of third downs and
  54.2% of the fourth downs they go for. Against the box scores: third-down attempts 22,004 against 22,112 (the box
  also counts kneel-downs and spikes) and conversions 8,945 against 8,903, within one in 98.5% and 99.8% of 1,655
  team-games. The feed's own first-down flag is not used: it leaves out touchdowns and marks only 34.5% of third
  downs converted.
- **Every snap counts**, as in the passing and rushing tables: there is no neutral-situations version. EPA is
  cfbfastR's, per play.
- **Small samples:** splitting a spot by run and pass leaves a few thin cells, greyed on the site. A typical defense
  has faced 6 pass plays on 3rd and 1-2 (121 of 138 teams are under 10) and 12 on 2nd and 1-3 (49 teams under 10);
  every other cell has 18 or more for the typical team.
- **No shading on the table.** A green/red pair light enough to keep small text readable is only 1.7 to 3.7 apart
  under simulated colour blindness (the target is 8), so the page relies on ranks and the team profile strips.
- **Checked:** a play-by-play recount in plain Python for eight offenses and eight defenses (Georgia, Air Force,
  Hawai'i, Notre Dame, Texas, Auburn, Colorado State, New Mexico) matches all 41 columns. Runs and their successes
  equal the rushing tables' (59,426 against 59,429 runs, 26,080 against 26,082 successes; the difference is the
  three rows described under tendencies), and no team's run success rate differs from the Rushing page's by more
  than 0.15 points. The build gives identical tables from `data/derived/downs_by_game.csv` without the play-by-play
  file, and the refactor that shares `read_plays` left the tendencies cache byte-for-byte unchanged.
- **Weak spots:** nothing is adjusted for opponent, field position or score. Past seasons are not built.

## Signals

Built by `pipeline/signals.py` after `build.py` and `resume.py` (`data/json/signals.json`; the /cfb/signals page).
Nothing here reads play-by-play: every number is arithmetic on the tables above, plus the past seasons in
`data/history` for the carry-over table and the per-game downs cache (`data/derived/downs_by_game.csv`) for short
yardage by exact distance. The definitions come from "Signal in the Noise", a write-up another AI
made from the site's own pages on 2026-11-30, with a CSV of its numbers. Each was recomputed here and checked
against that CSV; where its text and its numbers disagreed, the numbers were followed and the difference is noted.

- **Margin record and clock record.** Wins expected from the non-garbage margin, games / (1 + e^(-NG / 10)), and
  from time in the lead, games / (1 + e^(-(lead% - trail%) / 35)). Fitted on every season since 2007 the best
  scales are 10.4 and 35.5; 10 and 35 fit as well (the same error to three decimals) and are what the write-up's
  numbers used. Its text gives the clock record as a straight line, 50 + 0.625 x (lead% - trail%), which runs up to
  0.8 wins high for the most dominant teams; the curve is used. The margin curve explains 85% of 2026 win
  percentages, the clock curve 79%.
- **Played like and luck.** Played-like wins are the mean of the two records; luck is wins minus that. One standard
  deviation is 0.99 wins in 2026 (about 1.1 across all seasons). With these constants mean luck is within 0.05
  wins of zero in every era since 2007. In 2004-2006 it is +0.6, because a fifth of those games have no
  play-by-play, so luck from those years should not be read.
- **Net 10+ swings** = wins after trailing by 10 or more minus losses after leading by 10 or more (both on the
  Game Control page). It correlates 0.65 with luck and 0.70 with the clock half of it, so it is shown beside luck
  as a quick check, not as a second measure.
- **Garbage-time points** = margin minus non-garbage margin. **Early edge** = average lead minus 0.541 x margin,
  the slope being this season's average lead per point of final margin (refitted each build).
- **Par and wins against it.** Par is the league-wide win rate this season for a roster in one 247 talent tier
  against an opponent in another (FCS opponents count as 76+), summed over a team's schedule. Sixteen cells from
  one season: 76+ rosters are 0-33 against top-25 talent and 26-50 rosters are 35-49 against 51-75 rosters, so the
  middle of the table is noisy.
- **Expired ranked wins** = wins over teams AP-ranked at least once minus wins over teams in the latest poll.
- **FPI columns.** ESPN's FPI, strength of record and strength of schedule as in the resume table. FPI rank minus
  SOR rank correlates 0.72 with luck. "FPI less garbage" subtracts garbage-time points per game: a regression of
  FPI on non-garbage margin, garbage-time points and schedule gives 0.94 and 1.02 points of FPI per point of each,
  so FPI credits a garbage-time point as much as any other. It is a subtraction, not ESPN's model rerun.
- **First-down leak.** The gap between pass and run success on 1st and 10 (every snap), times the share of
  neutral 1st-and-10 snaps spent on the worse of the two. The write-up's formula only covers offenses that pass
  better than they run; its numbers mirror it for the 19 that run better, and so does this. Passing succeeds more
  often for 86% of teams.
- **Short-yardage pass tax.** On 3rd or 4th down with 1-2 to go (runs and pass plays, every snap), each pass play
  is charged the FBS gap between run and pass conversion at that distance, and the total is divided by the team's
  short-yardage snaps: the conversion rate it gave up by throwing, if its plays work like everyone's. The average
  team gives up 2.3 points, about one first down a season; the highest gives up 5.2.
  - The write-up put it as "on 3rd & 1-2 runs convert 72% and passes 56%". A third of that gap is distance: passes
    are an eighth of the calls with 1 to go and a third with 2. At the same distance, 3rd and 4th down together,
    runs convert 78.2% against 61.5% with 1 to go (16.7 points, standard error 2.4) and 60.7% against 53.7% with
    2 to go (7.0, standard error 2.1). Those two gaps are the charges, refitted each build.
  - With 1 to go the gap holds on 3rd down and on 4th (16.9, 16.2), in neutral situations and outside them (17.6,
    16.0) and within teams, each team's passes against its own runs (15.8). At the goal line it is gone (3.9 on 35
    pass plays). With 2 to go it is thinner within teams (3.6) and in neutral situations (4.8), and it does not
    show in EPA, because a pass that converts gains more. So the tax is mostly a tax on throwing with a yard to go,
    and it counts first downs, not yards.
  - League gaps, not the team's own: a team's own gap rests on about 34 runs and 9 pass plays and is noise (odd
    games against even games it correlates 0.01). The pass rate itself is about half noise at 43 snaps (51% in the
    noise table; odd against even games it correlates 0.32).
  - The write-up's second-down version (2nd & 1-3: 68% against 55%) is left out. Those passes convert less often
    but give up nothing in expected points (+0.04 EPA per play either way), because a miss leaves third and short.
- **Third-down luck.** Conversion rate minus 6.9 + 0.756 x the mean of run and pass success on 1st and 10, a line
  refitted across FBS each build. Chance alone is 42% of the spread in third-down rates.
- **Boom.** EPA per play minus (0.0201 x success % - 0.808), also refitted each build.
- **Mix and execution.** Against the average FBS team's share and EPA at each of the four throw depths: mix =
  sum of (share - league share) x league EPA, execution = sum of share x (EPA - league EPA). They add up to the
  team's edge on charted throws (asserted). The write-up used the 76 power-set teams as the league because that
  was all it had read; this uses all 138, which shifts execution by about 0.04. The Passing view prints that
  average team under the table: the mean of the 138 teams' share, EPA and completion rate at each depth.
- **Behind-line cost.** Share of throws at or behind the line times (EPA on the team's other throws minus EPA on
  those). The write-up calls it a "screen tax"; it is not named that here because those throws are screens, swing
  passes and checkdowns together, and a checkdown is not a choice.
- **Padded deep completion rate.** (completions + ballast x league rate) / (attempts + ballast), with the noise
  table's ballast for that stat (85 throws at 36.1% in 2026; the write-up used 90 at 36.8% from the power set).
- **Runner minus line.** Highlight yards minus line yards, each as standard deviations from the FBS mean.
- **Noise table.** For a rate, the binomial variance at each team's sample, averaged, over the variance seen across
  teams. Ballast = typical sample x noise / (1 - noise). It treats plays as independent and counts schedule
  differences as signal, so real noise is somewhat higher.
- **Carry-over table.** For each pair of consecutive seasons since 2004 (22 pairs, teams with 8+ games in both),
  how closely a stat repeats and how much of next year's win % it explains, averaged over pairs. Margin (0.61,
  0.32) and non-garbage margin (0.59, 0.30) carry best, win % less (0.53, 0.28), luck not at all (0.05, 0.01).
  The write-up tested one pair and concluded the non-garbage margin was the one number to carry forward; over 22
  pairs plain margin does slightly better (non-garbage margin wins in 6 of 22), and both beat the record. The
  luckiest fifth of teams fell from 64% of games won to 55% the next year, the unluckiest rose from 41% to 51%.
- **Checked:** all 37 derived columns of the write-up's CSV against this output for the teams it covered: within
  display rounding everywhere except the three reference changes above (execution, padded deep rate, runner minus
  line) and its estimated deep attempts, which are off by up to 8 where a team has uncharted throws. The short-yardage
  snaps, pass rates and tax were recounted for all 138 teams straight from the play-by-play file (5,900 snaps,
  1,275 pass plays) and match.
- **Weak spots:** one season of data behind every fitted line and the par table. Nothing is adjusted for opponent.
  The write-up's guess that Colorado State's +0.26 EPA per play was a scoring error was checked and is wrong: that
  offense scored 33 points a game, and the figure is still +0.19 without its ten best plays.

## Who played, and what an absence costs

Built by `pipeline/availability.py` for the "Who played" block on team pages and the season post-mortems.

- **Played or out.** A player played a game when its box score has a passing, rushing, receiving or defensive
  line for him, or when the play-by-play names him as passer, runner or receiver on a snap. Otherwise he was out.
  The second test matters: of the lead receivers with no box-score line in 2025-26, 38% were on the field and held
  without a catch. Offensive linemen never have a line, a defender without a tackle looks absent, and defensive
  lines are complete only from 2024, so only quarterbacks, runners and receivers are flagged. Neither source says
  why a player was out: injury, benching and suspension look alike.
- **Established starters.** Quarterback: the same player led the team in pass attempts, with at least half of
  them, in each of its two previous games; `led` counts the straight games he had led. Lead runner: the
  season-to-date leader in carries among players with fewer than 10 pass attempts, with at least 30% of the
  carries, after two games or more, who played the game before. Lead receiver: the season-to-date leader in
  receiving yards with at least 20% of them, same conditions. The rules were written down on 2026-12-03 before any
  result was looked at.
- **The cost.** Every game between FBS teams in 2015-2025 (8,295 games) has the Power Model's projection as it
  stood before kickoff, made with the published weights. The miss (final margin minus projection, standard
  deviation 15.9 points) is regressed on an indicator for each kind of game, home side minus away side, in one
  least-squares fit with robust standard errors, so a game without both the quarterback and the lead runner is not
  charged twice. A quarterback's first game out gets a straight line in `led`, capped at 8, a form chosen
  beforehand. Only finished seasons go in, as with the Power Model's weights, and it is refitted once a year.
- **What it found** (points against the projection, ± one standard error, team-games in brackets):
  - First game without the established quarterback, regular season (737): -0.2 ± 0.8 after two straight games
    led, -1.6 ± 0.6 after four, -2.9 ± 0.7 after six, -4.3 ± 1.1 after eight or more. As one number -1.7 ± 0.6,
    and the two halves of the seasons agree (2015-2021 -1.7 ± 0.8, 2022-2025 -1.8 ± 0.9). In bins, as a check:
    -0.8 ± 0.8 (2-3 games led, 356), -0.8 ± 1.3 (4-5, 179), -3.9 ± 1.5 (6-7, 95), -4.4 ± 1.5 (8+, 107).
  - The quarterback out of a bowl or playoff game: -8.3 ± 1.9 (71).
  - Later games of the same absence: +0.5 ± 0.5 (1,219). By then the ratings have caught up.
  - Lead runner, first game out: -0.6 ± 0.6 (741). Lead receiver, first game out: -0.2 ± 0.7 (608). Neither can
    be told from zero.
  - A lead receiver who plays and is held without a catch: -3.1 ± 1.1 (237), which says more about the game than
    about him.
- **Yardstick.** The same regression on the closing line's distance from the projection shows how much of an
  absence the market had priced: -1.4 points for a quarterback's first game out after four games led, 0.3 more
  for each further game, and -4.2 ± 0.7 for a bowl. The line in the feed may predate late news, so these are
  floors. The line is never an input.
- **Changes inside a game.** One of the team's quarterbacks took the game's first dropback and none in the later
  half of the team's dropbacks (10 or more), in a game the team did not win by 21 or more. No cost is attached.
  When a starter throws fewer than half his team's passes the game misses its projection by -7.1 ± 0.7 (607), but
  starters are pulled because games are going badly, so that is not what the change cost. In 2026 the rule
  flags 61 games; in 44 of the 58 that had a game after them, the quarterback was out of the next one.
- **A correction.** After the first fit, "played" was made to mean what the first bullet says. Until then a runner
  or receiver whose only line was a tackle counted as out, and one held without a catch or a line counted as not
  having played the game before. The refit moved the quarterback line by at most 0.1 anywhere (two events
  fewer) and the lead receiver's first game from -0.21 to -0.20 (601 events to 608), and left the lead runner's at
  -0.62. In the 2026 file it removed one flag and added four.
- **Checked against reports.** Florida 2026: the rules flag Aaron Philo out at Texas, a change inside the Georgia
  game and Vernell Brown III out from the Missouri game on. The AP reported a throwing-shoulder injury for Philo
  late against South Carolina, his benching in the second quarter against Georgia, and a knee sprain for Brown
  against Ole Miss. The file's projections reproduce the published model: an average miss of 12.24 over the 607
  FBS games of weeks 4-13, as on the model page (12.236 against 12.238; the file rounds each game).
- **Weak spots.** An average over hundreds of team-games says little about one player: a single game lands about
  16 points from its projection on its own. Absences are not random. A quarterback is often lost in a game that
  is already going badly (the game before a first absence averages about 6 points under its projection), and
  benchings are mixed in with injuries. The outcomes of 2022-2025 used here are the Power Model's held-back
  seasons; this was the third look at them, for measurement and not to tune the model.

## Featured FCS teams

The feeds behind the site hold FBS games only: of Lamar's twelve 2026 games they have one, the loss at Louisiana.
`pipeline/fcs_fetch.py` downloads ESPN's own data for a team named in `data/manual/fcs_teams.json` (its schedule for
each listed season, the box score and play-by-play of every game this season, and each week's polls), and
`pipeline/fcs_team.py` builds its page from them. Lamar was added on 2026-12-03, three days after NIU named its
head coach, Pete Rossomando, as its next coach.

- **Records and results** come from ESPN's schedule. Past seasons' records are also entered by hand with their
  sources and the build stops if the two disagree. Conference games are the ones ESPN marks as such.
- **Box numbers** are ESPN's team box scores, summed, for the team and for its opponents. As in any college box
  score, a sack is a rushing attempt and its yards come off the rushing total.
- **Plays.** ESPN's play-by-play for these games is the stat crew's text with a play type, without the FBS feed's
  ready-made flags. A play is classified from its type, and from the first thing the text says happened when the
  type is ambiguous (a fumble, a play wiped out by a penalty). Kneel-downs, spikes and snaps charged to the team
  are left out and penalty-wiped plays count for tendencies but not for success, as in the FBS tables. The
  tendency and success columns are then produced by the same functions as the FBS tables (`tendencies._row`,
  `downs._row`), so the definitions cannot drift apart. "Pass+/-" compares the team with what FBS offenses do on
  the same downs and distances.
- **Entries ESPN corrected and left in place.** When a stat crew fixes a play, ESPN keeps the old entry beside the
  new one. The old one starts "0 yards from the end zone". Such an entry is dropped when a corrected twin sits
  within two places of it (same quarter, offense, down, distance and player); one with no twin is kept as a real
  play with a bad yard line. In Lamar's season this removes six entries: five in the Louisiana game (four passes and a
  kickoff) and a kickoff at Nicholls. Only the four passes affect a number on the page.
- **No EPA.** cfbfastR computes expected points only for the games in its feed.
- **Poll.** The FCS Coaches Poll is the only FCS poll in ESPN's data. The Stats Perform poll and the playoff seed
  are not in it; the seed is entered by hand.
- **Checked:** against the box scores of all 24 team-games, pass attempts counted from the plays match exactly in
  21 and are one short in three; third-down attempts are within one in all 24 and conversions in 23; runs plus
  sacks are within three of the box's rushing attempts, which also count kneel-downs and team snaps. Season
  records for 2023-2025 (6-5, 7-5, 8-5) match the hand-entered ones. Quarter scores add up to the finals.
- **Against the FBS feed.** The Louisiana game is in both sources. Counted here it has 131 called plays and 66
  pass plays; the site's own cache has 133 and 68. The difference is two of the corrected entries, which the FBS
  feed keeps (it fills in their yard line, so they no longer look wrong) and this build drops. The box score sides
  with this build: pass attempts match it exactly for both teams. So the FBS tables carry a few double-counted
  plays in games whose play-by-play was corrected; how many across the season has not been measured.
- **Weak spots:** an FCS schedule, so nothing here compares with the FBS numbers on the rest of the site. The
  clock in this play-by-play is coarse, so "the last two minutes of the half" in the neutral-situation rule is
  approximate. Drive results are ESPN's labels.

## Home, away and neutral

- Site comes from the feed's neutral-site flag. Ten games are neutral: North Carolina-TCU, Auburn-Baylor,
  Louisville-Ole Miss, Notre Dame-Wisconsin, Arizona State-Kansas, Virginia-West Virginia, Oklahoma-Texas,
  Florida-Georgia, Navy-Notre Dame and Central Michigan-Eastern Michigan.
- The build checks that each team's home, away and neutral rows add up to its season totals in every
  category.

## Rounding

Shares are stored to four decimals and point values to two. Ranks are computed before rounding. A value
that sits exactly on a rounding boundary can differ by one unit in the last place from the Excel workbook
(one such case was found: Nevada's home average lead, 0.99 against 1.00).

## Timing caveats

- As of the 2026-12-01 refresh: games through Saturday Nov 28 (the regular season is complete apart from the
  conference championship games and Army-Navy), AP poll of Nov 29, CFP ranking of Dec 1 (which covers games through
  Nov 28), ESPN FPI as ESPN updated it on Dec 1. The CFP ranking is the newest poll again, so "currently ranked"
  uses it.
- A committee ranking never reflects games played after its cutoff. The Nov 17 ranking, for example, had UCLA
  fourth at 10-0 while the data already showed 10-1.
- The final CFP ranking and the bracket are due on Selection Day, Sunday Dec 6. A new AP poll follows each weekend.
- **When the poll feed trails a release**, the committee's ranking is entered by hand in
  `data/manual/published.json` from collegefootballplayoff.com and checked against ESPN's rankings data; the build
  uses it until the feed has that week and then compares the two. The Nov 24 ranking was entered this way, and the
  feed's copy, when it arrived, matched. The Dec 1 ranking was written by `pipeline/fetch_polls.py` from ESPN's
  rankings data on the night of the release and checked against the committee's article: the same 25 teams in the
  same order, covering games through Nov 28. The AP poll works the same way (the Nov 29 poll was entered by hand from
  ESPN's rankings data and checked against the AP's own article).
- **EPA is revised upstream.** cfbfastR recomputes expected points as the season goes, so a refresh can change the
  EPA of plays from months ago. The 2026-12-01 refresh changed nearly every play's EPA a little while the play
  counts barely moved (none in the down-and-distance tables, two more pass attempts and one more run in the passing
  and rushing tables). Across FBS offenses, EPA per play moved by
  at most 0.011 (average 0.064 to 0.062), the old and new values correlate 0.999, and no team moved more than 8
  places by it. EPA figures quoted in this document date from the build they were written for.
- **ESPN FPI, strength of record and strength of schedule** come from the newer of two copies of ESPN's data: the
  weekly snapshot in cfbfastR-cfb-data and ESPN's own FPI page data, which is refreshed daily. `resume.json` records
  the date (`fpi_as_of`) and which copy was used (`fpi_source`).

## Past seasons (2020-2025)

Built by `pipeline/history.py` for the team pages, with the 2026 definitions and these changes:

- **Games:** regular season and postseason (bowls, playoff). All-star and exhibition games are left out. FBS teams
  are the teams ESPN flags as FBS that belong to an FBS conference that season (this drops all-star squads that the
  flag also catches); for 2024 that set matches ESPN's standings exactly.
- **Conferences:** ESPN's team feed gives some teams their current conference in old seasons (Utah, TCU and BYU in
  the 2010 "Big 12"). Each team's conference comes instead from cfb_schedules, the conference it played most
  regular-season games under; that corrected 124 team-seasons in 2004-2012. Power conferences: the BCS
  automatic-qualifier conferences through 2013 (Big East, and the American in 2013), Power 5 2014-2023, Power 4 after.
- **Missing games:** the raw 2022 schedule has no week 3 or week 12 games (137 games). They are filled from
  `cfb_schedules` (same ESPN game ids) with quarter scores from `linescores`; all 137 have quarter scores that add up.
  Where both sources have a game they agree on every score but one.
- **Checks:** every FBS team's record in every season equals the record computed from `cfb_schedules`; 2024 records
  equal ESPN's standings feed for all 134 teams. Spot checks: Alabama 2020 13-0, Georgia 2022 15-0, Michigan 2023
  15-0, Ohio State 2024 14-2, Indiana 2025 16-0.
- **AP:** "ranked at least once" spans the preseason poll through the final post-bowl poll. The 2025 feed lacks the
  preseason poll; it is recovered from week-1 game ranks, as for 2026.
- **Talent:** 247Sports Team Talent Composite, read from 247's page for each season on 2026-11-22 and re-ranked among
  that season's FBS teams (2020-2023 pages include FCS schools). The pages' "last updated" dates vary (2020: Nov 9,
  2021: Oct 4, 2022: Dec 4, 2023: Sep 18, 2024: Aug 27, 2025: Aug 27). Teams 247 does not list (Air Force, Army and
  Navy in some years) have no rank and count as 76+.
- **Game control:** same method. Games without play-by-play (at most about 4% of team-games, 2021) are left out of
  the time shares; `control_games` says how many games a team's numbers use. One 2024 game with quarter scores that
  do not add up is skipped.
