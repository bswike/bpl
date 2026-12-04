// Copy the CFB site tables from ../cfb/data/json into public/data/cfb for the /cfb pages.
//
//   node scripts/cfb-export.mjs
//
// Run after `python ../cfb/pipeline/build.py` (and `history.py` for past seasons). games.json and
// the history tables are split into one file per team so a team page only downloads its own data.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, '..', '..', 'cfb', 'data', 'json');
const HIST = join(here, '..', '..', 'cfb', 'data', 'history');
const BOX = join(here, '..', '..', 'cfb', 'data', 'box');
const PLAYERS = join(here, '..', '..', 'cfb', 'data', 'players');
const OUT = join(here, '..', 'public', 'data', 'cfb');

const read = (name) => JSON.parse(readFileSync(join(SRC, `${name}.json`), 'utf8'));
const write = (path, data) => writeFileSync(join(OUT, path), JSON.stringify(data));

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'games'), { recursive: true });
mkdirSync(join(OUT, 'history'), { recursive: true });

// Logos are school trademarks hosted by ESPN; the site does not show them, so leave them out.
const teams = read('team_summary').map(({ logo, logo_dark, ...rest }) => rest);
write('teams.json', teams);

for (const name of ['meta', 'top50', 'home_away_splits', 'ap_polls', 'ap_receiving_votes', 'cfp_rankings', 'upcoming', 'resume',
  'passing_offense', 'passing_defense', 'passing_players', 'rushing_offense', 'rushing_defense', 'rushing_players',
  'tendencies_neutral', 'tendencies_all', 'downs_offense', 'downs_defense',
  'receiving_players', 'sacks_offense', 'sacks_defense', 'sacks_passers', 'sacks_players', 'signals', 'power_model', 'eye_test', 'lsu_postmortem', 'florida_postmortem', 'indiana_postmortem']) {
  write(`${name}.json`, read(name));
}

// Per-team situational game ledger (offense + defense across 8 down-and-distance x run/pass buckets)
// split one file per team so matchup pages only download the two teams being compared (~4 KB each).
if (existsSync(join(SRC, 'situational_games.json'))) {
  const sit = read('situational_games');
  mkdirSync(join(OUT, 'sit'), { recursive: true });
  for (const [tid, games] of Object.entries(sit.teams)) {
    write(join('sit', `${tid}.json`), {
      season: sit.season,
      games_through: sit.games_through,
      buckets: sit.buckets,
      games,
    });
  }
}

// Who played (pipeline/availability.py): one file per team, each with the season's as-of date and the cost table.
if (existsSync(join(SRC, 'availability.json'))) {
  const { teams: availTeams, ...shared } = read('availability');
  mkdirSync(join(OUT, 'avail'), { recursive: true });
  for (const [tid, team] of Object.entries(availTeams)) write(join('avail', `${tid}.json`), { ...shared, ...team });
}

// Pre-merged stat-profile bundle so Team and Matchup pages fetch 1 compact file instead of 8 tables.
const { PROFILE_TABLES, buildProfileBundle } = await import(
  pathToFileURL(join(here, '..', 'src', 'components', 'cfb', 'profileStats.js')).href
);
const profileBundle = buildProfileBundle(Object.fromEntries(PROFILE_TABLES.map((name) => [name, read(name)])));
write('profile.json', profileBundle);

// Featured FCS teams (pipeline/fcs_team.py): fcs/index.json for the search box and links, and one file per team.
const fcsTeams = existsSync(join(SRC, 'fcs_index.json')) ? read('fcs_index') : [];
mkdirSync(join(OUT, 'fcs'), { recursive: true });
write(join('fcs', 'index.json'), fcsTeams);
for (const t of fcsTeams) write(join('fcs', `${t.team_id}.json`), read(`fcs_${t.team_id}`));

const byTeam = new Map();
for (const g of read('games')) {
  if (!byTeam.has(g.team_id)) byTeam.set(g.team_id, []);
  byTeam.get(g.team_id).push(g);
}
for (const [id, games] of byTeam) {
  games.sort((a, b) => a.date.localeCompare(b.date));
  write(join('games', `${id}.json`), games);
}

// ---- past seasons: history/<team_id>.json = { seasons: [...], games: [...] }, oldest season first
const readHist = (name) => JSON.parse(readFileSync(join(HIST, name), 'utf8'));
const hist = new Map();
const slot = (id) => {
  if (!hist.has(id)) hist.set(id, { seasons: [], games: [] });
  return hist.get(id);
};
for (const r of readHist('team_seasons.json')) slot(r.team_id).seasons.push(r);
for (const { team, team_id, ...g } of readHist('games.json')) slot(team_id).games.push(g);
for (const [id, h] of hist) {
  h.seasons.sort((a, b) => a.season - b.season);
  h.games.sort((a, b) => a.season - b.season || a.date.localeCompare(b.date));
  write(join('history', `${id}.json`), h);
}
write(join('history', 'meta.json'), readHist('meta.json'));
// one file per past season with every FBS team's row (no per-site detail), for the Ratings page season picker
const bySeason = new Map();
for (const { sites, ...r } of readHist('team_seasons.json')) {
  if (!bySeason.has(r.season)) bySeason.set(r.season, []);
  bySeason.get(r.season).push(r);
}
for (const [season, rows] of bySeason) write(join('history', `season_${season}.json`), rows);

// ---- box scores: one file per game, built by cfb/pipeline/boxscores.py
let boxes = 0;
if (existsSync(BOX)) {
  cpSync(BOX, join(OUT, 'box'), { recursive: true });
  boxes = readdirSync(BOX).filter((f) => f.endsWith('.json')).length;
}
// ---- player season totals and game logs, sharded by athlete id (also from boxscores.py)
if (existsSync(PLAYERS)) cpSync(PLAYERS, join(OUT, 'players'), { recursive: true });

// ---- Resume Builder agendas (answers that best serve one goal); ~1 minute of searching
const { buildAgendas } = await import('./cfb-agendas.mjs');
const agendas = buildAgendas(read('resume'));
write('resume_agendas.json', agendas);

console.log(`cfb-export: ${teams.length} teams, ${byTeam.size} game logs, ${hist.size} team histories, ${boxes} box score files -> ${OUT}`);
