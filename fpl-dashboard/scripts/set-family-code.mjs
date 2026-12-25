// Supply the new code via a private pipe, never a command-line argument.
// The long recovery key stays outside the checkout. Only code.json is published.
import { readFileSync, realpathSync, writeFileSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { hex, wrappingKey, parameters, openEnvelope } from '../public/family-files/access.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const folder = join(root, 'public/family-files');
const input = process.argv[2];
if (!input || process.stdin.isTTY || realpathSync(input).startsWith(resolve(root,'..')+'/')) {
  throw new Error('Provide a recovery file outside the repository and pipe the new code on stdin.');
}
const recovery = Buffer.from(readFileSync(input, 'utf8').trim(), 'base64url');
if (recovery.length !== 32) throw new Error('Invalid recovery key.');
const catalog = readFileSync(join(folder, 'catalog.bin'));
const master = await crypto.subtle.importKey('raw', recovery, 'AES-GCM', false, ['decrypt']);
await crypto.subtle.decrypt({
  name:'AES-GCM', iv:catalog.subarray(0,12), additionalData:Buffer.from('family/v1/catalog')
}, master, catalog.subarray(12));
const code = readFileSync(0,'utf8').trim();
if (!code || code.length === 43 || /[\r\n]/.test(code)) throw new Error('Choose a single short code.');
async function requestAnswer(challenge) {
  const response = await fetch('https://swikle.com/api/family-access', {
    method:'POST', redirect:'error', headers:{'Content-Type':'application/json',Origin:'https://swikle.com'},
    body:JSON.stringify({challenge}), signal:AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error('Access service replied '+response.status);
  return (await response.json()).answer;
}
const salt = randomBytes(16), iv = randomBytes(12);
const key = await wrappingKey(code, salt, requestAnswer);
const sealed = await crypto.subtle.encrypt(parameters(iv), key, recovery);
const envelope = { version:1, salt:hex(salt), iv:hex(iv), sealed:hex(sealed) };
const opened = await openEnvelope(code, envelope, requestAnswer);
if (!Buffer.from(opened).equals(recovery)) throw new Error('Access verification failed');
const file = join(folder, 'code.json');
writeFileSync(file+'.tmp', JSON.stringify(envelope)+'\n');
renameSync(file+'.tmp',file);
console.log('Verified the new code against the original recovery key.');
