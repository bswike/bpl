import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get, list, put } from '@vercel/blob';
import production, { createHandler } from '../../api/family-letters.js';

vi.mock('@vercel/blob', () => ({ get: vi.fn(), list: vi.fn(), put: vi.fn() }));

const token = randomBytes(32).toString('base64url');
const handler = createHandler(createHash('sha256').update(token).digest('hex'));
const store = new Map();
const sample = () => ({id: randomUUID(), box: randomBytes(140).toString('base64')});

function request({body, headers, query, method = body ? 'POST' : 'GET', route = handler} = {}) {
  const req = { method, body, query, headers: {
    ...(method === 'POST' ? {origin:'https://swikle.com', 'content-type':'application/json'} : {}),
    authorization: 'Bearer ' + token, ...headers,
  }};
  return route(req, {
    headers: {}, setHeader(k,v) { this.headers[k] = v; },
    status(code) { this.code = code; return this; },
    end() { return this; }, json(value) { this.data = value; return this; },
  });
}

beforeEach(() => {
  store.clear();
  vi.resetAllMocks();
  put.mockImplementation(async (path, data) => {
    if (store.has(path)) throw new Error('Duplicate object');
    store.set(path, data);
    return {pathname: path};
  });
  get.mockImplementation(async path => {
    const data = store.get(path);
    return data && {statusCode:200, stream:new Response(data).body, blob:{size:data.length}};
  });
  list.mockImplementation(async ({prefix, cursor, limit}) => {
    const start = Number(cursor || '0');
    const entries = [...store.keys()].filter(path => path.startsWith(prefix)).sort();
    const blobs = entries.slice(start, start+limit).map(pathname => ({pathname, size:store.get(pathname).length}));
    return {blobs, hasMore:entries.length>start+limit, cursor:String(start+limit)};
  });
});

describe('Encrypted family letters', () => {
  it('requires the right capability and denies cross-origin requests and removal', async () => {
    expect((await request({route:production})).code).toBe(401);
    expect((await request({headers:{authorization:undefined}})).code).toBe(401);
    expect((await request({body:sample(), headers:{authorization:'Bearer '+'a'.repeat(43)}})).code).toBe(401);
    expect((await request({body:sample(), headers:{origin:undefined}})).code).toBe(403);
    expect((await request({headers:{origin:'https://example.org'}})).code).toBe(403);
    expect((await request({headers:{'sec-fetch-site':'cross-site'}})).code).toBe(403);
    expect((await request({method:'DELETE'})).code).toBe(405);
    expect((await request({body:sample(), headers:{'content-type':'text/plain'}})).code).toBe(415);
    expect(list).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it('rejects unrecognized fields, unsafe IDs, bad base64 and oversized envelopes', async () => {
    for (const bad of [{id:'../test'}, {box:'hello!'}, {box:'A'.repeat(40)+'?'},
      {box:'a'.repeat(81924)}, {plaintext:'must not be retained'}, {box:'AAAA'}]) {
      expect((await request({body:{...sample(),...bad}})).code).toBe(400);
    }
    expect(put).not.toHaveBeenCalled();
  });

  it('saves independent messages concurrently and returns no storage URLs or credentials', async () => {
    const first = sample(), second = sample();
    const saved = await Promise.all([first, second].map(body => request({body})));
    expect(saved.map(r => r.code)).toEqual([201,201]);
    expect(saved[0].data).toEqual({...first, createdAt:expect.any(String)});
    expect(store.size).toBe(2);
    const [path, record, opts] = put.mock.calls[0];
    expect(path).not.toContain(token);
    expect(JSON.parse(record)).toEqual(saved[0].data);
    expect(opts).toMatchObject({allowOverwrite:false, addRandomSuffix:false});
    const loaded = await request();
    expect(loaded.headers['Cache-Control']).toContain('no-store');
    expect(loaded.data.letters).toEqual(expect.arrayContaining(saved.map(r => r.data)));
    expect(loaded.data.letters).toHaveLength(2);
    expect(loaded.data.cursor).toBeUndefined();
  });

  it('handles a duplicate save idempotently, but rejects reuse of the ID with different bytes', async () => {
    const body = sample();
    const responses = await Promise.all([request({body}), request({body})]);
    expect(responses.map(r => r.code).sort()).toEqual([200,201]);
    expect(responses[0].data).toEqual(responses[1].data);
    expect((await request({body:{...sample(),id:body.id}})).code).toBe(409);
    expect(store.size).toBe(1);
    expect((await request()).data.letters[0]).toEqual(responses[0].data);
  });

  it('keeps a saved letter if storage accepted a write but timed out sending the confirmation', async () => {
    put.mockImplementationOnce(async (path,data) => {store.set(path,data);throw new Error('timeout');});
    const body = sample();
    const result = await request({body});
    expect(result.code).toBe(200);
    expect(result.data).toMatchObject(body);
  });

  it('returns a cursor for long journals and never truncates the result silently', async () => {
    const records = Array.from({length:41}, sample);
    await Promise.all(records.map(body => request({body})));
    const first = await request();
    expect(first.data.letters.length).toBe(40);
    const second = await request({query:{cursor:first.data.cursor}});
    expect(second.data.cursor).toBeUndefined();
    expect([...first.data.letters,...second.data.letters].map(l=>l.id).sort()).toEqual(records.map(l=>l.id).sort());
  });

  it('reports storage failures without leaking errors or reading untrusted locations', async () => {
    list.mockResolvedValueOnce({blobs:[{pathname:'https://example.invalid/'}]});
    expect((await request()).code).toBe(503);
    expect(get).not.toHaveBeenCalled();
    put.mockRejectedValueOnce(new Error('sensitive provider message'));
    const result = await request({body:sample()});
    expect(result.code).toBe(503);
    expect(result.data).toEqual({error:'letter_storage_unavailable'});
    await request({body:sample()});
    get.mockResolvedValueOnce(null);
    expect((await request()).code).toBe(503);
  });
});
