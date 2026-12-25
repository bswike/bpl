// The client encrypts each letter before sending it. Only the verifier for
// a separate random capability is kept here. Neither family code is needed.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { del, get, list, put } from '@vercel/blob';

const verifier = 'b9266a46a2e39ede4af36c48e29559cb9d3a055353bebd549dda3d22cb0c07d8';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const maxBox = 80 * 1024;
const pageSize = 40; // Below the serverless response limit even for the longest letters.
const timeout = () => AbortSignal.timeout(12000);

function validBox(value) {
  if (typeof value !== 'string' || value.length < 40 || value.length > maxBox) return false;
  const raw = Buffer.from(value, 'base64');
  return raw.length > 28 && raw.toString('base64') === value;
}

function authorize(header, expected) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header || '')?.[1];
  if (!token || !timingSafeEqual(createHash('sha256').update(token).digest(), expected)) return null;
  // Only ciphertext goes in the public Blob store. A stable, opaque prefix
  // also keeps its paths independent of the site's other upload functions.
  return 'journal/' + createHmac('sha256', token).update('archive/letters/v1').digest('hex') + '/';
}

async function read(prefix, id) {
  // Use the SDK with a validated pathname. Never fetch a supplied URL.
  const result = await get(prefix + id + '.json', { access: 'public', abortSignal: timeout() });
  if (result?.statusCode !== 200 || result.blob.size > maxBox + 256) throw new Error('Missing object');
  const record = await new Response(result.stream).json();
  if (record.id !== id || !validBox(record.box) || typeof record.createdAt !== 'string' ||
      new Date(record.createdAt).toISOString() !== record.createdAt) throw new Error('Bad object');
  return { id, box: record.box, createdAt: record.createdAt };
}

async function readPage(prefix, cursor) {
  const page = await list({ prefix, cursor, limit: pageSize, abortSignal: timeout() });
  const letters = [];
  for (let i = 0; i < page.blobs.length; i += 8) {
    const batch = await Promise.all(page.blobs.slice(i, i+8).map(({ pathname, size }) => {
      const id = pathname.slice(prefix.length, -5);
      if (!uuid.test(id) || pathname !== prefix + id + '.json' || size > maxBox + 256) {
        throw new Error('Bad path');
      }
      return read(prefix, id);
    }));
    letters.push(...batch);
  }
  letters.sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  if (page.hasMore && (!page.cursor || page.cursor === cursor)) throw new Error('Bad cursor');
  return { letters, cursor: page.hasMore ? page.cursor : undefined };
}

async function append(prefix, {id, box}, res) {
  const record = { id, box, createdAt: new Date().toISOString() };
  try {
    // Each message has its own path. A racing save cannot replace another
    // writer's data, and a retry can recover a lost confirmation.
    await put(prefix + id + '.json', JSON.stringify(record), {
      access: 'public', addRandomSuffix: false, allowOverwrite: false,
      contentType: 'application/json', abortSignal: timeout(),
    });
  } catch {
    const saved = await read(prefix, id);
    if (saved.box !== box) return res.status(409).json({ error: 'letter_id_in_use' });
    return res.status(200).json(saved);
  }
  return res.status(201).json(record);
}

export function createHandler(hash) {
  const expected = Buffer.from(hash, 'hex');
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).end();
    }
    const origin = req.headers.origin;
    if (((origin !== undefined || req.method === 'POST') && origin !== 'https://swikle.com') ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
      return res.status(403).end();
    }
    const prefix = authorize(req.headers.authorization, expected);
    if (!prefix) return res.status(401).end();
    try {
      if (req.method === 'GET') {
        const cursor = req.query?.cursor;
        if (cursor !== undefined && (typeof cursor !== 'string' || !cursor || cursor.length > 2048)) {
          return res.status(400).json({error:'invalid_cursor'});
        }
        return res.status(200).json(await readPage(prefix, cursor));
      }
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return res.status(415).end();
      const { id, box } = req.body || {};
      if (typeof id !== 'string' || !uuid.test(id) || !validBox(box) || Object.keys(req.body).length !== 2) {
        return res.status(400).json({error:'invalid_letter'});
      }
      return await append(prefix, { id, box }, res);
    } catch {
      // Do not log credentials, request data, or URLs from storage errors.
      return res.status(503).json({ error: 'letter_storage_unavailable' });
    }
  };
}

// Verify storage in an isolated namespace before connecting the book.
// A disposable verifier and a server-generated path keep the trial independent.
import { randomBytes, randomUUID } from 'node:crypto';
export default async function check(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  const prefix = authorize(req.headers.authorization, Buffer.from(verifier, 'hex'));
  if (!prefix) return res.status(401).end();
  if (req.method !== 'POST' || req.headers.origin !== 'https://swikle.com') return res.status(403).end();
  const id = randomUUID(), box = randomBytes(144).toString('base64');
  let phase = 'append', ok = false, written = false;
  const result = {status: n => ({json: body => n === 201 && body.box === box && body.id === id})};
  try {
    written = await append(prefix, {id, box}, result);
    if (!written) throw new Error();
    phase = 'read';
    if ((await read(prefix,id)).box !== box) throw new Error();
    phase = 'list';
    if (!(await readPage(prefix)).letters.some(item => item.id === id && item.box === box)) throw new Error();
    phase = 'confirmed';
    ok = true;
  } catch { ok = false; }
  if (written) {
    try { await del(prefix + id + '.json', {abortSignal:timeout()}); }
    catch { phase = 'cleanup'; ok = false; }
  }
  return res.status(ok ? 200 : 503).json({phase, ok});
}
