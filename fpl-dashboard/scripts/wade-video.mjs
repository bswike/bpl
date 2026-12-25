// Reassemble the upload without transcoding. Vite copies the MP4 as one
// static asset so the CDN can serve native byte-range requests.
import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const parts = fileURLToPath(new URL('../wade-media/', import.meta.url));
const destination = fileURLToPath(new URL('../public/wade-files/moving-people.mp4', import.meta.url));
const checksum = '95d55132cc2a2f409aa7a771c879ef398626e5127b20d2786c95f0885d729686';

export function prepareWadeVideo() {
  const temp = destination + '.' + process.pid + '.tmp';
  const hash = createHash('sha256');
  try {
    const fd = openSync(temp, 'w');
    try {
      for (const name of readdirSync(parts).filter(n => /^video-\d{2}\.part$/.test(n)).sort()) {
        const data = readFileSync(join(parts, name));
        hash.update(data);
        writeFileSync(fd, data);
      }
    } finally {
      closeSync(fd);
    }
    if (hash.digest('hex') !== checksum) throw new Error('Wade video is incomplete or does not match the original.');
    renameSync(temp, destination);
  } finally {
    rmSync(temp, {force:true});
  }
}
