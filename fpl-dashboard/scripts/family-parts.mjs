// Keep only ciphertext in git. Vite restores the on-demand files before it
// copies public/. No decryption key is needed at build time.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,readdirSync,existsSync,mkdirSync,unlinkSync,renameSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const chunks=fileURLToPath(new URL('../family-assets/',import.meta.url));
const objects=fileURLToPath(new URL('../public/family-files/sealed/',import.meta.url));
const manifest=join(chunks,'files.json');
const hash=data=>createHash('sha256').update(data).digest('hex');
const objectName=/^[a-f0-9]{64}\.bin$/;
const chunkName=i=>join(chunks,String(i).padStart(4,'0')+'.part');
const storeJSON=(index,data)=>writeFileSync(index,JSON.stringify(data,null,1)+'\n');

export function gather(chunkBytes=8*1024*1024){
  assert(Number.isInteger(chunkBytes) && chunkBytes>0);
  mkdirSync(chunks,{recursive:true});
  const files={};
  const buf=Buffer.alloc(chunkBytes);
  let part=0,pos=0;
  function flush(){
    if(pos)writeFileSync(chunkName(part++),buf.subarray(0,pos));
    pos=0;
  }
  for(const file of readdirSync(objects).sort()){
    assert(objectName.test(file),'Unexpected name in encrypted media folder');
    const bytes=readFileSync(join(objects,file));
    assert.equal(hash(bytes)+'.bin',file);
    files[file]=bytes.length;
    for(let offset=0;offset<bytes.length;){
      const n=bytes.copy(buf,pos,offset);
      pos+=n;
      offset+=n;
      if(pos===chunkBytes)flush();
    }
  }
  flush();
  while(existsSync(chunkName(part)))unlinkSync(chunkName(part++));
  storeJSON(manifest,files);
}

export function restore(){
  mkdirSync(objects,{recursive:true});
  const files=JSON.parse(readFileSync(manifest,'utf8'));
  let part=0,pos=0,block=Buffer.alloc(0);
  for(const [name,size] of Object.entries(files)){
    assert(objectName.test(name)&&Number.isSafeInteger(size)&&size>28&&size<100_000_000);
    const out=Buffer.alloc(size);
    for(let done=0;done<size;){
      if(pos===block.length){
        block=readFileSync(chunkName(part++));
        pos=0;
        assert(block.length);
      }
      const n=block.copy(out,done,pos);
      pos+=n;
      done+=n;
    }
    assert.equal(hash(out)+'.bin',name);
    const target=join(objects,name);
    if(!existsSync(target)||hash(readFileSync(target))+'.bin'!==name){
      writeFileSync(target+'.tmp',out);
      renameSync(target+'.tmp',target);
    }
  }
  assert(pos===block.length&&!existsSync(chunkName(part)),'Unexpected encrypted data');
  for(const f of readdirSync(objects))if(objectName.test(f)&&!Object.hasOwn(files,f))unlinkSync(join(objects,f));
}
