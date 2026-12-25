// Run after vite build. Optionally pass the path to a key outside the checkout
// to verify every decryption against the authenticated catalog.
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {webcrypto,createHash,randomBytes} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
const base=fileURLToPath(new URL('../dist/',import.meta.url));
const folder=join(base,'family-files');
const read=path=>readFileSync(join(folder,path));
const html=readFileSync(join(base,'family.html'),'utf8');
for(const item of ['id="key"','id="unlock"','id="open"','/family-files/open.js','noindex'])assert(html.includes(item));
assert(!/id="key"[^>]*value=/.test(html));
const compare=(a,b)=>assert(a===b,'Asset integrity mismatch');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const files=readdirSync(join(folder,'sealed'));
const allowed=['access.js','letters.js','code.json','catalog.bin','font','open.js','entrance.css','landscape.webp','oak.svg','sealed'];
assert.deepEqual(readdirSync(folder).sort(),allowed.sort());
assert(!readdirSync(base).some(p=>/^family/i.test(p)&&!['family-files','family.html'].includes(p)));
for(const f of files){
  assert(/^[a-f0-9]{64}\.bin$/.test(f));
  compare(digest(read('sealed/'+f))+'.bin',f);
}
async function importKey(raw){return webcrypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt'])}
async function decrypt(key,data,path){
  return webcrypto.subtle.decrypt({name:'AES-GCM',iv:data.subarray(0,12),additionalData:Buffer.from('family/v1/'+path)},key,data.subarray(12));
}
const envelope=JSON.parse(read('code.json'));
assert.equal(envelope.version,1);
assert.deepEqual(Object.keys(envelope).sort(),['iv','salt','sealed','version']);
for (const [field,size] of [['iv',24],['salt',32],['sealed',96]]) {
  assert(typeof envelope[field]==='string' && envelope[field].length===size && /^[0-9a-f]+$/.test(envelope[field]));
}
const catalog=read('catalog.bin');
await assert.rejects(decrypt(await importKey(randomBytes(32)),catalog,'catalog'),{name:'OperationError'});
if(process.argv[2]){
  const secret=readFileSync(process.argv[2],'utf8').trim();
  const key=await importKey(Buffer.from(secret,'base64url'));
  const archive=JSON.parse(gunzipSync(await decrypt(key,catalog,'catalog')));
  assert.equal(Object.keys(archive.assets).length,files.length);
  assert(archive.markup.includes('id="tree"'));
  assert(archive.app.includes('lock-archive'));
  assert(!archive.app.includes(secret));
  if(archive.edition) {
    assert.equal(archive.edition.version,1);
    assert(/^[A-Za-z0-9_-]{43}$/.test(archive.edition.token));
    assert(!read('open.js').includes(archive.edition.token));
    assert(!read('letters.js').includes(archive.edition.token));
  }
  for(const [path,entry] of Object.entries(archive.assets)){
    const original=await decrypt(key,read('sealed/'+entry.file),path);
    compare(digest(Buffer.from(original)),entry.hash);
  }
  for(const file of ['archive.pdf','notes.json','pages.json','map.json'])assert(archive.assets[file]);
  console.log('Complete browser-compatible decryption verified.');
}
console.log('Validated '+files.length+' sealed objects, static entrance and incorrect-key rejection.');
