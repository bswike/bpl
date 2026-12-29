// Assemble the private archive outside Vite. Only the sealed output is served.
// node scripts/pack-family.mjs /absolute/path/to/site/dist /absolute/path/to/private-key
import {randomBytes,createHash,createCipheriv,createDecipheriv} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {readFileSync,writeFileSync,existsSync,readdirSync,realpathSync,mkdirSync,renameSync,rmSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {applyEdition} from './family-edition.mjs';
import {restore,gather} from './family-parts.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const [srcArg,keyArg]=process.argv.slice(2);
assert(srcArg && keyArg,'Supply the private source directory and key file, both outside the repository.');
const src=realpathSync(srcArg), keyPath=realpathSync(keyArg);
const repo=realpathSync(join(root,'..'));
for(const path of [src,keyPath])assert(!path.startsWith(repo+'/'),'Keep private inputs outside the repository');
const out=join(root,'public/family-files'), objects=join(out,'sealed');
mkdirSync(objects,{recursive:true});
const secret=readFileSync(keyPath,'utf8').trim();
assert(/^[\w-]{43}$/.test(secret),'Use a 32-byte random key encoded as base64url');
const key=Buffer.from(secret,'base64url');
assert(key.toString('base64url')===secret,'Invalid archive key encoding');
const digest=data=>createHash('sha256').update(data).digest('hex');
const label=path=>Buffer.from('family/v1/'+path);
function seal(plain,path){
  const nonce=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,nonce);
  cipher.setAAD(label(path));
  return Buffer.concat([nonce,cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
}
function open(bytes,path){
  const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
  cipher.setAAD(label(path));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]);
}
const existing=join(out,'catalog.bin');
// Keep the existing edition, including its correspondence credential, across rebuilds.
const previous=existsSync(existing)?JSON.parse(gunzipSync(open(readFileSync(existing),'catalog'))):{};
const old=previous.assets||{};
if(existsSync(join(root,'family-assets/files.json')))restore();
const assets={};
let reused=0;
function asset(path){
  const raw=readFileSync(join(src,path)), hash=digest(raw);
  const prior=old[path];
  let target;
  if(prior && hash===prior.hash && existsSync(join(objects,prior.file))){
    target=join(objects,prior.file);
    reused++;
  }else{
    const bytes=seal(raw,path);
    target=join(objects,digest(bytes)+'.bin');
    writeFileSync(target,bytes);
  }
  const bytes=readFileSync(target);
  assert.equal(digest(open(bytes,path)),hash);
  const file=digest(bytes)+'.bin';
  assert.equal(join(objects,file),target);
  assets[path]={file,hash};
}
const read=n=>readFileSync(join(src,n),'utf8');
const html=read('index.html');
const scripts=[...html.matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]);
const sheets=[...html.matchAll(/rel="stylesheet" href="([^"]+)"/g)].map(m=>m[1]);
const markup=html.match(/<body>([\s\S]+?)<script/)[1];
assert(scripts.includes('app.js') && scripts.includes('data.js') && sheets.length && !markup.includes('<script'));
const css=sheets.map(read).join('\n').replaceAll('url(font/', 'url(/family-files/font/').replaceAll('url(landscape.webp)', 'url(/family-files/landscape.webp)');
const code=scripts.map(file=>{
  let text=read(file);
  if(['data.js','clippings.js'].includes(file))return text;
  text=text.replaceAll(' src="',' data-photo="')
    .replace(/ href="(thumb|full)\//g,' data-photo="$1/')
    .replace(/fetch\('(notes|pages|map)\.json'\)/g,"archive.read('$1.json')")
    .replaceAll('localStorage.getItem(', 'archive.getItem(')
    .replaceAll('localStorage.setItem(', 'archive.setItem(');
  if(file==='viewer.js'){
    text=text.replace('href="\'+esc(href)+\'" download=', 'href="#" data-copy="\'+esc(href)+\'" download=')
      .replace('href="archive.pdf#page=', 'href="#" data-copy="archive.pdf#page=')
      .replace('all 213 image files', 'all \'+images.length+\' image files')
      .replace('This is a display filter on an owner-only site.', 'Anyone with the archive key can open this section.')
      .replace("['house:home','people','Close family']", "['house:home','people','Close family'],['lock-archive','lock','Lock archive']");
    assert(text.includes('data-copy="archive.pdf') && text.includes('href="#" data-copy="\'+esc(href)'));
  }
  if(file==='app.js'){
    text=text.replace('switch(a){',"switch(a){\n case 'lock-archive':location.reload();break;");
    assert(text.includes("case 'lock-archive':"));
  }
  assert(!/(\bfetch\(| src="| href="(?:thumb|full|archive\.pdf)|localStorage\.)/.test(text),file+' contains an unmapped link');
  return text;
}).join('\n;\n');
const app='export default function launch(archive){\n'+code+'\n}';
for(const folder of ['pdf','thumb','full']){
  for(const f of readdirSync(join(src,folder)).sort()){
    if(!f.startsWith('.'))asset(folder+'/'+f);
  }
}
for(const f of ['notes.json','pages.json','map.json','archive.pdf'])asset(f);
// Keep media added directly to the private edition on subsequent builds.
for(const path of previous.edition?.media || []){
  const prior=old[path];
  assert(prior && /^[a-f0-9]{64}\.bin$/.test(prior.file),'Missing edition asset');
  assert(!Object.hasOwn(assets,path) || assets[path].hash===prior.hash,'Edition asset conflicts with source');
  const bytes=readFileSync(join(objects,prior.file));
  assert.equal(digest(bytes)+'.bin',prior.file);
  assert.equal(digest(open(bytes,path)),prior.hash);
  assets[path]=prior;
}
const catalog=Buffer.from(JSON.stringify(applyEdition({markup,css,app,assets},previous.edition)));
const sealed=seal(gzipSync(catalog,{level:9}),'catalog');
assert(gunzipSync(open(sealed,'catalog')).equals(catalog),'Archive verification failed');
writeFileSync(existing+'.tmp',sealed);
renameSync(existing+'.tmp',existing);
const keep=new Set(Object.values(assets).map(x=>x.file));
for(const f of readdirSync(objects))if(/^[\da-f]{64}\.bin$/.test(f)&&!keep.has(f))rmSync(join(objects,f));
gather();
console.log('Verified '+keep.size+' sealed assets ('+reused+' unchanged) and '+scripts.length+' scripts.');
