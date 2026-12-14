import React, { StrictMode, Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { Analytics } from '@vercel/analytics/react';
import { reloadOnStaleChunk } from './reloadOnStaleChunk.js';
import './index.css';

// Every section below is its own script file, so a page left open across a deploy would ask for files the new
// version no longer has. It reloads itself instead of going blank.
reloadOnStaleChunk();

// Lazy-load every section so visiting /cfb does not download FPL, Golf, or Calcutta bundles (and vice versa).
const App = lazy(() => import('./App.jsx'));
const Calcutta = lazy(() => import('./components/Calcutta.jsx'));
const GolfApp = lazy(() => import('./components/GolfApp.jsx'));
const MastersCalcutta = lazy(() => import('./components/MastersCalcutta.jsx'));
const Footie = lazy(() => import('./components/Footie.jsx'));
const Draft = lazy(() => import('./components/Draft.jsx'));
const Rounds = lazy(() => import('./components/Rounds.jsx'));
const CourseMap = lazy(() => import('./components/CourseMap.jsx'));
const GolfTrip = lazy(() => import('./components/GolfTrip.jsx'));
const CfbApp = lazy(() => import('./components/cfb/CfbApp.jsx'));
const TestPage = lazy(() => import('./components/TestPage.jsx'));

const DarkFallback = <div className="min-h-screen bg-slate-950" />;
const LightFallback = <div style={{ minHeight: '100vh', background: '#fff' }} />;

ReactDOM.createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Suspense fallback={DarkFallback}><App /></Suspense>} />
        <Route path="/fpl" element={<Suspense fallback={DarkFallback}><App /></Suspense>} />
        <Route path="/footie" element={<Suspense fallback={DarkFallback}><Footie /></Suspense>} />
        <Route path="/calcutta" element={<Suspense fallback={DarkFallback}><Calcutta /></Suspense>} />
        <Route path="/golf" element={<Suspense fallback={DarkFallback}><GolfApp /></Suspense>} />
        <Route path="/draft" element={<Suspense fallback={DarkFallback}><Draft /></Suspense>} />
        <Route path="/masters" element={<Suspense fallback={DarkFallback}><MastersCalcutta /></Suspense>} />
        <Route path="/rounds" element={<Suspense fallback={DarkFallback}><Rounds /></Suspense>} />
        <Route path="/golftrip/game" element={<Suspense fallback={DarkFallback}><GolfTrip gameOnly /></Suspense>} />
        <Route path="/golftrip/:tripId?" element={<Suspense fallback={DarkFallback}><GolfTrip /></Suspense>} />
        <Route path="/cfb/*" element={<Suspense fallback={LightFallback}><CfbApp /></Suspense>} />
        <Route path="/map" element={<Suspense fallback={DarkFallback}><CourseMap /></Suspense>} />
        <Route path="/test" element={<Suspense fallback={DarkFallback}><TestPage /></Suspense>} />
      </Routes>
    </BrowserRouter>
    <Analytics />
  </StrictMode>
);
