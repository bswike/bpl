import { useEffect } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import About from './About';
import Downs from './Downs';
import Game from './Game';
import Passing from './Passing';
import Player from './Player';
import Resume from './Resume';
import Rushing from './Rushing';
import Signals from './Signals';
import Team from './Team';
import Tendencies from './Tendencies';
import { Control, Ratings } from './pages';
import { PageNav } from './ui';
import './cfb.css';

const NAV = [
  ['/cfb', 'Ratings', true],
  ['/cfb/control', 'Game Control'],
  ['/cfb/passing', 'Passing'],
  ['/cfb/rushing', 'Rushing'],
  ['/cfb/tendencies', 'Tendencies'],
  ['/cfb/downs', 'Down & Distance'],
  ['/cfb/signals', 'Signals'],
  ['/cfb/resume', 'Resume Builder'],
  // ['/cfb/about', 'About'], hidden from the nav for now; the page still works at /cfb/about
];

export default function CfbApp() {
  const { pathname } = useLocation();

  // The rest of the site paints a dark body; this section is plain white.
  useEffect(() => {
    const prev = document.body.style.backgroundColor;
    document.body.style.backgroundColor = '#fff';
    return () => { document.body.style.backgroundColor = prev; };
  }, []);

  useEffect(() => {
    if (!pathname.startsWith('/cfb/team/') && !pathname.startsWith('/cfb/game/') && !pathname.startsWith('/cfb/player/')) document.title = 'CFB 2026 Team Metrics';
  }, [pathname]);

  return (
    <div className="cfb">
      <header>
        <h1>
          <NavLink to="/cfb" end>CFB 2026 Team Metrics</NavLink>
        </h1>
        <PageNav pages={NAV} />
      </header>
      <main>
        <Routes>
          <Route index element={<Ratings />} />
          <Route path="control" element={<Control />} />
          <Route path="passing" element={<Passing />} />
          <Route path="rushing" element={<Rushing />} />
          <Route path="tendencies" element={<Tendencies />} />
          <Route path="downs" element={<Downs />} />
          <Route path="signals" element={<Signals />} />
          <Route path="resume" element={<Resume />} />
          <Route path="team/:id" element={<Team />} />
          <Route path="game/:gameId" element={<Game />} />
          <Route path="player/:id" element={<Player />} />
          <Route path="about" element={<About />} />
          <Route path="*" element={<Ratings />} />
        </Routes>
      </main>
      <footer>
        Data: ESPN via sportsdataverse cfbfastR · AP poll · CFP committee · 247Sports Team Talent Composite. Not affiliated
        with any of them.
      </footer>
    </div>
  );
}
