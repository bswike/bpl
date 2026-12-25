// Publish a single seekable MP4 and verify the complete film before replacing it.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const parts = new URL('../momanddad-media/', import.meta.url);
const destination = fileURLToPath(new URL('../public/momanddad-files/home-fields.mp4', import.meta.url));
const checksum = '68dec47a715efbc1a54c5280ab9cffea69ba65949b50459b46a7811363b2c43d';

export function prepareMomAndDadVideo() {
  const temp = destination + '.' + process.pid + '.tmp';
  const hash = createHash('sha256');
  const names = readdirSync(parts).filter(name => /^video-\d{2}\.part$/.test(name)).sort();
  try {
    for (const [index, name] of names.entries()) {
      const bytes = readFileSync(new URL(name, parts));
      hash.update(bytes);
      appendFileSync(temp, bytes, { flag: index === 0 ? 'w' : 'a' });
    }
    if (hash.digest('hex') !== checksum) throw new Error('Home Fields video is incomplete or damaged.');
    renameSync(temp, destination);
  } finally {
    rmSync(temp, { force: true });
  }
}
