import React from 'react';

// A small page that exists only to check that a commit pushed to main deploys to swikle.com.
// Safe to delete once that check is done.
const TestPage = () => {
  const loadedAt = new Date().toLocaleString();

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900 p-8 shadow-lg">
        <p className="text-xs uppercase tracking-widest text-cyan-400">Deploy check</p>
        <h1 className="mt-2 text-2xl font-semibold">swikle.com/test</h1>
        <p className="mt-4 text-slate-300">
          This page was added by Claude on December 14, 2026, to check that a commit pushed to
          the main branch starts a Vercel deploy. If you can read this, it worked.
        </p>
        <p className="mt-6 text-sm text-slate-500">Page loaded {loadedAt}</p>
      </div>
    </div>
  );
};

export default TestPage;
