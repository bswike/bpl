// node --test scripts/family-letters.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, webcrypto } from 'node:crypto';
import { createLetterBook } from '../public/family-files/letters.js';

async function setup(t) {
  const key = await webcrypto.subtle.generateKey({name:'AES-GCM',length:256}, false, ['encrypt','decrypt']);
  const token = randomBytes(32).toString('base64url');
  const values = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = {
    setItem: (name,value) => { values.set(name,value); },
    removeItem: name => { values.delete(name); },
    getItem: name => values.get(name) ?? null,
  };
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  return {key, token, storage, values, book:createLetterBook(key,token)};
}

test('Draft snapshots are encrypted, serialized, and retained on failed writes', async t => {
  const {book, values, key, token, storage} = await setup(t);
  const data = {body:'Unfinished thought 🌙'};
  const first = book.keepDraft(data);
  data.body = 'A second thought';
  const second = book.keepDraft(data);
  await Promise.all([first,second]);
  assert.deepEqual(await createLetterBook(key,token).draft(),data);
  assert(![...values.values()][0].includes(data.body));
  const set = storage.setItem;
  storage.setItem = () => { throw new Error('Storage full'); };
  await assert.rejects(book.keepDraft({body:'Unsaved'}),/Storage full/);
  assert.deepEqual(await book.draft(),data);
  storage.setItem = set;
  await Promise.all([book.keepDraft(data),book.clearDraft()]);
  assert.equal(await book.draft(),null);
});

test('Save sends only a sealed entry and tolerates lost responses, not changed letters', async t => {
  const {book, token} = await setup(t);
  const records = [];
  const payload = {body:'Private memory ✍️',author:'A'};
  await book.keepDraft(payload);
  t.mock.method(globalThis,'fetch',async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer ' + token);
    assert.equal(options.cache,'no-store');
    assert.equal(options.mode,'same-origin');
    assert.equal(options.referrerPolicy,'strict-origin');
    if (options.method === 'GET') {
      if (url === '/api/family-letters') return Response.json({letters:records.slice(0,1), cursor:'a+/='});
      assert.equal(url,'/api/family-letters?cursor=a%2B%2F%3D');
      return Response.json({letters:records.slice(1)});
    }
    assert.equal(options.headers['Content-Type'],'application/json');
    assert(!options.body.includes(payload.body));
    const data = JSON.parse(options.body);
    assert.deepEqual(Object.keys(data).sort(),['box','id']);
    if (records.some(row => row.id === data.id)) return new Response(null, {status:409});
    const row = {...data,createdAt:new Date(86400000 * records.length).toISOString()};
    records.push(row);
    if (records.length === 1) throw new Error('Lost reply');
    return Response.json(row,{status:201});
  });
  const id = randomUUID();
  await assert.rejects(book.save(id,payload),/Lost reply/);
  assert.deepEqual(await book.draft(),payload);
  const old = await book.save(id,{author:'A',body:payload.body});
  assert.deepEqual(old.payload,payload);
  const recent = await book.save(randomUUID(),{body:'A later memory'});
  assert.deepEqual(await book.list(),[recent,old]);
  await assert.rejects(book.save(id,{body:'A changed memory'}),{status:409});
  assert.equal(records.length,2);
  assert.deepEqual(await book.draft(),payload);
});

test('Stored letters are bound to their identifiers and distinct from drafts', async t => {
  const {book, values} = await setup(t);
  const payload = {body:'Two different places'};
  await book.keepDraft(payload);
  let row;
  t.mock.method(globalThis,'fetch',async (_,options) => {
    if (options.method === 'GET') return Response.json({letters:[row]});
    row = {...JSON.parse(options.body), createdAt:new Date().toISOString()};
    return Response.json(row);
  });
  await book.save(randomUUID(),payload);
  row.id = randomUUID();
  await assert.rejects(book.list(),{name:'OperationError'});
  row.box = [...values.values()][0];
  await assert.rejects(book.list(),{name:'OperationError'});
  await assert.rejects(book.save(randomUUID(),{body:'x'.repeat(65000)}),RangeError);
});
