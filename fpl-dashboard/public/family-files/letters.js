// Shared letters and the unfinished local draft are independently sealed.
// The archive key never leaves this browser. The API receives only a bearer
// credential, random IDs, and authenticated ciphertext.
const encoder = new TextEncoder();
const draftSlot = 'sl-letter-draft-v1';
const endpoint = '/api/family-letters';
const maxBox = 80 * 1024;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

function parameters(iv, slot) {
  return {name:'AES-GCM', iv, additionalData:encoder.encode('family/v1/letters/' + slot)};
}

function base64(bytes) {
  let raw = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(raw);
}

// Compare the persisted JSON after a retry, independent of field order.
const comparable = value => JSON.stringify(value, (_, item) =>
  item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(name => [name, item[name]]))
    : item);

export function createLetterBook(key, token) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Missing letter access');

  async function seal(slot, json) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt(parameters(iv, slot), key, encoder.encode(json));
    const bytes = new Uint8Array(12 + encrypted.byteLength);
    bytes.set(iv);
    bytes.set(new Uint8Array(encrypted), 12);
    return base64(bytes);
  }

  async function open(slot, box) {
    const bytes = Uint8Array.from(atob(box), char => char.charCodeAt(0));
    const data = await crypto.subtle.decrypt(parameters(bytes.subarray(0, 12), slot), key, bytes.subarray(12));
    return JSON.parse(new TextDecoder().decode(data));
  }

  async function request(query, body) {
    const headers = {Authorization:'Bearer ' + token};
    if (body) headers['Content-Type'] = 'application/json';
    const res = await fetch(endpoint + query, {
      method:body ? 'POST' : 'GET', headers, body:body && JSON.stringify(body),
      mode:'same-origin', credentials:'same-origin', redirect:'error',
      referrerPolicy:'strict-origin', cache:'no-store', signal:AbortSignal.timeout(30000),
    });
    if (!res.ok) throw Object.assign(new Error('Letter service unavailable'), {status:res.status});
    return res.json();
  }

  async function readLetter({id, createdAt, box}) {
    if (!uuid.test(id) || !Number.isFinite(Date.parse(createdAt)) ||
        typeof box !== 'string' || box.length > maxBox) throw new Error('Invalid letter record');
    return {id, createdAt, payload:await open(id, box)};
  }

  async function list() {
    const letters = new Map(), seen = new Set();
    let cursor;
    do {
      const page = await request(cursor ? '?cursor=' + encodeURIComponent(cursor) : '');
      const records = await Promise.all(page.letters.map(readLetter));
      for (const letter of records) letters.set(letter.id, letter);
      cursor = page.cursor;
      if (cursor && (typeof cursor !== 'string' || seen.has(cursor))) throw new Error('Invalid letter cursor');
      seen.add(cursor);
    } while (cursor);
    return [...letters.values()].sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async function save(id, payload) {
    if (!uuid.test(id)) throw new Error('Invalid letter ID');
    const json = JSON.stringify(payload);
    const box = await seal(id, json);
    if (box.length > maxBox) throw new RangeError('Letter too long');
    try {
      const saved = await request('', {id, box});
      if (saved.id !== id || saved.box !== box) throw new Error('Unconfirmed letter');
      return await readLetter(saved);
    } catch (error) {
      if (error.status !== 409) throw error;
      // A previous request may have succeeded even if the reply was lost.
      // A new random IV means the ciphertext itself won't match on a retry.
      const prior = (await list()).find(item => item.id === id);
      if (!prior || comparable(prior.payload) !== comparable(JSON.parse(json))) throw error;
      return prior;
    }
  }

  // Snapshot on input, serialize all draft operations, and let a later write
  // recover from a failed one without swallowing the caller's rejection.
  let pending = Promise.resolve();
  function queue(operation) {
    pending = pending.then(operation, operation);
    return pending;
  }
  async function keepDraft(payload) {
    const json = JSON.stringify(payload);
    return queue(async () => {
      const box = await seal('draft', json);
      localStorage.setItem(draftSlot, box);
    });
  }
  function draft() {
    return queue(() => {
      const box = localStorage.getItem(draftSlot);
      return box === null ? null : open('draft', box);
    });
  }
  function clearDraft() {
    return queue(() => localStorage.removeItem(draftSlot));
  }
  return {list, save, draft, keepDraft, clearDraft};
}
