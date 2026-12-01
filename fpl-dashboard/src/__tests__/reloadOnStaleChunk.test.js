import { describe, it, expect } from 'vitest';
import { RELOAD_GAP_MS, claimReload, reloadOnStaleChunk } from '../reloadOnStaleChunk.js';

const fakeStorage = () => {
  const kept = new Map();
  return { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => { kept.set(k, String(v)); }, kept };
};
/** A stand-in for window: fire(type) dispatches to the listeners, reloads counts location.reload() calls. */
const fakeWindow = (storage) => {
  const listeners = new Map();
  const win = {
    reloads: 0,
    addEventListener: (type, fn) => { listeners.set(type, [...(listeners.get(type) || []), fn]); },
    fire: (type) => (listeners.get(type) || []).forEach((fn) => fn({ type })),
    location: { reload: () => { win.reloads += 1; } },
  };
  Object.defineProperty(win, 'sessionStorage', { get: storage });
  return win;
};

describe('claimReload', () => {
  it('allows the first reload and remembers when', () => {
    const s = fakeStorage();
    expect(claimReload(s, 1_000_000)).toBe(true);
    expect([...s.kept.values()]).toEqual(['1000000']);
  });
  it('refuses another inside the gap and allows one after it', () => {
    const s = fakeStorage();
    claimReload(s, 1_000_000);
    expect(claimReload(s, 1_000_000 + 2_000)).toBe(false);
    expect(claimReload(s, 1_000_000 + RELOAD_GAP_MS - 1)).toBe(false);
    expect([...s.kept.values()]).toEqual(['1000000']); // a refusal does not move the clock
    expect(claimReload(s, 1_000_000 + RELOAD_GAP_MS)).toBe(true);
  });
  it('is not locked out by a stored time it cannot read, or one far in the future', () => {
    const s = fakeStorage();
    s.setItem('stale-chunk-reload-at', 'not a time');
    expect(claimReload(s, 5_000_000)).toBe(true);
    s.setItem('stale-chunk-reload-at', String(5_000_000 + 10 * RELOAD_GAP_MS)); // the clock was set back
    expect(claimReload(s, 5_000_000)).toBe(true);
  });
});

describe('reloadOnStaleChunk', () => {
  it('reloads when a chunk fails to load', () => {
    const win = fakeWindow(fakeStorage);
    reloadOnStaleChunk(win);
    expect(win.reloads).toBe(0);
    win.fire('vite:preloadError');
    expect(win.reloads).toBe(1);
  });
  it('does not reload again when the chunk is still missing after the reload', () => {
    const s = fakeStorage();
    const before = fakeWindow(() => s);
    reloadOnStaleChunk(before);
    before.fire('vite:preloadError');
    // the page after the reload: a new window, the same tab's storage
    const after = fakeWindow(() => s);
    reloadOnStaleChunk(after);
    after.fire('vite:preloadError');
    after.fire('vite:preloadError');
    expect([before.reloads, after.reloads]).toEqual([1, 0]);
  });
  it('ignores other events', () => {
    const win = fakeWindow(fakeStorage);
    reloadOnStaleChunk(win);
    win.fire('error');
    win.fire('unhandledrejection');
    expect(win.reloads).toBe(0);
  });
  it('leaves the page alone when storage is blocked, since it could not remember the reload', () => {
    const blocked = fakeWindow(() => { throw new Error('SecurityError'); });
    reloadOnStaleChunk(blocked);
    expect(() => blocked.fire('vite:preloadError')).not.toThrow();
    const full = fakeWindow(() => ({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } }));
    reloadOnStaleChunk(full);
    expect(() => full.fire('vite:preloadError')).not.toThrow();
    expect([blocked.reloads, full.reloads]).toEqual([0, 0]);
  });
});
