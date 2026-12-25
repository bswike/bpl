import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/family-access.js';

const example = 'a'.repeat(64);
function submit(challenge = example, { method = 'POST', ip = 'example', ...headers } = {}) {
  const req = { method, headers: {
    'content-type': 'application/json', origin: 'https://swikle.com',
    'x-vercel-forwarded-for': ip, ...headers,
  }, body: { challenge } };
  const res = {
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(n) { this.code = n; return this; },
    end() { return this; },
    json(data) { this.data = data; return this; },
  };
  return handler(req, res);
}
describe('Family access', () => {
  beforeEach(() => {
    vi.stubEnv('FAMILY_ACCESS_SECRET', 'test-only-first-secret'.repeat(3));
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', '');
    vi.stubEnv('VERCEL_ENV', 'test');
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });
  it('binds answers to this challenge and server secret without caching them', () => {
    const r = submit();
    expect(r.code).toBe(200);
    expect(r.headers['Cache-Control']).toContain('no-store');
    expect(r.data.answer).toMatch(/^[0-9a-f]{64}$/);
    expect(submit().data.answer).toBe(r.data.answer);
    expect(submit('b'.repeat(64)).data.answer).not.toBe(r.data.answer);
    vi.stubEnv('FAMILY_ACCESS_SECRET', 'test-only-second-secret'.repeat(3));
    expect(submit().data.answer).not.toBe(r.data.answer);
  });
  it('rejects unexpected input and cross-origin calls', () => {
    expect(submit('oops').code).toBe(400);
    expect(submit(example, { method: 'GET' }).code).toBe(405);
    expect(submit(example, { origin: 'https://example.org' }).code).toBe(403);
    expect(submit(example, { 'sec-fetch-site': 'cross-site' }).code).toBe(403);
    expect(submit(example, { 'content-type': 'text/plain' }).code).toBe(415);
  });
  it('fails closed without a configured secret', () => {
    vi.stubEnv('FAMILY_ACCESS_SECRET', '');
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'test-only-project-secret'.repeat(3));
    expect(submit().code).toBe(503);
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(submit().code).toBe(200);
  });
  it('limits rapid requests per client and allows retries later', () => {
    vi.useFakeTimers();
    for (let i = 0; i < 10; ++i) expect(submit(example, { ip: 'test1' }).code).toBe(200);
    expect(submit(example, { ip: 'test1' }).code).toBe(429);
    expect(submit(example, { ip: 'test2' }).code).toBe(200);
    vi.advanceTimersByTime(61_000);
    expect(submit(example, { ip: 'test1' }).code).toBe(200);
  });
});
