// A page that was loaded before a deploy still asks for that version's script chunks when the reader opens a lazily
// loaded section (/cfb, /golftrip, an FPL tab). The new deployment does not have them: the host answers with
// index.html, the import fails, and with no error boundary the page goes blank. Loading the page again picks up the
// new version, so that is what this does. Vite reports a chunk that failed to load as a `vite:preloadError` event.
//
// At most one reload a minute per tab: if the chunk is still missing after a reload (a broken deploy, a cached page),
// another reload would not help, and the error is left to show as it did before.

export const RELOAD_GAP_MS = 60_000;
const KEY = 'stale-chunk-reload-at';

/**
 * Whether this tab may reload now for a missing chunk; a yes records the time. storage: the tab's sessionStorage,
 * which survives the reload; now: milliseconds.
 */
export function claimReload(storage, now = Date.now()) {
  const last = Number(storage.getItem(KEY));
  if (last && Math.abs(now - last) < RELOAD_GAP_MS) return false;
  storage.setItem(KEY, String(now));
  return true;
}

/** Reload the page when a script chunk fails to load. win: the window (the tests pass their own). */
export function reloadOnStaleChunk(win = window) {
  win.addEventListener('vite:preloadError', () => {
    let go = false;
    try {
      go = claimReload(win.sessionStorage);
    } catch {
      // storage is blocked, so a reload could not be remembered: leave the error alone rather than risk a loop
    }
    if (go) win.location.reload();
  });
}
