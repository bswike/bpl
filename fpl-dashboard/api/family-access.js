// One online step in opening the family archive. The browser supplies a
// salted challenge only. The response on its own cannot open the archive.
import { createHmac, hkdfSync } from 'node:crypto';

const windows = new Map();
const interval = 60_000;
const maxIps = 4096;

// Throttling is per function instance. Never store codes or request bodies.
function allow(ip) {
  const now = Date.now();
  const current = windows.get(ip);
  if (current && current.until > now) return ++current.count <= 10;
  if (windows.size >= maxIps) {
    for (const [key, value] of windows) if (value.until <= now) windows.delete(key);
    if (windows.size >= maxIps) return false;
  }
  windows.set(ip, { count: 1, until: now + interval });
  return true;
}

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).end();
  }
  if (req.headers.origin !== 'https://swikle.com' ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
    return res.status(403).end();
  }
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return res.status(415).end();
  const ip = req.headers['x-vercel-forwarded-for'] || req.headers['x-real-ip'] || req.socket?.remoteAddress;
  if (!allow(ip)) {
    res.setHeader('Retry-After', '60');
    return res.status(429).end();
  }
  const challenge = req.body?.challenge;
  if (typeof challenge !== 'string' || !/^[a-f0-9]{64}$/.test(challenge)) return res.status(400).end();
  // The site already uses the project's server-only Blob secret for signing.
  // Derive a distinct key for this one purpose. No dev or public fallback.
  const root = process.env.FAMILY_ACCESS_SECRET ||
    (process.env.VERCEL_ENV === 'production' && process.env.BLOB_READ_WRITE_TOKEN);
  if (!root || root.length < 32) return res.status(503).end();
  const key = hkdfSync('sha256', root, 'family/v1', 'archive-access/server', 32);
  const answer = createHmac('sha256', key).update(Buffer.from(challenge, 'hex')).digest('hex');
  return res.status(200).json({ answer });
}
