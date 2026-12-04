import { Suspense, lazy, useEffect } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { fmtDate, useCfb } from './data';
import { Control, Ratings } from './pages';
import { PageNav, Status, TeamJump } from './ui';
import './cfb.css';

// Lazy-load secondary /cfb pages so the Ratings landing page stays lightweight.
const About = lazy(() => import('./About'));
const Downs = lazy(() => import('./Downs'));
const FcsTeam = lazy(() => import('./FcsTeam'));
const FloridaPostmortem = lazy(() => import('./FloridaPostmortem'));
const FunModel = lazy(() => import('./FunModel'));
const Game = lazy(() => import('./Game'));
const IndianaPostmortem = lazy(() => import('./IndianaPostmortem'));
const LsuPostmortem = lazy(() => import('./LsuPostmortem'));
const Matchups = lazy(() => import('./Matchups'));
const Passing = lazy(() => import('./Passing'));
const Player = lazy(() => import('./Player'));
const PowerModel = lazy(() => import('./PowerModel.jsx')); // with its extension: on a Mac './PowerModel' finds powerModel.js
const Resume = lazy(() => import('./Resume'));
const Rushing = lazy(() => import('./Rushing'));
const Sacks = lazy(() => import('./Sacks'));
const Signals = lazy(() => import('./Signals'));
const Team = lazy(() => import('./Team'));
const Tendencies = lazy(() => import('./Tendencies'));

/**
 * A team page. The id is an FBS team's, or one of the few FCS teams with a page of their own (fcs/index.json). The
 * list is tiny and the search box in the header has usually loaded it already; without it every id is an FBS team's.
 */
function TeamRoute() {
  const { id } = useParams();
  const { data, error } = useCfb('fcs/index');
  useEffect(() => { import('./Team'); }, []); // fetch the usual page's script while the list loads
  if (!data && !error) return <Status />;
  return data?.['fcs/index'].some((t) => t.team_id === Number(id)) ? <FcsTeam /> : <Team />;
}

const NAV = [
  ['/cfb', 'Ratings', true],
  ['/cfb/control', 'Game Control'],
  ['/cfb/passing', 'Passing'],
  ['/cfb/rushing', 'Rushing'],
  ['/cfb/sacks', 'Sacks'],
  ['/cfb/tendencies', 'Tendencies'],
  ['/cfb/downs', 'Down & Distance'],
  ['/cfb/signals', 'Signals'],
  ['/cfb/model', 'Power Model'],
  ['/cfb/matchups', 'Matchups'],
  ['/cfb/resume', 'Resume Builder'],
];

export default function CfbApp() {
  const { pathname } = useLocation();
  const { data: metaData } = useCfb('meta');
  const meta = metaData?.meta;

  // The rest of the site paints a dark body; this section is plain white.
  useEffect(() => {
    const prev = document.body.style.backgroundColor;
    document.body.style.backgroundColor = '#fff';
    return () => { document.body.style.backgroundColor = prev; };
  }, []);

  useEffect(() => {
    if (
      !pathname.startsWith('/cfb/team/')
      && !pathname.startsWith('/cfb/game/')
      && !pathname.startsWith('/cfb/player/')
      && !pathname.startsWith('/cfb/matchups')
      && !pathname.startsWith('/cfb/model')
      && !pathname.startsWith('/cfb/lsu/')
      && !pathname.startsWith('/cfb/florida/')
      && !pathname.startsWith('/cfb/indiana/')
    ) {
      document.title = 'CFB 2026 Team Metrics';
    }
  }, [pathname]);

  return (
    <div className="cfb">
      <header>
        <div className="header-top">
          <h1>
            <NavLink to="/cfb" end>CFB 2026 Team Metrics</NavLink>
          </h1>
          <TeamJump />
        </div>
        <PageNav pages={NAV} />
      </header>
      <main>
        <Suspense fallback={<Status />}>
          <Routes>
            <Route index element={<Ratings />} />
            <Route path="control" element={<Control />} />
            <Route path="passing" element={<Passing />} />
            <Route path="rushing" element={<Rushing />} />
            <Route path="sacks" element={<Sacks />} />
            <Route path="tendencies" element={<Tendencies />} />
            <Route path="downs" element={<Downs />} />
            <Route path="signals" element={<Signals />} />
            <Route path="model" element={<PowerModel />} />
            <Route path="model/fun" element={<FunModel />} />
            <Route path="lsu/postmortum" element={<LsuPostmortem />} />
            <Route path="lsu/postmortem" element={<LsuPostmortem />} />
            <Route path="florida/postmortum" element={<FloridaPostmortem />} />
            <Route path="florida/postmortem" element={<FloridaPostmortem />} />
            <Route path="indiana/postmortum" element={<IndianaPostmortem />} />
            <Route path="indiana/postmortem" element={<IndianaPostmortem />} />
            <Route path="matchups" element={<Matchups />} />
            <Route path="resume" element={<Resume />} />
            <Route path="team/:id" element={<TeamRoute />} />
            <Route path="game/:gameId" element={<Game />} />
            <Route path="player/:id" element={<Player />} />
            <Route path="about" element={<About />} />
            <Route path="*" element={<Ratings />} />
          </Routes>
        </Suspense>
      </main>
      <footer>
        <Link to="/cfb/about">About &amp; methodology</Link>
        {meta?.games_through && ` · Games through ${fmtDate(meta.games_through)}`}
        {' · '}Data: ESPN via sportsdataverse cfbfastR · AP poll · CFP committee · 247Sports Team Talent Composite. Not affiliated
        with any of them.
      </footer>
    </div>
  );
}
