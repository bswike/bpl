import { fmtDate, useCfb } from './data';
import { Status } from './ui';

export default function About() {
  const { data, error } = useCfb('meta');
  if (!data) return <Status error={error} />;
  const m = data.meta;
  const cal = m.model.calibration_vs_cfp_committee;
  return (
    <div className="prose">
      <h2>About these numbers</h2>

      <h3>As of</h3>
      <ul>
        <li>Games: {m.completed_games} completed regular-season games through {fmtDate(m.games_through, true)}, {m.fbs_teams} FBS teams.</li>
        <li>AP poll: released {fmtDate(m.ap_poll.released, true)} ({m.ap_poll.polls_this_season} polls this season, preseason included).</li>
        <li>CFP committee ranking: released {fmtDate(m.cfp.released, true)}. It was made before any later games.{m.cfp.next_release ? ` Next release ${fmtDate(m.cfp.next_release, true)}.` : ''}</li>
        <li>247Sports Team Talent Composite: last updated {fmtDate(m.talent.last_updated, true)}. It ranks roster talent before the season and does not change during it.</li>
      </ul>

      <h3>Definitions</h3>
      <dl>
        <dt>Opponent AP-ranked at least once this season</dt>
        <dd>
          The opponent appeared in any 2026 AP Top 25, from the preseason poll through the latest one ({m.ap_poll.teams_ranked_this_season} teams). It counts
          for every game against that team, whatever its rank on game day. This is not “ranked at kickoff”. FCS opponents count as never ranked.
        </dd>
        <dt>Opponent ranked in the latest poll</dt>
        <dd>
          The opponent is ranked in the most recent poll: the AP poll or the CFP committee ranking, whichever was released
          last (now the {m.latest_poll.poll === 'CFP' ? 'CFP ranking' : 'AP poll'} of {fmtDate(m.latest_poll.released, true)}). It counts for every game
          against that team, whatever its rank on game day. For past seasons the last poll is the final, post-bowl AP poll.
        </dd>
        <dt>Resume Builder</dt>
        <dd>
          Each game earns points: a win starts at +1, a loss at −1, and your answers add or take away from that. Ranked
          wins count more the higher the opponent was ranked; wins over bad teams count less the worse their record, and home losses and late-season losses cost extra. Margin is scored in bands (1-3 points, one score, two scores, 17+), so close losses hurt less and blowouts count more. Schedule credit rates opponents by SRS (margin adjusted for
          who they played), so a good record in a weak conference doesn’t pass for a strong opponent. A win is always worth at least +0.25 and a loss always costs
          at least 0.5, so no loss outscores a win. Scores are put on the number of games a typical team has played, so an extra game
          neither helps nor hurts. “Starting QB” is the passer who led a
          team in attempts in most of its games.
        </dd>
        <dt>Talent tiers</dt>
        <dd>The opponent’s rank in the 247Sports Composite: 1-25, 26-50, 51-75, 76+. FCS opponents are in 76+.</dd>
        <dt>Rk</dt>
        <dd>
          1-25 are the latest AP Top 25. The next spots go to the other teams receiving AP votes, by points. The remaining spots are filled by this site’s
          model and marked <span className="proj">p</span>. Those are an estimate, not a published ranking.
        </dd>
        <dt>Model*</dt>
        <dd>
          {m.model.blend.colley} × Colley rating (schedule-adjusted wins and losses) + {m.model.blend.srs} × a simple rating system on scoring margin capped at{' '}
          {m.model.margin_cap} points (opponent-adjusted, with a fitted home edge of about {m.model.fitted_home_edge_points.toFixed(1)} points), both as z-scores.
          On the games the committee had seen for its week {cal.committee_week} ranking, the model’s top 25 included {cal.committee_teams_in_model_top25} of the
          committee’s 25. Treat it as a rough guide. It rewards margin and schedule more than voters do.
        </dd>
        <dt>Power Model</dt>
        <dd>
          This site’s projection of the margin between any two FBS teams (<code>/cfb/model</code>). Every game gives four numbers:
          final margin capped at 35, average lead, early-down success-rate margin and explosive-play margin. Each gets an
          opponent-adjusted rating from the games played so far, preseason numbers (the last three seasons, 247 talent rank, program
          history, returning production) fill in what the games have not shown yet, and one least-squares fit on 2015–2025 sets every
          weight. Tested out of sample on every season since 2022 it is a little less accurate than the closing betting line, which
          it never uses (the numbers are on the model page). The situational and pass-depth tables beside it, and the common-opponents comparison on
          matchup pages, are descriptive and not part of a rating. Projections are this site’s estimates, not betting lines.
        </dd>
        <dt>Game control</dt>
        <dd>
          Lead% / Tied% / Trail%: share of the 3,600 seconds of regulation spent ahead, level or behind, across all games. AvgLead: scoring margin averaged
          over every second of regulation. NG Marg: margin counting only points scored outside garbage time (lead of 38+ in Q2, 28+ in Q3, 22+ in Q4).
          Overtime counts toward margins but not time shares.
        </dd>
        <dt>Comebacks and blown leads</dt>
        <dd>Wins after trailing by 10 or more, and losses after leading by 10 or more.</dd>
        <dt>Home / away / neutral</dt>
        <dd>Neutral-site games are their own split, so a team’s three rows add up to its season.</dd>
        <dt>Passing by throw depth</dt>
        <dd>
          Depth is air yards: how far past the line of scrimmage the ball was caught or aimed. Interceptions are placed where
          the ball was picked off. The play-by-play does not say what kind of play it was, so “behind line” holds screens,
          swing passes and checkdowns together. Cmp+/- compares the completion rate with what an average FBS passer completes
          on throws of the same depth. EPA is per pass attempt, so sacks and scrambles are not in it. About 1 touchdown pass
          in 9 has no catch spot in the feed and is left out of the depth columns. Nothing is adjusted for opponent.
        </dd>
        <dt>Receivers</dt>
        <dd>
          The passing tables’ throws, counted by who was thrown to. A target is a pass attempt whose play text names the
          receiver. An interception names the defender who caught it, never the intended receiver, and about 1 incompletion
          in 20 names nobody (spikes, and throws the stat crew gave no receiver for), so those are nobody’s target; that is
          why a receiver’s EPA per target runs
          higher than his quarterback’s EPA per attempt. Tgt% is his share of the team’s targets in the games he was
          targeted in. Catch+/- compares his catch rate with how often an average target of the same depth is caught.
          Position is the feed’s roster label. Nothing is adjusted for opponent or for who was throwing.
        </dd>
        <dt>Rushing</dt>
        <dd>
          A run is a rush with a ball carrier: sacks, kneel-downs and snaps charged to the team are not counted, so attempts
          are lower than the box score’s. Success means the run gained 50% of the yards to go on first down, 70% on second,
          all of them on third or fourth, or scored. Line yards credit the blocking (losses at 120%, yards 0-4 in full, yards
          5-10 at half); highlight yards are what the runner added past that on runs of 4 or more. Short yardage is third or
          fourth down with 2 or fewer to go, or goal to go from the 2 or closer. Quarterback runs are scrambles and designed
          runs together. The play-by-play does not say what kind of run it was, and its left/middle/right mark follows the
          home stat crew more than the offense, so neither is shown. Nothing is adjusted for opponent.
        </dd>
        <dt>Sacks</dt>
        <dd>
          Sack% is sacks per pass play: pass attempts plus sacks, on plays that stood. The play-by-play does not mark
          scrambles, so a scramble is a run and not a pass play here. Sacks are counted as official scoring counts
          them, so intentional grounding is one. Sack+/- compares the rate with what an average team has
          on the same downs and distances, since sacks come about twice as often on third and long as on first down.
          Defenders are credited as the play text names them, half each on a shared sack. The feed charts no pressures,
          blitzes or blocking, and the QB hurries its stat crews note follow the stadium rather than the defense, so they
          are not shown; a sack rate says how often a pass play ended in a sack, not why. Nothing is adjusted for opponent.
        </dd>
        <dt>Run/pass tendencies</dt>
        <dd>
          A called play is a pass attempt or a sack, or a run with a ball carrier; spikes and kneel-downs are left out. The
          play-by-play does not mark scrambles, so a called pass that ended in a scramble counts as a run: the split is what
          happened, not what was called. A play wiped out by a penalty counts when the play text still describes it. Neutral
          situations are quarters 1-3 with the score within 14 and outside the last two minutes of the half, where the score
          and the clock barely change the mix. Pass+/- compares the pass rate with what FBS offenses as a whole do on the same
          downs and distances. A cell is shaded when it sits at least 5 points from the FBS average and further than chance
          alone would put it (twice the sampling error); cells with fewer than 10 plays are greyed and never shaded. Go% is
          the share of fourth downs the offense went for instead of kicking. Shotgun is the stat crew’s tag on each play.
          Nothing is adjusted for opponent.
        </dd>
        <dt>Down &amp; distance</dt>
        <dd>
          How often a play succeeds in each down-and-distance spot, for runs and for pass plays. A play succeeds when it
          gains 50% of the yards to go on first down, 70% on second, all of them on third or fourth, or scores; on third and
          fourth down that is a conversion. A pass play is a pass attempt or a sack, so sacks count against the offense here,
          which they do not in the Passing page’s per-attempt numbers; a scramble counts as a run. Plays wiped out by a
          penalty are not counted, and a first down handed over by a penalty is not a success. Fourth downs are only the
          ones the offense went for. The defense table shows what opposing offenses did, so lower is better. Every snap
          counts, whatever the score, and nothing is adjusted for opponent.
        </dd>
        <dt>Signals</dt>
        <dd>
          Numbers worked out from the other tables. Played-like wins are what a team’s non-garbage margin and its time in
          the lead predict, on a curve where ten points of margin a game multiply the odds of a win by about 2.7; luck is
          wins minus that, and across 22 seasons it has not carried into the next year. Par is this season’s win rate for
          a roster of one talent tier against another, summed over a schedule. The first-down leak is the gap between pass
          and run success on 1st and 10 times how often the offense calls the worse one. The short-yardage pass tax
          charges each pass play on 3rd or 4th down with 1-2 to go the FBS gap between run and pass conversion at that
          distance, spread over the team’s short-yardage snaps; a team’s own gap is too noisy to use, and most of the
          charge falls on throws with a yard to go. Net 10+ swings is comeback wins from 10 or more down minus blown leads
          of 10 or more, a quick check on luck. Third-down luck and boom are what
          is left of the third-down rate and of EPA per play after what first-down success and success rate predict. Mix
          and execution split passing EPA into where a team throws and how well. Behind-line cost is what throws at or
          behind the line give up against a team’s other throws; they are screens, swing passes and checkdowns together,
          and a checkdown is not a choice. The Trust view shows, for each rate, how much of the spread between teams
          chance alone would produce, and how well each season-level number has carried into the next season.
        </dd>
        <dt>Season matchup (game pages)</dt>
        <dd>
          A game between two FBS teams this season has a matchup view: the box score page’s “Season matchup” link for a
          game already played, and the whole page for one still to come (reached from the projected spread or the
          “matchup” link on a team page). It sets each team’s offense beside the other’s defense, using the same strips as
          the team pages, with game control and record against play side by side, each offense’s run/pass tendencies and,
          at the end, the two offenses’ signals side by side. The numbers cover the
          whole season to date, so for a game already played they include that game. Nothing is adjusted for opponent, and
          the projected spread is this site’s model, not a betting line.
        </dd>
        <dt>FCS teams (Lamar)</dt>
        <dd>
          The site covers the FBS. An FCS team gets a page when there is a reason to look at it: Lamar is here because
          Northern Illinois hired its head coach on Nov 30, 2026. Such a team is not rated or ranked against FBS teams. Its
          page is built from ESPN’s box scores and play-by-play of its own games, with the same run/pass and success
          definitions as the FBS pages and no EPA, plus facts about the coach from the sources listed on the page.
        </dd>
        <dt>Matchups</dt>
        <dd>
          The games still to be played, each with this site’s projected spread and a link to its matchup view, and a
          builder that sets any two FBS teams against each other the same way. A matchup of two teams that are not
          scheduled to meet is only their season numbers side by side: it is not a prediction.
        </dd>
        <dt>AP by week (team pages)</dt>
        <dd>
          The team’s rank in each AP poll of the season, from the preseason poll (Pre) to the latest. NR marks the
          weeks it was not ranked. A team that was never ranked has no line.
        </dd>
        <dt>Column guide and stat guide</dt>
        <dd>
          Under each table and each group of strips, a list of what every column or stat means. It is the same wording
          as the notes that appear when a mouse rests on a heading, for readers on a phone.
        </dd>
        <dt>Stat profile (team pages)</dt>
        <dd>
          One strip per stat. Every tick is an FBS team placed by its value, the dark line is the median team and the dot is
          the team whose page it is, in its own colour (darkened where the colour is too pale to see). Strips run from worse
          to better, so on defense, where the numbers are what opponents did, the low values sit on the right. Stats with no
          better end, such as how deep a team throws or how often it passes, run from less to more. The rank counts 1 as
          best, or as most for those style stats; ties share a rank. The numbers are the same ones as on the Game Control,
          Down &amp; Distance, Passing, Rushing and Tendencies pages, and the Signals section under them charts the team’s
          numbers from the Signals page the same way.
        </dd>
        <dt>Who played (team pages)</dt>
        <dd>
          The team’s regulars game by game, from box scores and the play-by-play. A player with no line in a box score and no
          snap that names him is counted as out; neither source says why, so injuries, benchings and suspensions look alike.
          Flagged are games without an established quarterback (he had led the team in passes two games running), lead runner
          or lead receiver, and quarterback changes inside a game. The typical cost beside a flag is the average result against
          this site’s projection in the first game without such a starter, 2015–2025: about 2 points for a quarterback (near 0
          after two straight games led, about 4 after eight or more) and too close to zero to call for a runner or receiver.
          It is an average over hundreds of teams, not a player’s value and not a betting line. Offensive linemen never appear,
          and a defender without a tackle looks the same as one who did not play.
        </dd>
      </dl>

      <h3>Past seasons (team pages)</h3>
      <p>
        Each team page has a season row and a season-by-season table for 2004-2025, built with the same definitions,
        with three differences that suit a finished season:
      </p>
      <ul>
        <li>Bowl and playoff games count. Records are full-season records, and the postseason record is shown separately.</li>
        <li>“AP-ranked at least once” covers every AP poll of that season, preseason through the final post-bowl poll. “Ranked in the latest poll” uses that final post-bowl AP poll, the season’s last poll.</li>
        <li>AP Final and CFP are the final AP poll and the final committee ranking. Talent is the 247Sports composite rank among that season’s FBS teams. 247 does not list some service academies in some years; they count as 76+.</li>
      </ul>
      <p>
        ESPN’s 2022 schedule feed is missing weeks 3 and 12; those games come from a second ESPN-derived schedule in the
        same data repositories. Every past record was checked against that second source, and the 2024 records against
        ESPN’s standings. A few games (at most about 4% in a season) have no play-by-play, so game-control numbers for
        those seasons use the games that do.
      </p>

      <h3>How the score timeline was rebuilt</h3>
      <p>
        ESPN play feeds have plays out of order and scores that go backwards. Each game’s timeline is rebuilt quarter by quarter and anchored to the official
        quarter scores. In {m.game_control.games_with_untimed_points} games, {m.game_control.untimed_points} points could not be timed within their quarter
        and are placed at the quarter’s end.
      </p>

      <h3>Sources</h3>
      <ul>
        <li>Game results, play-by-play, AP and CFP polls: ESPN, via the sportsdataverse cfbfastR data repositories.</li>
        <li>
          Talent: <a href={m.talent.url} rel="noreferrer" target="_blank">{m.talent.name}</a>.
        </li>
        <li>AP “others receiving votes”: hand-entered from published AP results.</li>
      </ul>
      <p className="muted">Built {m.built_at_utc.replace('T', ' ').replace('Z', ' UTC')}. Not affiliated with ESPN, the AP, the CFP or 247Sports.</p>
    </div>
  );
}
